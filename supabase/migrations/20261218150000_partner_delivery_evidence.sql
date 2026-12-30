-- Delivery evidence is prepared by the assigned PIN rider and approved by the
-- existing photo gateway before the handover/completion RPCs are called.
-- No order status is changed here; the existing update_order_fulfillment RPC
-- remains the only status transition path.
BEGIN;

CREATE OR REPLACE FUNCTION public.partner_prepare_delivery_photo(
  p_id uuid,
  p_assignment bigint,
  p_data jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_f public.order_fulfillments%ROWTYPE;
  v_existing public.order_attachments%ROWTYPE;
  v_mime text := p_data->>'mime';
  v_hash text := p_data->>'hash';
  v_size bigint := (p_data->>'size')::bigint;
  v_id uuid;
  v_path text;
BEGIN
  PERFORM private.rpc_keys(p_data, ARRAY['mime','hash','size']);
  SELECT * INTO v_f
  FROM public.order_fulfillments
  WHERE id=p_id
  FOR UPDATE;
  PERFORM private.rpc_require(FOUND AND private.owns_pin_delivery(v_f), 'assignment_unavailable', '42501');
  PERFORM private.rpc_require(v_f.assignment_version=p_assignment, 'stale_assignment_version', '40001');
  PERFORM private.rpc_require(v_f.status='arrived' AND v_f.customer_handover_at IS NULL, 'arrival_required');
  PERFORM private.rpc_require(v_mime IN ('image/jpeg','image/png','image/webp'), 'invalid_delivery_photo');
  PERFORM private.rpc_require(v_hash ~ '^[0-9a-f]{64}$' AND v_size BETWEEN 1 AND 10485760, 'invalid_delivery_photo');

  SELECT * INTO v_existing
  FROM public.order_attachments
  WHERE fulfillment_id=v_f.id
    AND order_id=v_f.order_id
    AND uploaded_by=v_f.assigned_staff_id
    AND purpose='order_evidence'
    AND source='camera'
    AND status IN ('pending','approved','retained')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF FOUND THEN
    PERFORM private.rpc_require(v_existing.sha256=v_hash AND v_existing.size_bytes=v_size,
      'delivery_photo_already_reserved', '23514');
    RETURN jsonb_build_object(
      'id',v_existing.id,
      'path',v_existing.storage_path,
      'status',v_existing.status,
      'submitted',v_existing.status IN ('approved','retained') AND v_existing.verified_at IS NOT NULL,
      'assignment_version',v_f.assignment_version,
      'version',v_f.version
    );
  END IF;

  v_id := gen_random_uuid();
  v_path := 'orders/'||v_f.order_id||'/fulfillments/'||v_f.id||'/'||v_id||
    CASE v_mime WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' ELSE '.webp' END;
  INSERT INTO public.order_attachments(
    id,order_id,fulfillment_id,uploaded_by,purpose,storage_path,original_filename,
    mime_type,size_bytes,sha256,captured_at,source
  ) VALUES (
    v_id,v_f.order_id,v_f.id,v_f.assigned_staff_id,'order_evidence',v_path,
    'delivery-evidence'||right(v_path,4),v_mime,v_size,v_hash,clock_timestamp(),'camera'
  );
  RETURN jsonb_build_object(
    'id',v_id,
    'path',v_path,
    'status','pending',
    'submitted',false,
    'assignment_version',v_f.assignment_version,
    'version',v_f.version
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.partner_resume_delivery_photo(
  p_id uuid,
  p_assignment bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_f public.order_fulfillments%ROWTYPE;
  v_e public.order_attachments%ROWTYPE;
BEGIN
  SELECT * INTO v_f FROM public.order_fulfillments WHERE id=p_id;
  PERFORM private.rpc_require(FOUND AND private.owns_pin_delivery(v_f), 'assignment_unavailable', '42501');
  PERFORM private.rpc_require(v_f.assignment_version=p_assignment, 'stale_assignment_version', '40001');
  SELECT * INTO v_e
  FROM public.order_attachments
  WHERE fulfillment_id=v_f.id AND order_id=v_f.order_id
    AND uploaded_by=v_f.assigned_staff_id AND purpose='order_evidence'
    AND source='camera' AND status IN ('pending','approved','retained')
  ORDER BY created_at DESC
  LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'id',v_e.id,'path',v_e.storage_path,'hash',v_e.sha256,'size',v_e.size_bytes,
    'mime',v_e.mime_type,'status',v_e.status,
    'submitted',v_e.status IN ('approved','retained') AND v_e.verified_at IS NOT NULL,
    'version',v_f.version,'assignment_version',v_f.assignment_version
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.partner_prepare_delivery_photo(uuid,bigint,jsonb),
  public.partner_resume_delivery_photo(uuid,bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.partner_prepare_delivery_photo(uuid,bigint,jsonb),
  public.partner_resume_delivery_photo(uuid,bigint) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
