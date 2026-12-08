INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'car-photos',
  'car-photos',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "car photos public read" ON storage.objects;
CREATE POLICY "car photos public read"
ON storage.objects
FOR SELECT
TO public
USING (bucket_id = 'car-photos');

DROP POLICY IF EXISTS "owners insert own car photos" ON storage.objects;
CREATE POLICY "owners insert own car photos"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'car-photos'
  AND (storage.foldername(name))[1] = 'owners'
  AND (storage.foldername(name))[2] = (SELECT auth.uid()::text)
);

DROP POLICY IF EXISTS "owners update own car photos" ON storage.objects;
CREATE POLICY "owners update own car photos"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'car-photos'
  AND (storage.foldername(name))[1] = 'owners'
  AND (storage.foldername(name))[2] = (SELECT auth.uid()::text)
)
WITH CHECK (
  bucket_id = 'car-photos'
  AND (storage.foldername(name))[1] = 'owners'
  AND (storage.foldername(name))[2] = (SELECT auth.uid()::text)
);

DROP POLICY IF EXISTS "owners delete own car photos" ON storage.objects;
CREATE POLICY "owners delete own car photos"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'car-photos'
  AND (storage.foldername(name))[1] = 'owners'
  AND (storage.foldername(name))[2] = (SELECT auth.uid()::text)
);
