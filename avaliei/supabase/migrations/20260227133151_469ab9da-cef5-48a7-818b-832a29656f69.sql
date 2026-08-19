
-- Add bio and phone fields to staff_profiles for the profile page
ALTER TABLE public.staff_profiles
  ADD COLUMN IF NOT EXISTS bio text,
  ADD COLUMN IF NOT EXISTS phone text;

-- Create storage bucket for staff avatars
INSERT INTO storage.buckets (id, name, public)
VALUES ('staff-avatars', 'staff-avatars', true)
ON CONFLICT (id) DO NOTHING;

-- Allow authenticated users to upload their own avatar
CREATE POLICY "Staff can upload own avatar"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'staff-avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Allow authenticated users to update their own avatar
CREATE POLICY "Staff can update own avatar"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'staff-avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Allow authenticated users to delete their own avatar
CREATE POLICY "Staff can delete own avatar"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'staff-avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Allow public read access to staff avatars
CREATE POLICY "Public can view staff avatars"
ON storage.objects FOR SELECT
TO public
USING (bucket_id = 'staff-avatars');
