import fs from 'node:fs'
import { createHash } from 'node:crypto'
const input = process.argv[2]
if (!input) throw new Error('Supply the private preflight JSON snapshot.')
const snapshot = JSON.parse(fs.readFileSync(input, 'utf8')).rows[0].preflight
const names = {access_roles:'roles',access_role_permissions:'role_permissions',staff_memberships:'role_assignments',staff_employment_terms:'staff_terms',customer_branch_accounts:'customer_branches',work_tasks:'tasks',franchise_royalty_statements:'royalty_statements',franchise_royalty_receipts:'royalty_receipts'}
const token = new RegExp('\\b(' + Object.keys(names).join('|') + ')\\b', 'g')
const functions=[]
for (const row of snapshot.functions) {
 let definition=row.definition.replace(token, name=>names[name])
 if (row.identity==='private.rpc_quote(jsonb,uuid)') {
  definition=definition.replace(/\bcatalog_item_id\b/g,'service_id')
  const marker='BEGIN\n'
  const normalize=`BEGIN
 -- Preserve the existing request contract while accepting the simplified key.
 IF jsonb_typeof(p_request->'items')='array' THEN
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_request->'items') x WHERE x ? 'service_id' AND x ? 'catalog_item_id' AND x->'service_id' IS DISTINCT FROM x->'catalog_item_id') THEN
     RAISE EXCEPTION 'Conflicting service identifiers' USING ERRCODE='22023';
   END IF;
   p_request=jsonb_set(p_request,'{items}',(SELECT coalesce(jsonb_agg(CASE WHEN x ? 'catalog_item_id' THEN (x-'catalog_item_id')||jsonb_build_object('service_id',coalesce(x->'service_id',x->'catalog_item_id')) ELSE x END),'[]'::jsonb) FROM jsonb_array_elements(p_request->'items') x));
 END IF;
`
  if(!definition.includes(marker))throw Error('Missing quote BEGIN')
  definition=definition.replace(marker,normalize)
  const resultMarker=" RETURN jsonb_build_object('branch_id'"
  if(!definition.includes(resultMarker))throw Error('Missing quote return')
  definition=definition.replace(resultMarker,` -- Deprecated response alias remains for deployed callers; it is not a table column.
 SELECT coalesce(jsonb_agg(CASE WHEN x ? 'service_id' THEN x||jsonb_build_object('catalog_item_id',x->'service_id') ELSE x END),'[]'::jsonb) INTO v_lines FROM jsonb_array_elements(v_lines) x;
${resultMarker}`)
 }
 if(row.identity==='private.rpc_orders(text,jsonb,uuid,uuid)') {
  definition=definition.replace(/\bcatalog_item_id\b/g,'service_id').replace(/\bcatalog_code_snapshot\b/g,'service_code_snapshot')
  if(!definition.includes('order_id,service_id,price_id,'))throw Error('Order insert changed')
  definition=definition.replace('order_id,service_id,price_id,','order_id,service_id,')
  const old="(v_item->>'service_id')::uuid,(v_item->>'price_id')::uuid,"
  if(!definition.includes(old))throw Error('Order price insert changed')
  definition=definition.replace(old,"(v_item->>'service_id')::uuid,")
 }
 if(row.identity==='private.rpc_admin(text,jsonb,uuid,uuid)') {
  // Existing audit events remain unchanged and keep their original module labels.
  const start=definition.indexOf('       AND private.has_permission(e.branch_id,CASE')
  const end=definition.indexOf('         ELSE e.module END',start)
  if(start<0||end<0)throw Error('Audit filter changed')
  let map=definition.slice(start,end)
  for(const [old,current] of Object.entries(names)) {
   if(map.includes(`'${current}'`))map=map.replaceAll(`'${current}'`,`'${old}','${current}'`)
  }
  map=map.replace("WHEN e.module='work_tasks','tasks' THEN", "WHEN e.module IN ('work_tasks','tasks') THEN")
  map=map.replace("THEN 'work_tasks','tasks'", "THEN 'tasks'")
  definition=definition.slice(0,start)+map+definition.slice(end)
 }
 if(row.identity==='private.audit_record_change()')definition=definition.replaceAll("'is_active','is_system_protected'","'is_active','user_type','is_system_protected'")
 if(definition!==row.definition) functions.push({...row,definition,old_definition:row.definition})
}
const guard=functions.map(f=>`IF md5(pg_get_functiondef('${f.identity}'::regprocedure)) <> '${createHash('md5').update(f.old_definition).digest('hex')}' THEN RAISE EXCEPTION 'Function changed since preflight: ${f.identity}'; END IF;`).join('\n')
const schema=`-- Approved 51-table consolidation. No business table is removed.
SET LOCAL lock_timeout='5s';
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM public.order_items WHERE price_id IS NOT NULL) THEN RAISE EXCEPTION 'Non-null legacy price IDs require archival before removal'; END IF;
 IF has_table_privilege('authenticated','public.profiles','UPDATE') OR has_table_privilege('authenticated','public.profiles','INSERT') THEN RAISE EXCEPTION 'Broad profile grants require review before adding protected classification'; END IF;
 ${guard}
END $guard$;
${Object.entries(names).map(([old,current])=>`ALTER TABLE public.${old} RENAME TO ${current};`).join('\n')}
ALTER TABLE public.order_items RENAME COLUMN catalog_item_id TO service_id;
ALTER TABLE public.order_items RENAME COLUMN catalog_code_snapshot TO service_code_snapshot;
ALTER TABLE public.coupon_scopes RENAME COLUMN catalog_item_id TO service_id;
ALTER TABLE public.order_items DROP COLUMN price_id RESTRICT;
ALTER TABLE public.profiles ADD COLUMN user_type text NOT NULL DEFAULT 'customer' CHECK(user_type IN ('customer','staff','super_admin'));
REVOKE INSERT(user_type), UPDATE(user_type) ON public.profiles FROM anon, authenticated;
${functions.map(f=>f.definition.trimEnd().replace(/;$/, '')+';').join('\n')}
CREATE FUNCTION private.profile_user_type(p_profile uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $function$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id WHERE a.profile_id=p_profile AND a.branch_id IS NULL AND r.is_system_protected AND r.code='super_admin') THEN 'super_admin'
 WHEN EXISTS(SELECT 1 FROM public.role_assignments WHERE profile_id=p_profile) OR EXISTS(SELECT 1 FROM public.staff_terms WHERE staff_id=p_profile) THEN 'staff' ELSE 'customer' END
$function$;
CREATE FUNCTION private.set_profile_user_type() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
BEGIN NEW.user_type=private.profile_user_type(NEW.id); RETURN NEW; END $function$;
CREATE FUNCTION private.refresh_profile_user_types() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
DECLARE old_data jsonb; new_data jsonb;
BEGIN
 old_data=CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
 new_data=CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
 IF TG_TABLE_NAME='roles' THEN
  UPDATE public.profiles p SET user_type=private.profile_user_type(p.id) WHERE EXISTS(SELECT 1 FROM public.role_assignments a WHERE a.profile_id=p.id AND a.role_id IN ((old_data->>'id')::uuid,(new_data->>'id')::uuid)) AND p.user_type IS DISTINCT FROM private.profile_user_type(p.id);
 ELSE
  UPDATE public.profiles p SET user_type=private.profile_user_type(p.id) WHERE p.id IN (coalesce((old_data->>'profile_id')::uuid,(old_data->>'staff_id')::uuid),coalesce((new_data->>'profile_id')::uuid,(new_data->>'staff_id')::uuid)) AND p.user_type IS DISTINCT FROM private.profile_user_type(p.id);
 END IF;
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION private.profile_user_type(uuid),private.set_profile_user_type(),private.refresh_profile_user_types() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER set_profile_user_type BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.set_profile_user_type();
CREATE TRIGGER refresh_profile_user_types AFTER INSERT OR UPDATE OR DELETE ON public.role_assignments FOR EACH ROW EXECUTE FUNCTION private.refresh_profile_user_types();
CREATE TRIGGER refresh_profile_user_types AFTER INSERT OR UPDATE OR DELETE ON public.staff_terms FOR EACH ROW EXECUTE FUNCTION private.refresh_profile_user_types();
CREATE TRIGGER refresh_profile_user_types AFTER UPDATE OF code,is_system_protected ON public.roles FOR EACH ROW EXECUTE FUNCTION private.refresh_profile_user_types();
UPDATE public.profiles p SET user_type=private.profile_user_type(p.id),identity_status=CASE WHEN EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p.auth_user_id AND lower(u.email)='admin@gmail.com' AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<now())) AND p.identity_status='unverified' THEN 'verified' ELSE p.identity_status END
 WHERE p.user_type IS DISTINCT FROM private.profile_user_type(p.id) OR (p.identity_status='unverified' AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p.auth_user_id AND lower(u.email)='admin@gmail.com' AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<now())));
-- Source scans of Admin, website and both Flutter lib trees found no consumers;
-- pg_depend found only self dependencies; retiring with RESTRICT still fails closed.
DROP VIEW public.branch_catalog_prices RESTRICT;
DROP VIEW public.catalog_items RESTRICT;
NOTIFY pgrst,'reload schema';
`
fs.writeFileSync('supabase/migrations/20261207140000_simplify_schema.sql',schema)
fs.writeFileSync('/private/tmp/zippy-simplification-function-baseline.json',JSON.stringify(functions.map(f=>({identity:f.identity,old:f.old_definition,new:f.definition}))),{mode:0o600})
console.log(JSON.stringify({migration:'20261207140000_simplify_schema.sql',rewritten_functions:functions.length,sha256:createHash('sha256').update(schema).digest('hex')}))
