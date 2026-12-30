-- Keep pickup evidence authorization pickup-only and allow an assigned rider
-- to reach the existing delivery handover/completion validators.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.rpc_authorize(text,jsonb,uuid)'::regprocedure);
  old_fragment text := $old$IF (private.owns_pin_pickup(v_f) OR private.owns_pin_delivery(v_f))
     AND v_action IN ('accept','start','arrive','confirm_handover') THEN
     IF v_action='confirm_handover' THEN
       PERFORM private.rpc_require(EXISTS (SELECT 1 FROM private.rider_pickup_drafts d
         WHERE d.fulfillment_id=v_f.id AND d.assignment_version=v_f.assignment_version
           AND d.counts IS NOT NULL AND d.attachment_id=(p_request->>'evidence_attachment_id')::uuid),
         'pickup_evidence_required','42501');
     END IF;
     RETURN;
   END IF;$old$;
  new_fragment text := $new$IF (private.owns_pin_pickup(v_f) OR private.owns_pin_delivery(v_f))
     AND v_action IN ('accept','start','arrive','confirm_handover','complete') THEN
     IF v_action='confirm_handover' AND private.owns_pin_pickup(v_f) THEN
       PERFORM private.rpc_require(EXISTS (SELECT 1 FROM private.rider_pickup_drafts d
         WHERE d.fulfillment_id=v_f.id AND d.assignment_version=v_f.assignment_version
           AND d.counts IS NOT NULL AND d.attachment_id=(p_request->>'evidence_attachment_id')::uuid),
         'pickup_evidence_required','42501');
     END IF;
     RETURN;
   END IF;$new$;
BEGIN
  IF definition IS NULL OR strpos(definition,old_fragment)=0 THEN
    RAISE EXCEPTION 'Delivery handover authorization migration guard: rpc_authorize shape changed';
  END IF;
  EXECUTE replace(definition,old_fragment,new_fragment);
END
$migration$;

NOTIFY pgrst,'reload schema';
