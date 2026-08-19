
-- Create auth users for seeding (using raw_app_meta_data to set provider)
-- These are test users with password 'password123'

-- Admin
INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
VALUES
  ('b0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'admin@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Carlos Admin"}', now(), now(), 'authenticated', 'authenticated'),
  -- Teacher 1
  ('b0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'prof.ana@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Ana Professora"}', now(), now(), 'authenticated', 'authenticated'),
  -- Teacher 2
  ('b0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'prof.bruno@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Bruno Professor"}', now(), now(), 'authenticated', 'authenticated'),
  -- Coordinator
  ('b0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'coord.maria@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Maria Coordenadora"}', now(), now(), 'authenticated', 'authenticated'),
  -- Psychologist
  ('b0000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'psico.joana@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Joana Psicóloga"}', now(), now(), 'authenticated', 'authenticated'),
  -- Students 1-6
  ('b0000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000000', 'lucas@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Lucas Oliveira"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000000', 'maria@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Maria Santos"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000000', 'pedro@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Pedro Almeida"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000000', 'julia@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Júlia Costa"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000014', '00000000-0000-0000-0000-000000000000', 'rafael@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Rafael Lima"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000015', '00000000-0000-0000-0000-000000000000', 'camila@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Camila Ferreira"}', now(), now(), 'authenticated', 'authenticated');

-- Also create identities for each user
INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
VALUES
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000001', '{"sub":"b0000000-0000-0000-0000-000000000001","email":"admin@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000001', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000002', '{"sub":"b0000000-0000-0000-0000-000000000002","email":"prof.ana@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000002', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000003', '{"sub":"b0000000-0000-0000-0000-000000000003","email":"prof.bruno@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000003', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000004', '{"sub":"b0000000-0000-0000-0000-000000000004","email":"coord.maria@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000004', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000005', '{"sub":"b0000000-0000-0000-0000-000000000005","email":"psico.joana@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000005', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000010', '{"sub":"b0000000-0000-0000-0000-000000000010","email":"lucas@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000010', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000011', '{"sub":"b0000000-0000-0000-0000-000000000011","email":"maria@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000011', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000012', '{"sub":"b0000000-0000-0000-0000-000000000012","email":"pedro@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000012', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000013', '{"sub":"b0000000-0000-0000-0000-000000000013","email":"julia@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000013', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000014', '{"sub":"b0000000-0000-0000-0000-000000000014","email":"rafael@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000014', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000015', '{"sub":"b0000000-0000-0000-0000-000000000015","email":"camila@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000015', now(), now(), now());
