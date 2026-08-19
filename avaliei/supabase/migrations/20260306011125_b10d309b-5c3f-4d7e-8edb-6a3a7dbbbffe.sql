
-- Add auto-increment external_id to subjects starting at 1001
CREATE SEQUENCE IF NOT EXISTS public.subjects_external_id_seq START WITH 1001;

ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS external_id integer NOT NULL DEFAULT nextval('public.subjects_external_id_seq') UNIQUE;

ALTER SEQUENCE public.subjects_external_id_seq OWNED BY public.subjects.external_id;
