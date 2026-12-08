-- ════════════════════════════════════════════════════════════════════════════
-- EMBAUCHES — phase 3 : la fiche que l'intermittent remplit lui-même
-- Date      : 2026-12-09
-- ════════════════════════════════════════════════════════════════════════════
--
-- Le compteur « infos manquantes » ne descendait pas : la date de naissance
-- et l'adresse ne sont saisies nulle part, et ce n'est pas à la production
-- de courir après. Un lien, la personne remplit, c'est tout.
--
-- Deux liens, une seule mécanique (arbitrage du 09/12) :
--   · lien GÉNÉRAL   : `embauche_id IS NULL`, diffusable dans un groupe ;
--   · lien PERSONNEL : `embauche_id` renseigné, la fiche arrive déjà
--     rattachée à quelqu'un, donc rien à arbitrer.
--
-- ── Ce qui rend un lien diffusable supportable ──────────────────────────────
--
-- Le formulaire est en ÉCRITURE SEULE. Il ne relit jamais l'annuaire, ne dit
-- jamais si un email y est connu, ne renvoie jamais ce qui est déjà
-- enregistré. Un lien qui fuit hors du groupe ne donne donc accès à rien :
-- il permet d'envoyer une fiche, pas d'en lire une. C'est la propriété qui
-- porte tout le reste, et aucune RPC publique ajoutée ici ne doit la casser.
--
-- Une fiche reçue n'écrit RIEN dans l'annuaire. Elle atterrit dans
-- `embauche_fiches` et attend. L'application est un geste authentifié
-- (`embauche_fiche_appliquer`), champ par champ, donc deux homonymes, une
-- personne qui remplit deux fois, ou une valeur juste écrasée par une fausse
-- se voient et s'arbitrent au lieu de se produire en silence.
--
-- ── Les données sensibles ───────────────────────────────────────────────────
--
-- ⚠️ `contacts` est lisible par TOUT user de l'organisation, prestataires
-- compris (cf. contacts_scoped_read, 20260504_equipe_perm2_rls). Le numéro
-- de sécurité sociale et l'IBAN n'y ont donc rien à faire : ils vivent dans
-- `contact_identites`, lisible des seuls admin et chargés de prod. Les
-- fiches reçues, qui portent les mêmes valeurs en clair avant arbitrage,
-- sont gardées pareil.
--
-- Les pièces jointes (identité, carte vitale, RIB) partent au contrat signé
-- (arbitrage du 09/12). La suppression des objets de stockage se fait côté
-- application : Postgres ne peut que vider la référence.
--
-- Dépend de 20261123a_embauches.sql. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── 1. L'identité, côté annuaire ────────────────────────────────────────────
-- Une ligne par contact, créée seulement quand il y a quelque chose dedans.
-- La date de naissance et l'adresse restent sur `contacts` : elles y sont
-- déjà, d'autres modules les lisent, et elles ne sont pas sensibles au même
-- titre. Ici, uniquement ce qui ne doit pas traîner.
CREATE TABLE IF NOT EXISTS contact_identites (
  contact_id uuid PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
  org_id     uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,

  -- État civil tel que Movinmotion le demande : le nom de naissance diffère
  -- du nom d'usage plus souvent qu'on ne croit, et les prénoms d'état civil
  -- ne sont pas le prénom courant.
  nom_naissance  text,
  prenoms        text,
  lieu_naissance text,
  pays_naissance text,
  nationalite    text,

  num_secu text,

  -- C'est la production qui verse les nets : l'IBAN sert à ça et à rien
  -- d'autre.
  iban text,
  bic  text,

  maj_le  timestamptz NOT NULL DEFAULT now(),
  maj_par uuid REFERENCES profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_contact_identites_org
  ON contact_identites(org_id);

COMMENT ON TABLE contact_identites IS
  'Identité légale et coordonnées bancaires d''un contact. Séparée de contacts, que tout user de l''org peut lire.';

ALTER TABLE contact_identites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "contact_identites_prod" ON contact_identites;
CREATE POLICY "contact_identites_prod" ON contact_identites
  FOR ALL
  USING (
    org_id = get_user_org_id()
    AND (is_admin() OR current_user_role() = 'charge_prod')
  )
  WITH CHECK (
    org_id = get_user_org_id()
    AND (is_admin() OR current_user_role() = 'charge_prod')
  );

-- ── 2. Les liens ────────────────────────────────────────────────────────────
-- Pas d'usage unique : un lien qui se consume au premier envoi se grille sur
-- une faute de frappe, et il faut alors en renvoyer un. L'expiration et la
-- révocation suffisent à fermer la porte, et chaque usage est compté.
CREATE TABLE IF NOT EXISTS embauche_fiche_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  dossier_id uuid NOT NULL REFERENCES embauche_dossiers(id) ON DELETE CASCADE,

  -- NULL = lien général, diffusable. Renseigné = lien personnel, la fiche
  -- reçue arrive déjà rattachée.
  embauche_id uuid REFERENCES embauches(id) ON DELETE CASCADE,

  token text NOT NULL UNIQUE,
  label text,

  created_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  expires_at timestamptz,

  -- Garde-fou : un lien diffusé ne doit pas pouvoir servir de boîte à spam.
  usage_count integer NOT NULL DEFAULT 0,
  usage_max   integer NOT NULL DEFAULT 200,

  last_used_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS embauche_fiche_tokens_token_idx
  ON embauche_fiche_tokens(token);
CREATE INDEX IF NOT EXISTS embauche_fiche_tokens_dossier_idx
  ON embauche_fiche_tokens(dossier_id);
-- Un seul lien personnel vivant par embauche : en régénérer un révoque
-- l'ancien côté application, l'index empêche les doublons silencieux.
CREATE UNIQUE INDEX IF NOT EXISTS embauche_fiche_tokens_embauche_vivant_idx
  ON embauche_fiche_tokens(embauche_id)
  WHERE embauche_id IS NOT NULL AND revoked_at IS NULL;

COMMENT ON TABLE embauche_fiche_tokens IS
  'Liens de collecte de la fiche intermittent. embauche_id NULL = lien général diffusable.';

ALTER TABLE embauche_fiche_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "embauche_fiche_tokens_prod" ON embauche_fiche_tokens;
CREATE POLICY "embauche_fiche_tokens_prod" ON embauche_fiche_tokens
  FOR ALL
  USING (
    org_id = get_user_org_id()
    AND (is_admin() OR current_user_role() = 'charge_prod')
  )
  WITH CHECK (
    org_id = get_user_org_id()
    AND (is_admin() OR current_user_role() = 'charge_prod')
  );

-- ── 3. Les fiches reçues ────────────────────────────────────────────────────
-- Une soumission, telle qu'elle a été tapée. Rien n'en sort tant que
-- quelqu'un ne l'a pas appliquée.
CREATE TABLE IF NOT EXISTS embauche_fiches (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  dossier_id uuid NOT NULL REFERENCES embauche_dossiers(id) ON DELETE CASCADE,
  token_id   uuid REFERENCES embauche_fiche_tokens(id) ON DELETE SET NULL,

  -- Rattachement d'origine, quand le lien était personnel.
  embauche_id uuid REFERENCES embauches(id) ON DELETE SET NULL,

  -- Ce que la personne a déclaré. Aucun NOT NULL au-delà du nom : une fiche
  -- incomplète vaut mieux qu'une fiche refusée, le manque se voit à l'écran.
  nom       text NOT NULL,
  prenom    text,
  email     text,
  telephone text,

  nom_naissance  text,
  prenoms        text,
  date_naissance date,
  lieu_naissance text,
  pays_naissance text,
  nationalite    text,
  num_secu       text,

  iban text,
  bic  text,

  adresse     text,
  code_postal text,
  ville       text,
  pays        text,

  -- [{ path, nom, type, taille }] — objets du bucket embauche-pieces.
  pieces jsonb NOT NULL DEFAULT '[]'::jsonb,

  statut text NOT NULL DEFAULT 'en_attente'
         CHECK (statut IN ('en_attente', 'appliquee', 'ignoree')),
  -- Le contact retenu au moment de l'application.
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  traite_le  timestamptz,
  traite_par uuid REFERENCES profiles(id) ON DELETE SET NULL,

  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_embauche_fiches_dossier
  ON embauche_fiches(dossier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_embauche_fiches_attente
  ON embauche_fiches(org_id) WHERE statut = 'en_attente';
CREATE INDEX IF NOT EXISTS idx_embauche_fiches_email
  ON embauche_fiches(lower(email)) WHERE email IS NOT NULL;

COMMENT ON TABLE embauche_fiches IS
  'Fiches envoyées par les intermittents. Rien n''entre dans l''annuaire sans embauche_fiche_appliquer.';

ALTER TABLE embauche_fiches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "embauche_fiches_prod" ON embauche_fiches;
CREATE POLICY "embauche_fiches_prod" ON embauche_fiches
  FOR ALL
  USING (
    org_id = get_user_org_id()
    AND (is_admin() OR current_user_role() = 'charge_prod')
  )
  WITH CHECK (
    org_id = get_user_org_id()
    AND (is_admin() OR current_user_role() = 'charge_prod')
  );

-- ── 4. Le bucket des pièces ─────────────────────────────────────────────────
-- Privé. Le premier segment du path est l'ID du token (pas le token lui-même,
-- qui est le secret) : un anonyme ne dépose que sous un lien vivant, et ne
-- lit jamais rien, pas même ce qu'il vient de déposer.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'embauche-pieces', 'embauche-pieces', false, 10485760,
  ARRAY['image/jpeg', 'image/png', 'image/heic', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
  SET file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "embauche-pieces insert anon"   ON storage.objects;
DROP POLICY IF EXISTS "embauche-pieces read prod"     ON storage.objects;
DROP POLICY IF EXISTS "embauche-pieces delete prod"   ON storage.objects;

CREATE POLICY "embauche-pieces insert anon"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'embauche-pieces'
    AND EXISTS (
      SELECT 1 FROM embauche_fiche_tokens t
       WHERE t.id = split_part(storage.objects.name, '/', 1)::uuid
         AND t.revoked_at IS NULL
         AND (t.expires_at IS NULL OR t.expires_at > now())
    )
  );

CREATE POLICY "embauche-pieces read prod"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'embauche-pieces'
    AND EXISTS (
      SELECT 1 FROM embauche_fiche_tokens t
       WHERE t.id = split_part(storage.objects.name, '/', 1)::uuid
         AND t.org_id = get_user_org_id()
         AND (is_admin() OR current_user_role() = 'charge_prod')
    )
  );

CREATE POLICY "embauche-pieces delete prod"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'embauche-pieces'
    AND EXISTS (
      SELECT 1 FROM embauche_fiche_tokens t
       WHERE t.id = split_part(storage.objects.name, '/', 1)::uuid
         AND t.org_id = get_user_org_id()
         AND (is_admin() OR current_user_role() = 'charge_prod')
    )
  );

-- ── 5. Résolution du lien ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION _embauche_fiche_resolve(p_token text)
RETURNS TABLE(
  token_id    uuid,
  org_id      uuid,
  dossier_id  uuid,
  embauche_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $_embauche_fiche_resolve$
DECLARE
  v RECORD;
BEGIN
  SELECT t.id, t.org_id, t.dossier_id, t.embauche_id, t.usage_count, t.usage_max
    INTO v
    FROM embauche_fiche_tokens t
   WHERE t.token = p_token
     AND t.revoked_at IS NULL
     AND (t.expires_at IS NULL OR t.expires_at > now());

  IF v.id IS NULL THEN
    RAISE EXCEPTION 'lien invalide ou expiré' USING ERRCODE = '28000';
  END IF;

  IF v.usage_count >= v.usage_max THEN
    RAISE EXCEPTION 'lien épuisé' USING ERRCODE = '28000';
  END IF;

  RETURN QUERY SELECT v.id, v.org_id, v.dossier_id, v.embauche_id;
END;
$_embauche_fiche_resolve$;

REVOKE ALL ON FUNCTION _embauche_fiche_resolve(text) FROM PUBLIC;

-- ── 6. Contexte du formulaire ───────────────────────────────────────────────
-- Strictement ce qu'il faut pour que la personne sache à qui elle écrit et
-- pour quoi. Aucune donnée d'annuaire, aucune liste d'équipe, et sur un lien
-- personnel seulement le nom du destinataire, qui le connaît déjà.
CREATE OR REPLACE FUNCTION embauche_fiche_contexte(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $embauche_fiche_contexte$
DECLARE
  r        RECORD;
  v_result jsonb;
BEGIN
  SELECT * INTO r FROM _embauche_fiche_resolve(p_token);

  SELECT jsonb_build_object(
    'token_id', r.token_id,
    'personnel', r.embauche_id IS NOT NULL,
    'destinataire', CASE WHEN r.embauche_id IS NULL THEN NULL ELSE (
      SELECT trim(COALESCE(e.prenom, '') || ' ' || COALESCE(e.nom, ''))
        FROM embauches e WHERE e.id = r.embauche_id
    ) END,
    'dossier', (
      SELECT jsonb_build_object('nom', d.nom, 'date_debut', d.date_debut, 'date_fin', d.date_fin)
        FROM embauche_dossiers d WHERE d.id = r.dossier_id
    ),
    'projet', (
      SELECT jsonb_build_object('nom', p.title)
        FROM embauche_dossiers d
        JOIN projects p ON p.id = d.project_id
       WHERE d.id = r.dossier_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'display_name', o.display_name,
        'legal_name', o.legal_name,
        'logo_url_clair', o.logo_url_clair,
        'logo_url_sombre', o.logo_url_sombre,
        'logo_banner_url', o.logo_banner_url,
        'brand_color', o.brand_color
      )
      FROM organisations o WHERE o.id = r.org_id
    )
  ) INTO v_result;

  RETURN v_result;
END;
$embauche_fiche_contexte$;

REVOKE ALL ON FUNCTION embauche_fiche_contexte(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION embauche_fiche_contexte(text) TO anon, authenticated;

-- ── 7. Dépôt d'une fiche ────────────────────────────────────────────────────
-- Whitelist explicite : ce qui n'est pas listé ici n'entre pas, quoi que le
-- client envoie. Ne renvoie rien de l'annuaire, pas même « cet email existe ».
CREATE OR REPLACE FUNCTION embauche_fiche_soumettre(p_token text, p_fiche jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $embauche_fiche_soumettre$
DECLARE
  r       RECORD;
  v_nom   text;
  v_id    uuid;
BEGIN
  SELECT * INTO r FROM _embauche_fiche_resolve(p_token);

  v_nom := NULLIF(btrim(COALESCE(p_fiche->>'nom', '')), '');
  IF v_nom IS NULL THEN
    RAISE EXCEPTION 'le nom est obligatoire' USING ERRCODE = '22023';
  END IF;

  INSERT INTO embauche_fiches (
    org_id, dossier_id, token_id, embauche_id,
    nom, prenom, email, telephone,
    nom_naissance, prenoms, date_naissance, lieu_naissance, pays_naissance,
    nationalite, num_secu, iban, bic,
    adresse, code_postal, ville, pays,
    pieces
  ) VALUES (
    r.org_id, r.dossier_id, r.token_id, r.embauche_id,
    v_nom,
    NULLIF(btrim(COALESCE(p_fiche->>'prenom', '')), ''),
    NULLIF(lower(btrim(COALESCE(p_fiche->>'email', ''))), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'telephone', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'nom_naissance', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'prenoms', '')), ''),
    NULLIF(p_fiche->>'date_naissance', '')::date,
    NULLIF(btrim(COALESCE(p_fiche->>'lieu_naissance', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'pays_naissance', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'nationalite', '')), ''),
    NULLIF(upper(regexp_replace(COALESCE(p_fiche->>'num_secu', ''), '\s', '', 'g')), ''),
    NULLIF(upper(regexp_replace(COALESCE(p_fiche->>'iban', ''), '\s', '', 'g')), ''),
    NULLIF(upper(btrim(COALESCE(p_fiche->>'bic', ''))), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'adresse', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'code_postal', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'ville', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'pays', '')), ''),
    COALESCE(p_fiche->'pieces', '[]'::jsonb)
  )
  RETURNING id INTO v_id;

  UPDATE embauche_fiche_tokens
     SET usage_count = usage_count + 1,
         last_used_at = now()
   WHERE id = r.token_id;

  -- Un accusé, rien de plus : pas d'ID exploitable, pas d'état de l'annuaire.
  RETURN jsonb_build_object('ok', true);
END;
$embauche_fiche_soumettre$;

REVOKE ALL ON FUNCTION embauche_fiche_soumettre(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION embauche_fiche_soumettre(text, jsonb) TO anon, authenticated;

-- ── 8. Application d'une fiche ──────────────────────────────────────────────
-- Le geste authentifié qui fait entrer la fiche dans l'annuaire. `p_champs`
-- liste ce qui est retenu : une fiche peut être juste sur l'adresse et
-- fausse sur l'IBAN, et on n'applique alors que l'adresse.
CREATE OR REPLACE FUNCTION embauche_fiche_appliquer(
  p_fiche_id   uuid,
  p_contact_id uuid,
  p_champs     text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $embauche_fiche_appliquer$
DECLARE
  f RECORD;
  a text[] := COALESCE(p_champs, ARRAY[]::text[]);
BEGIN
  SELECT * INTO f
    FROM embauche_fiches
   WHERE id = p_fiche_id
     AND org_id = get_user_org_id()
     AND (is_admin() OR current_user_role() = 'charge_prod');

  IF f.id IS NULL THEN
    RAISE EXCEPTION 'fiche introuvable' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM contacts c
     WHERE c.id = p_contact_id AND c.org_id = f.org_id
  ) THEN
    RAISE EXCEPTION 'contact introuvable' USING ERRCODE = '42501';
  END IF;

  -- Ce qui vit sur contacts : lisible de toute l'org, donc rien de sensible.
  UPDATE contacts SET
    email          = CASE WHEN 'email'          = ANY(a) THEN COALESCE(f.email, email)          ELSE email END,
    telephone      = CASE WHEN 'telephone'      = ANY(a) THEN COALESCE(f.telephone, telephone)  ELSE telephone END,
    date_naissance = CASE WHEN 'date_naissance' = ANY(a) THEN COALESCE(f.date_naissance, date_naissance) ELSE date_naissance END,
    address        = CASE WHEN 'adresse'        = ANY(a) THEN COALESCE(f.adresse, address)      ELSE address END,
    code_postal    = CASE WHEN 'adresse'        = ANY(a) THEN COALESCE(f.code_postal, code_postal) ELSE code_postal END,
    ville          = CASE WHEN 'adresse'        = ANY(a) THEN COALESCE(f.ville, ville)          ELSE ville END,
    pays           = CASE WHEN 'adresse'        = ANY(a) THEN COALESCE(f.pays, pays)            ELSE pays END
  WHERE id = p_contact_id;

  -- Ce qui vit à part.
  IF a && ARRAY['nom_naissance', 'prenoms', 'lieu_naissance', 'pays_naissance',
                'nationalite', 'num_secu', 'iban'] THEN
    INSERT INTO contact_identites (contact_id, org_id) VALUES (p_contact_id, f.org_id)
    ON CONFLICT (contact_id) DO NOTHING;

    UPDATE contact_identites SET
      nom_naissance  = CASE WHEN 'nom_naissance'  = ANY(a) THEN COALESCE(f.nom_naissance, nom_naissance)   ELSE nom_naissance END,
      prenoms        = CASE WHEN 'prenoms'        = ANY(a) THEN COALESCE(f.prenoms, prenoms)               ELSE prenoms END,
      lieu_naissance = CASE WHEN 'lieu_naissance' = ANY(a) THEN COALESCE(f.lieu_naissance, lieu_naissance) ELSE lieu_naissance END,
      pays_naissance = CASE WHEN 'pays_naissance' = ANY(a) THEN COALESCE(f.pays_naissance, pays_naissance) ELSE pays_naissance END,
      nationalite    = CASE WHEN 'nationalite'    = ANY(a) THEN COALESCE(f.nationalite, nationalite)       ELSE nationalite END,
      num_secu       = CASE WHEN 'num_secu'       = ANY(a) THEN COALESCE(f.num_secu, num_secu)             ELSE num_secu END,
      -- L'IBAN et le BIC vont ensemble : un IBAN neuf avec l'ancien BIC
      -- ferait un virement rejeté.
      iban           = CASE WHEN 'iban'           = ANY(a) THEN COALESCE(f.iban, iban)                     ELSE iban END,
      bic            = CASE WHEN 'iban'           = ANY(a) THEN f.bic                                      ELSE bic END,
      maj_le  = now(),
      maj_par = auth.uid()
    WHERE contact_id = p_contact_id;
  END IF;

  -- La ligne d'embauche suit : c'est elle que le tableur affiche.
  IF f.embauche_id IS NOT NULL THEN
    UPDATE embauches SET
      contact_id = COALESCE(contact_id, p_contact_id),
      email      = COALESCE(f.email, email),
      telephone  = COALESCE(f.telephone, telephone),
      infos_recues = true,
      updated_at = now()
    WHERE id = f.embauche_id;
  END IF;

  UPDATE embauche_fiches
     SET statut = 'appliquee',
         contact_id = p_contact_id,
         traite_le = now(),
         traite_par = auth.uid()
   WHERE id = p_fiche_id;

  RETURN jsonb_build_object('ok', true, 'contact_id', p_contact_id);
END;
$embauche_fiche_appliquer$;

REVOKE ALL ON FUNCTION embauche_fiche_appliquer(uuid, uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION embauche_fiche_appliquer(uuid, uuid, text[]) TO authenticated;

COMMIT;

-- ════════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-MIGRATION
-- ════════════════════════════════════════════════════════════════════════════
--
-- 1. Les trois tables et le bucket :
--      SELECT table_name FROM information_schema.tables
--       WHERE table_name IN ('contact_identites','embauche_fiche_tokens','embauche_fiches');
--      SELECT id, file_size_limit FROM storage.buckets WHERE id = 'embauche-pieces';
--
-- 2. La RLS est active partout :
--      SELECT relname, relrowsecurity FROM pg_class
--       WHERE relname IN ('contact_identites','embauche_fiche_tokens','embauche_fiches');
--
-- 3. Le formulaire ne lit rien : en tant qu'anon, seules
--    embauche_fiche_contexte et embauche_fiche_soumettre doivent répondre.
--      SELECT routine_name FROM information_schema.routine_privileges
--       WHERE grantee = 'anon' AND routine_name LIKE 'embauche_fiche%';
--
-- 4. Un lien révoqué ou expiré est refusé (28000) :
--      SELECT embauche_fiche_contexte('nimporte-quoi');
-- ════════════════════════════════════════════════════════════════════════════
