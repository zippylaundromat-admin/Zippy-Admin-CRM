-- Match uploaded image MIME type to the literal file extension without relying
-- on SQL/regex backslash escaping.
ALTER TABLE public.services DROP CONSTRAINT services_check1;
ALTER TABLE public.services ADD CONSTRAINT services_check1 CHECK (
  image_path IS NULL OR (
    image_path LIKE ('services/' || id::text || '/%') AND
    length(split_part(image_path, '/', 3)) = 41 AND
    split_part(image_path, '/', 3) ~ '^[0-9a-f-]+[.]webp$'
    OR image_path LIKE ('services/' || id::text || '/%') AND
    length(split_part(image_path, '/', 3)) = 40 AND
    split_part(image_path, '/', 3) ~ '^[0-9a-f-]+[.]jpg$'
  )
);

CREATE OR REPLACE FUNCTION private.validate_service_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
    RAISE EXCEPTION 'Service identity is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.image_path IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'public-assets' AND o.name = NEW.image_path
      AND ((right(NEW.image_path, 5) = '.webp' AND o.metadata->>'mimetype' = 'image/webp')
        OR (right(NEW.image_path, 4) = '.jpg' AND o.metadata->>'mimetype' = 'image/jpeg'))
      AND (o.metadata->>'size')::bigint BETWEEN 1 AND 307200
  ) THEN
    RAISE EXCEPTION 'Service image must be a compressed WebP or JPEG of at most 300 KB' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;
NOTIFY pgrst,'reload schema';
