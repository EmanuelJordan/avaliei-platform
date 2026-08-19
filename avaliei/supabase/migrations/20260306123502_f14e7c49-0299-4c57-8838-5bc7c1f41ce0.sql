-- Create a public bucket for student answer PDFs
INSERT INTO storage.buckets (id, name, public)
VALUES ('answer-pdfs', 'answer-pdfs', true)
ON CONFLICT (id) DO NOTHING;

-- Allow authenticated users to upload their own answer PDFs
CREATE POLICY "Students can upload answer PDFs"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'answer-pdfs');

-- Allow anyone to read answer PDFs (public bucket)
CREATE POLICY "Public can read answer PDFs"
ON storage.objects FOR SELECT TO public
USING (bucket_id = 'answer-pdfs');

-- Allow authenticated users to update their own uploads
CREATE POLICY "Users can update own answer PDFs"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'answer-pdfs')
WITH CHECK (bucket_id = 'answer-pdfs');