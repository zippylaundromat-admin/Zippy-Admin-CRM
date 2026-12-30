-- Keep WebP as the preferred output and allow compressed JPEG when browser
-- canvas implementations cannot encode WebP.
ALTER TABLE public.services DROP CONSTRAINT services_check1;
ALTER TABLE public.services ADD CONSTRAINT services_check1 CHECK (
  image_path IS NULL OR image_path ~ ('^services/' || id::text || '/[0-9a-f-]{36}\\.(webp|jpg)$')
);

CREATE OR REPLACE FUNCTION private.validate_service_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
    RAISE EXCEPTION 'Service identity is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.image_path IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'public-assets' AND o.name = NEW.image_path
      AND ((NEW.image_path ~ '\\.webp$' AND o.metadata->>'mimetype' = 'image/webp')
        OR (NEW.image_path ~ '\\.jpg$' AND o.metadata->>'mimetype' = 'image/jpeg'))
      AND (o.metadata->>'size')::bigint BETWEEN 1 AND 307200
  ) THEN
    RAISE EXCEPTION 'Service image must be a compressed WebP or JPEG of at most 300 KB' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;
NOTIFY pgrst,'reload schema';
