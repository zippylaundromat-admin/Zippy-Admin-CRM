BEGIN;

-- A staff document's version is part of its immutable private storage path.
-- Review updates must advance updated_at without changing that file version.
CREATE FUNCTION private.preserve_staff_document_storage_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Record identity and creation timestamp are immutable' USING ERRCODE='23514';
  END IF;
  NEW.version := OLD.version;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION private.preserve_staff_document_storage_version() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS set_updated_at ON public.staff_documents;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.staff_documents
FOR EACH ROW EXECUTE FUNCTION private.preserve_staff_document_storage_version();

COMMIT;
