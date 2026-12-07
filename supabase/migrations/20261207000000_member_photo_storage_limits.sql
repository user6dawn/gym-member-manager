-- Member photos live in the public "gym.members" bucket. The public
-- registration form uploads to it with the anon key, so the limits that the
-- form checks in the browser are enforced here as well.

-- Bucket-level limits: images only, at most 5 MB (matches lib/image-utils.ts).
UPDATE storage.buckets
SET file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'gym.members';

-- Restrictive policies narrow any broader permissive policies that already
-- exist in the hosted project; they do not grant access on their own.

-- Anonymous uploads may only create new files under profiles/ in this bucket.
DROP POLICY IF EXISTS gym_members_anon_insert_profiles_only ON storage.objects;
CREATE POLICY gym_members_anon_insert_profiles_only
  ON storage.objects AS RESTRICTIVE FOR INSERT TO anon
  WITH CHECK (
    bucket_id <> 'gym.members'
    OR (storage.foldername(name))[1] = 'profiles'
  );

-- Anonymous users can never overwrite or delete member photos.
DROP POLICY IF EXISTS gym_members_anon_no_update ON storage.objects;
CREATE POLICY gym_members_anon_no_update
  ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon
  USING (bucket_id <> 'gym.members')
  WITH CHECK (bucket_id <> 'gym.members');

DROP POLICY IF EXISTS gym_members_anon_no_delete ON storage.objects;
CREATE POLICY gym_members_anon_no_delete
  ON storage.objects AS RESTRICTIVE FOR DELETE TO anon
  USING (bucket_id <> 'gym.members');

-- Signed-in staff: only admins may change or remove member photos.
DROP POLICY IF EXISTS gym_members_staff_update_admin_only ON storage.objects;
CREATE POLICY gym_members_staff_update_admin_only
  ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'gym.members' OR public.current_app_role() = 'admin')
  WITH CHECK (bucket_id <> 'gym.members' OR public.current_app_role() = 'admin');

DROP POLICY IF EXISTS gym_members_staff_delete_admin_only ON storage.objects;
CREATE POLICY gym_members_staff_delete_admin_only
  ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'gym.members' OR public.current_app_role() = 'admin');

-- Admins can delete photos they replace or that belong to deleted members.
DROP POLICY IF EXISTS gym_members_admin_delete ON storage.objects;
CREATE POLICY gym_members_admin_delete
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'gym.members' AND public.current_app_role() = 'admin');

-- The Storage API reads objects before deleting them, so admins also need
-- SELECT on this bucket for remove() to work.
DROP POLICY IF EXISTS gym_members_admin_select ON storage.objects;
CREATE POLICY gym_members_admin_select
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'gym.members' AND public.current_app_role() = 'admin');
