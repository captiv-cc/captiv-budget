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
-- ── Où atterrissent les champs ──────────────────────────────────────────────
--
-- Sur `contacts`, à côté de l'IBAN et du SIRET qui y sont déjà et que la
-- page Annuaire édite depuis toujours. Une table d'identité séparée aurait
-- mieux cloisonné le numéro de sécurité sociale, mais elle aurait coupé la
-- fiche d'un intermittent en deux endroits dont l'un n'est pas l'annuaire,
-- pour un IBAN qui reste exposé de toute façon.
--
-- ⚠️ Conséquence, dite plutôt que subie : `contacts` est lisible par TOUT
-- user de l'organisation, prestataires attachés compris
-- (cf. contacts_scoped_read, 20260504_equipe_perm2_rls). Le jour où
-- quelqu'un ne doit pas voir un IBAN, c'est cette policy qu'il faut
-- reprendre, pour toutes les colonnes sensibles à la fois.
--
-- Les pièces jointes (identité, carte vitale, RIB) partent au contrat signé
-- (arbitrage du 09/12). La suppression des objets de stockage se fait côté
-- application : Postgres ne peut que vider la référence.
--
-- Dépend de 20261123a_embauches.sql et des migrations notifications desk
-- (colonnes link_web / project_id sur `notifications`). Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── 1. Ce qu'il manquait à l'annuaire ───────────────────────────────────────
-- La liste vient d'Hugo (09/12) : c'est exactement ce qu'il demande à un
-- intermittent avant de l'embaucher, ni plus ni moins. `IF NOT EXISTS`
-- partout : certaines colonnes existent déjà hors migrations.
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS genre text,
  ADD COLUMN IF NOT EXISTS lieu_naissance text,
  ADD COLUMN IF NOT EXISTS numero_secu text,
  ADD COLUMN IF NOT EXISTS numero_conges_spectacles text,
  ADD COLUMN IF NOT EXISTS visite_medicale_le date,
  ADD COLUMN IF NOT EXISTS impots_pays text,
  ADD COLUMN IF NOT EXISTS abattement_forfaitaire boolean,
  ADD COLUMN IF NOT EXISTS iban text,
  ADD COLUMN IF NOT EXISTS bic text;

-- Trois états et pas deux : NULL = la question n'a pas été posée, ce qui
-- n'est pas la même chose qu'un refus.
COMMENT ON COLUMN contacts.abattement_forfaitaire IS
  'Abattement forfaitaire pour frais professionnels. NULL = non renseigné.';
COMMENT ON COLUMN contacts.impots_pays IS
  'Où la personne déclare ses impôts : france | etranger. NULL = non renseigné.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contacts_impots_pays_check'
  ) THEN
    ALTER TABLE contacts ADD CONSTRAINT contacts_impots_pays_check
      CHECK (impots_pays IS NULL OR impots_pays IN ('france', 'etranger'));
  END IF;
END $$;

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

  genre          text,
  date_naissance date,
  lieu_naissance text,
  numero_secu    text,

  numero_conges_spectacles text,
  visite_medicale_le       date,
  impots_pays              text,
  abattement_forfaitaire   boolean,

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
      SELECT NULLIF(btrim(COALESCE(e.prenom, '') || ' ' || COALESCE(e.nom, '')), '')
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
  r      RECORD;
  v_nom  text;
  v_id   uuid;
BEGIN
  SELECT * INTO r FROM _embauche_fiche_resolve(p_token);

  v_nom := NULLIF(btrim(COALESCE(p_fiche->>'nom', '')), '');
  IF v_nom IS NULL THEN
    RAISE EXCEPTION 'le nom est obligatoire' USING ERRCODE = '22023';
  END IF;

  INSERT INTO embauche_fiches (
    org_id, dossier_id, token_id, embauche_id,
    nom, prenom, email, telephone,
    genre, date_naissance, lieu_naissance, numero_secu,
    numero_conges_spectacles, visite_medicale_le, impots_pays,
    abattement_forfaitaire,
    iban, bic,
    adresse, code_postal, ville, pays,
    pieces
  ) VALUES (
    r.org_id, r.dossier_id, r.token_id, r.embauche_id,
    v_nom,
    NULLIF(btrim(COALESCE(p_fiche->>'prenom', '')), ''),
    NULLIF(lower(btrim(COALESCE(p_fiche->>'email', ''))), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'telephone', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'genre', '')), ''),
    NULLIF(p_fiche->>'date_naissance', '')::date,
    NULLIF(btrim(COALESCE(p_fiche->>'lieu_naissance', '')), ''),
    NULLIF(upper(regexp_replace(COALESCE(p_fiche->>'numero_secu', ''), '\s', '', 'g')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'numero_conges_spectacles', '')), ''),
    NULLIF(p_fiche->>'visite_medicale_le', '')::date,
    CASE WHEN p_fiche->>'impots_pays' IN ('france', 'etranger')
         THEN p_fiche->>'impots_pays' END,
    CASE WHEN jsonb_typeof(p_fiche->'abattement_forfaitaire') = 'boolean'
         THEN (p_fiche->>'abattement_forfaitaire')::boolean END,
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

-- ── 8. La cloche sonne quand une fiche arrive ───────────────────────────────
-- Sans ça il faudrait ouvrir le dossier pour savoir, c'est-à-dire se douter
-- de quelque chose. Les fiches arrivent par vagues (un lien collé dans un
-- groupe, cinq réponses dans l'heure) : une notification non lue de moins de
-- six heures s'incrémente au lieu d'en empiler cinq.
CREATE OR REPLACE FUNCTION _embauche_fiche_notifier()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $_embauche_fiche_notifier$
DECLARE
  v_dossier   text;
  v_projet    uuid;
  v_lien      text;
  v_qui       text;
  v_dest      uuid;
  v_prefs     jsonb;
  v_existante RECORD;
  v_n         integer;
BEGIN
  SELECT d.nom, d.project_id INTO v_dossier, v_projet
    FROM embauche_dossiers d WHERE d.id = NEW.dossier_id;
  v_qui := NULLIF(btrim(COALESCE(NEW.prenom, '') || ' ' || NEW.nom), '');

  -- La vue d'ensemble /embauches est réservée aux admin : un chargé de prod
  -- cliquerait sur un refus. L'onglet du projet, lui, s'ouvre pour les deux.
  v_lien := CASE WHEN v_projet IS NULL
                 THEN '/embauches'
                 ELSE '/projets/' || v_projet || '/embauches' END;

  -- Seuls ceux qui peuvent lire une fiche sont prévenus qu'il y en a une.
  FOR v_dest IN
    SELECT p.id FROM profiles p
     WHERE p.org_id = NEW.org_id
       AND p.role IN ('admin', 'charge_prod')
  LOOP
    SELECT notif_prefs INTO v_prefs FROM user_settings WHERE user_id = v_dest;
    IF v_prefs IS NOT NULL
       AND COALESCE((v_prefs->>'embauches_fiches')::boolean, true) = false THEN
      CONTINUE;
    END IF;

    SELECT id, COALESCE((data->>'count')::int, 1) AS cnt INTO v_existante
      FROM notifications
     WHERE user_id = v_dest
       AND type = 'embauche_fiche'
       AND lu = false
       AND data->>'dossier_id' = NEW.dossier_id::text
       AND created_at > now() - interval '6 hours'
     ORDER BY created_at DESC
     LIMIT 1;

    IF v_existante.id IS NOT NULL THEN
      v_n := v_existante.cnt + 1;
      UPDATE notifications
         SET corps = v_n || ' fiches reçues, dernière : ' || COALESCE(v_qui, 'sans nom'),
             data = jsonb_set(COALESCE(data, '{}'::jsonb), '{count}', to_jsonb(v_n)),
             created_at = now()
       WHERE id = v_existante.id;
    ELSE
      INSERT INTO notifications (user_id, type, titre, corps, link_web, project_id, data)
      VALUES (
        v_dest,
        'embauche_fiche',
        'Fiche intermittent reçue',
        COALESCE(v_qui, 'Quelqu''un') || ' a rempli sa fiche'
          || COALESCE(' pour ' || v_dossier, ''),
        v_lien,
        v_projet,
        jsonb_build_object(
          'dossier_id', NEW.dossier_id,
          'dossier_nom', v_dossier,
          'count', 1
        )
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$_embauche_fiche_notifier$;

DROP TRIGGER IF EXISTS trg_embauche_fiche_notifier ON embauche_fiches;
CREATE TRIGGER trg_embauche_fiche_notifier
  AFTER INSERT ON embauche_fiches
  FOR EACH ROW
  EXECUTE FUNCTION _embauche_fiche_notifier();

-- ── 9. Application d'une fiche ──────────────────────────────────────────────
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

  -- COALESCE partout : un champ retenu mais vide dans la fiche ne doit pas
  -- effacer ce qui est déjà connu.
  UPDATE contacts SET
    email          = CASE WHEN 'email'          = ANY(a) THEN COALESCE(f.email, email) ELSE email END,
    telephone      = CASE WHEN 'telephone'      = ANY(a) THEN COALESCE(f.telephone, telephone) ELSE telephone END,
    genre          = CASE WHEN 'genre'          = ANY(a) THEN COALESCE(f.genre, genre) ELSE genre END,
    date_naissance = CASE WHEN 'date_naissance' = ANY(a) THEN COALESCE(f.date_naissance, date_naissance) ELSE date_naissance END,
    lieu_naissance = CASE WHEN 'lieu_naissance' = ANY(a) THEN COALESCE(f.lieu_naissance, lieu_naissance) ELSE lieu_naissance END,
    numero_secu    = CASE WHEN 'numero_secu'    = ANY(a) THEN COALESCE(f.numero_secu, numero_secu) ELSE numero_secu END,
    numero_conges_spectacles = CASE WHEN 'numero_conges_spectacles' = ANY(a)
                                    THEN COALESCE(f.numero_conges_spectacles, numero_conges_spectacles)
                                    ELSE numero_conges_spectacles END,
    visite_medicale_le = CASE WHEN 'visite_medicale_le' = ANY(a) THEN COALESCE(f.visite_medicale_le, visite_medicale_le) ELSE visite_medicale_le END,
    impots_pays        = CASE WHEN 'impots_pays'        = ANY(a) THEN COALESCE(f.impots_pays, impots_pays) ELSE impots_pays END,
    abattement_forfaitaire = CASE WHEN 'abattement_forfaitaire' = ANY(a)
                                  THEN COALESCE(f.abattement_forfaitaire, abattement_forfaitaire)
                                  ELSE abattement_forfaitaire END,
    -- L'IBAN et le BIC vont ensemble : un IBAN neuf avec l'ancien BIC ferait
    -- un virement rejeté.
    iban = CASE WHEN 'iban' = ANY(a) THEN COALESCE(f.iban, iban) ELSE iban END,
    bic  = CASE WHEN 'iban' = ANY(a) AND f.iban IS NOT NULL THEN f.bic ELSE bic END,
    address     = CASE WHEN 'adresse' = ANY(a) THEN COALESCE(f.adresse, address) ELSE address END,
    code_postal = CASE WHEN 'adresse' = ANY(a) THEN COALESCE(f.code_postal, code_postal) ELSE code_postal END,
    ville       = CASE WHEN 'adresse' = ANY(a) THEN COALESCE(f.ville, ville) ELSE ville END,
    pays        = CASE WHEN 'adresse' = ANY(a) THEN COALESCE(f.pays, pays) ELSE pays END
  WHERE id = p_contact_id;

  -- La ligne d'embauche suit : c'est elle que le tableur affiche.
  IF f.embauche_id IS NOT NULL THEN
    UPDATE embauches SET
      contact_id   = COALESCE(contact_id, p_contact_id),
      email        = COALESCE(f.email, email),
      telephone    = COALESCE(f.telephone, telephone),
      infos_recues = true,
      updated_at   = now()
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
-- 1. Les colonnes d'annuaire :
--      SELECT column_name FROM information_schema.columns
--       WHERE table_name = 'contacts'
--         AND column_name IN ('genre','lieu_naissance','numero_secu',
--                             'numero_conges_spectacles','visite_medicale_le',
--                             'impots_pays','abattement_forfaitaire','iban','bic');
--
-- 2. Les deux tables et le bucket :
--      SELECT table_name FROM information_schema.tables
--       WHERE table_name IN ('embauche_fiche_tokens','embauche_fiches');
--      SELECT id, file_size_limit FROM storage.buckets WHERE id = 'embauche-pieces';
--
-- 3. La RLS est active :
--      SELECT relname, relrowsecurity FROM pg_class
--       WHERE relname IN ('embauche_fiche_tokens','embauche_fiches');
--
-- 4. Le formulaire ne lit rien : anon ne doit voir que ces deux fonctions.
--      SELECT routine_name FROM information_schema.routine_privileges
--       WHERE grantee = 'anon' AND routine_name LIKE 'embauche_fiche%';
--
-- 5. Un lien inexistant est refusé (28000) :
--      SELECT embauche_fiche_contexte('nimporte-quoi');
--
-- 6. La cloche : après une fiche de test, une ligne par admin / chargé de prod.
--      SELECT user_id, titre, corps FROM notifications WHERE type = 'embauche_fiche';
-- ════════════════════════════════════════════════════════════════════════════
