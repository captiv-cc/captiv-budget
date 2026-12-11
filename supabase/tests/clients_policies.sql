-- clients : les policies sont fermees a anon, et les droits inchanges.
BEGIN;

-- ── Cas 1 : plus aucune policy ouverte a PUBLIC ───────────────────────────
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relname = 'clients' AND p.polroles = '{0}';  -- 0 = PUBLIC
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 1 : % policy(ies) de clients encore ouverte(s) a PUBLIC.', n;
  END IF;

  SELECT count(*) INTO n
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relname = 'clients'
     AND p.polroles <> ARRAY['authenticated'::regrole]::oid[];
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 1 : % policy(ies) de clients hors du seul role authenticated.', n;
  END IF;

  RAISE NOTICE 'OK  cas 1 : les policies de clients ne visent que authenticated';
END $$;

-- ── Cas 2 : les droits d'un compte authentifie n'ont pas bouge ────────────
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-2222-2222-222222222221","role":"authenticated"}',
  true);

-- Le seed ne pose aucun client : celui-ci est cree par le compte teste
-- lui-meme, ce qui prouve l'ecriture avant de prouver la lecture.
DO $$
DECLARE
  v_org uuid := '11111111-1111-1111-1111-111111111111';
  v_id  uuid;
  n     integer;
BEGIN
  INSERT INTO public.clients (org_id, nom_commercial)
       VALUES (v_org, 'ESSAI POLICIES') RETURNING id INTO v_id;

  SELECT count(*) INTO n FROM public.clients WHERE id = v_id;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 2 : l''admin ne relit pas le client qu''il vient de creer.';
  END IF;

  UPDATE public.clients SET nom_commercial = 'ESSAI POLICIES 2' WHERE id = v_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 2 : l''admin ne peut plus modifier un client de son organisation.';
  END IF;

  DELETE FROM public.clients WHERE id = v_id;
  RAISE NOTICE 'OK  cas 2 : un compte authentifie garde exactement ses droits';
END $$;

-- ── Cas 3 : un appelant anonyme ne lit ni n'ecrit ─────────────────────────
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.clients;
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 3 : anon voit % client(s).', n;
  END IF;

  BEGIN
    INSERT INTO public.clients (org_id, nom_commercial)
         VALUES ('11111111-1111-1111-1111-111111111111', 'ANON');
    RAISE EXCEPTION 'Cas 3 : anon a pu creer un client.';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- attendu
  END;

  RAISE NOTICE 'OK  cas 3 : anon ne lit ni n''ecrit dans clients';
END $$;

ROLLBACK;
