-- ============================================================================
-- Jeu de données de test, BASE LOCALE UNIQUEMENT.
--
-- Joué automatiquement par `supabase start` et `supabase db reset`. Il ne part
-- jamais en production : la production n'est jamais atteinte par le CLI (voir
-- CLAUDE.md, « Base de données »).
--
-- Mot de passe des trois comptes : captiv-local-test
-- Ce sont des comptes jetables sur une base jetable. Aucun ne vaut ailleurs.
-- ============================================================================

-- Plusieurs triggers de la base appellent leurs fonctions sans qualifier le
-- schéma et sans SET search_path (ex. _plans_on_organisation_insert). En prod
-- ça passe par le chemin de recherche de la session ; ici il faut le poser.
SET search_path = public, extensions;

-- ── L'organisation ──────────────────────────────────────────────────────────
INSERT INTO public.organisations (id, legal_name, display_name, email, brand_color)
VALUES ('11111111-1111-1111-1111-111111111111',
        'CAPTIV TEST SARL', 'Captiv Test', 'contact@captiv.example', '#4d9fff')
ON CONFLICT (id) DO NOTHING;

-- ── Les comptes ─────────────────────────────────────────────────────────────
-- On insère directement dans auth.users : en local, GoTrue lit cette table.
DO $$
DECLARE
  r record;
  v_pwd text := crypt('captiv-local-test', gen_salt('bf'));
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('22222222-2222-2222-2222-222222222221'::uuid, 'admin@captiv.example',       'Alex Admin',      'admin'),
      ('22222222-2222-2222-2222-222222222222'::uuid, 'prod@captiv.example',        'Camille Prod',    'charge_prod'),
      ('22222222-2222-2222-2222-222222222223'::uuid, 'prestataire@captiv.example', 'Dominique Presta','prestataire')
    ) AS t(id, email, nom, role)
  LOOP
    -- GoTrue lit ces colonnes de jetons en texte non nullable : un NULL le fait
    -- echouer avec « Database error querying schema », message peu parlant.
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token,
      reauthentication_token
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated',
      r.email, v_pwd, now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', r.nom),
      '', '', '', '', '', '', '', ''
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO auth.identities (
      provider_id, user_id, identity_data, provider, last_sign_in_at,
      created_at, updated_at
    ) VALUES (
      r.id::text, r.id,
      jsonb_build_object('sub', r.id::text, 'email', r.email),
      'email', now(), now(), now()
    ) ON CONFLICT (provider, provider_id) DO NOTHING;

    INSERT INTO public.profiles (id, org_id, full_name, email, role, actif)
    VALUES (r.id, '11111111-1111-1111-1111-111111111111', r.nom, r.email, r.role, true)
    ON CONFLICT (id) DO UPDATE SET org_id = EXCLUDED.org_id, role = EXCLUDED.role;
  END LOOP;
END $$;

-- ── Un projet, pour que les écrans aient quelque chose à montrer ────────────
INSERT INTO public.projects (id, org_id, title, ref_projet, status, date_debut, date_fin, created_by)
VALUES ('33333333-3333-3333-3333-333333333333',
        '11111111-1111-1111-1111-111111111111',
        'Festival de test', 'TEST-001', 'en_cours',
        current_date, current_date + 30,
        '22222222-2222-2222-2222-222222222221')
ON CONFLICT (id) DO NOTHING;
