-- Inventory items and opening stock are written together; subsequent movements
-- continue through the existing audited record_inventory_movement RPC.
CREATE OR REPLACE FUNCTION public.save_inventory_item(p_request jsonb, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := private.current_profile_id();
  v_item public.inventory_items%ROWTYPE;
  v_branch uuid;
  v_code text := upper(btrim(p_request->>'code'));
  v_name text := btrim(p_request->>'name');
  v_supplier text := btrim(p_request->>'supplier_name');
  v_unit text := p_request->>'unit';
  v_status text := p_request->>'status';
  v_reorder numeric;
  v_cost bigint;
  v_opening numeric;
  v_id uuid;
BEGIN
  PERFORM private.rpc_require(p_request_id IS NOT NULL AND jsonb_typeof(p_request)='object', 'invalid_inventory_request');
  PERFORM private.rpc_require(v_actor IS NOT NULL, 'active_profile_required', '42501');
  PERFORM private.rpc_require(v_code ~ '^[A-Z0-9-]{3,24}$' AND length(v_name) BETWEEN 2 AND 150
    AND length(v_supplier) BETWEEN 2 AND 150 AND v_unit IN ('piece','kg','litre')
    AND v_status IN ('active','inactive'), 'invalid_inventory_item');
  v_reorder := (p_request->>'reorder_quantity')::numeric;
  v_cost := (p_request->>'unit_cost_paise')::bigint;
  PERFORM private.rpc_require(v_reorder BETWEEN 0 AND 1000000 AND v_reorder=round(v_reorder,3)
    AND (v_unit<>'piece' OR v_reorder=trunc(v_reorder))
    AND v_cost BETWEEN 0 AND 100000000, 'invalid_inventory_amount');

  IF p_request->>'item_id' IS NULL THEN
    v_branch := (p_request->>'branch_id')::uuid;
    PERFORM private.rpc_require(v_branch IS NOT NULL, 'inventory_branch_required');
    PERFORM private.rpc_permission(v_branch,'inventory','manage');
    v_opening := (p_request->>'opening_quantity')::numeric;
    PERFORM private.rpc_require(v_opening IS NOT NULL AND v_opening BETWEEN 0 AND 1000000 AND v_opening=round(v_opening,3)
      AND (v_unit<>'piece' OR v_opening=trunc(v_opening)), 'invalid_opening_stock');
    PERFORM private.rpc_require(v_status='active' OR v_opening=0, 'inactive_item_cannot_open_stock');
    PERFORM private.rpc_require(NOT EXISTS (SELECT 1 FROM public.inventory_items WHERE id=p_request_id), 'inventory_request_already_used', '23505');
    INSERT INTO public.inventory_items(id,branch_id,code,name,unit,reorder_quantity,unit_cost_paise,supplier_name,status)
      VALUES(p_request_id,v_branch,v_code,v_name,v_unit,v_reorder,v_cost,v_supplier,v_status)
      RETURNING * INTO v_item;
    IF v_opening>0 THEN
      INSERT INTO public.inventory_movements(inventory_item_id,movement_type,quantity_delta,reason,recorded_by,request_id)
        VALUES(v_item.id,'opening',v_opening,'Opening stock',v_actor,p_request_id);
    END IF;
  ELSE
    SELECT * INTO v_item FROM public.inventory_items WHERE id=(p_request->>'item_id')::uuid FOR UPDATE;
    PERFORM private.rpc_require(FOUND, 'inventory_item_unavailable', '42501');
    PERFORM private.rpc_permission(v_item.branch_id,'inventory','manage');
    PERFORM private.rpc_require((p_request->>'expected_updated_at')::timestamptz=v_item.updated_at,
      'stale_inventory_item', '40001');
    PERFORM private.rpc_require(v_unit=v_item.unit AND (p_request->>'branch_id')::uuid=v_item.branch_id,
      'inventory_branch_or_unit_locked', '42501');
    UPDATE public.inventory_items SET code=v_code,name=v_name,reorder_quantity=v_reorder,
      unit_cost_paise=v_cost,supplier_name=v_supplier,status=v_status WHERE id=v_item.id RETURNING * INTO v_item;
  END IF;
  RETURN jsonb_build_object('item_id',v_item.id,'branch_id',v_item.branch_id,'updated_at',v_item.updated_at);
END
$function$;
REVOKE ALL ON FUNCTION public.save_inventory_item(jsonb,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_inventory_item(jsonb,uuid) TO authenticated;

DO $realtime$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='inventory_items') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory_items;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='inventory_movements') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory_movements;
  END IF;
END
$realtime$;
NOTIFY pgrst, 'reload schema';
