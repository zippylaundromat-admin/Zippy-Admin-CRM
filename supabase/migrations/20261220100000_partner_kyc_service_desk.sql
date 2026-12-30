BEGIN;

-- Keep KYC directory exposure scoped to staff with branch KYC view permission.
CREATE OR REPLACE FUNCTION public.admin_kyc_rider_directory(p_branch_id uuid DEFAULT NULL)
RETURNS TABLE(staff_id uuid, branch_id uuid, full_name text, phone_e164 text, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT DISTINCT p.id, d.branch_id, p.full_name, p.phone_e164, p.email
  FROM public.staff_documents d
  JOIN public.profiles p ON p.id=d.staff_id
  WHERE d.status<>'deleted'
    AND p.status='active'
    AND p.merged_into_profile_id IS NULL
    AND (p_branch_id IS NULL OR d.branch_id=p_branch_id)
    AND private.has_permission(d.branch_id,'kyc','view')
$$;
REVOKE ALL ON FUNCTION public.admin_kyc_rider_directory(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_kyc_rider_directory(uuid) TO authenticated;

-- Reviewers may reject an approved document when a later audit identifies an issue.
DROP POLICY IF EXISTS staff_documents_update_reviewer ON public.staff_documents;
CREATE POLICY staff_documents_update_reviewer ON public.staff_documents
FOR UPDATE TO authenticated
USING (private.has_permission(branch_id,'kyc','approve') AND status IN ('pending','approved'))
WITH CHECK (
  private.has_permission(branch_id,'kyc','approve')
  AND status IN ('approved','rejected')
  AND reviewed_by=private.current_profile_id()
  AND reviewed_at IS NOT NULL
  AND (status<>'rejected' OR length(btrim(rejection_reason))>=5)
);

-- Realtime changes remain subject to the existing staff_documents RLS policy.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='staff_documents'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_documents;
  END IF;
END $$;

COMMIT;
