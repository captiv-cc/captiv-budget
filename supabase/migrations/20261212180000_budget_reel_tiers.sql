-- budget_reel gagne son axe manquant : le tiers.
--
-- Le budget reel est organise par bloc de devis, ce qui repond a « est-ce que
-- je tiens mon previsionnel ». L'argent, lui, circule par tiers : une societe
-- facture cinq lignes en une fois, une personne peut facturer sa
-- pre-production, son tournage, une optique et ses peages en une seule
-- facture. Cette migration pose l'axe ; les ecrans s'y adossent ensuite.
--
-- LA NATURE NE SE DEDUIT PAS DU REGIME. Un frais peut etre une societe qui
-- facture, les peages de Vinci en sont un. Le regime ne sert qu'a preremplir,
-- et la colonne reste modifiable.
--
-- DEUX FONCTIONS SONT CREEES, donc toutes deux se voient retirer EXECUTE a
-- PUBLIC puis nommement a anon et authenticated : aucun compte utilisateur
-- n'a de raison de les appeler, et un trigger SECURITY DEFINER du meme
-- proprietaire n'a besoin d'aucun GRANT. Le compte de fonctions ouvertes a
-- anon dans supabase/tests/securite.sql ne bouge donc pas.

-- ── 1. Les colonnes, sans contrainte pour l'instant ───────────────────────
ALTER TABLE public.budget_reel
  ADD COLUMN IF NOT EXISTS tiers_nature   text,
  ADD COLUMN IF NOT EXISTS fournisseur_id uuid REFERENCES public.fournisseurs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS contact_id     uuid REFERENCES public.contacts(id)     ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS facture_fournisseur_statut   text,
  ADD COLUMN IF NOT EXISTS facture_fournisseur_recue_le date,
  ADD COLUMN IF NOT EXISTS facture_fournisseur_echeance date;

-- ── 2. La table de preremplissage, une seule fois ─────────────────────────
-- Les treize regimes de devis_lines_regime_check sont nommes un par un, et
-- non regroupes par motif : un regime ajoute au CHECK doit apparaitre ici,
-- et le cas 4 du test le dira. Le ELSE couvre le regime absent, qui existe
-- en production puisque budget_reel.regime est nullable sans defaut.
--
-- Une fonction plutot qu'un CASE recopie, parce que la reprise ci-dessous et
-- le trigger ci-apres doivent repondre la meme chose : deux copies du meme
-- tableau divergeraient au premier regime ajoute.
CREATE OR REPLACE FUNCTION public.nature_du_regime(p_regime text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_regime
    WHEN 'Location matériel'       THEN 'societe'
    WHEN 'Technique'               THEN 'societe'
    WHEN 'Prestation'              THEN 'societe'
    WHEN 'Prestation facturée'     THEN 'societe'
    WHEN 'Frais'                   THEN 'societe'
    WHEN 'Frais divers'            THEN 'societe'
    WHEN 'Externe'                 THEN 'personne'
    WHEN 'Ext. Intermittent'       THEN 'personne'
    WHEN 'Intermittent Technicien' THEN 'intermittent'
    WHEN 'Intermittent Artiste'    THEN 'intermittent'
    WHEN 'Intermittent'            THEN 'intermittent'
    WHEN 'Salarié CDD'             THEN 'intermittent'
    WHEN 'Interne'                 THEN 'sans_tiers'
    ELSE 'sans_tiers'
  END
$$;

REVOKE EXECUTE ON FUNCTION public.nature_du_regime(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.nature_du_regime(text) FROM anon, authenticated;

UPDATE public.budget_reel
   SET tiers_nature = public.nature_du_regime(regime)
 WHERE tiers_nature IS NULL;

-- ── 3. Garde : aucune ligne ne sort sans nature ───────────────────────────
-- Une nature absente ferait disparaitre la ligne de la vue par tiers, ce que
-- la spec nomme comme anti-objectif.
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.budget_reel WHERE tiers_nature IS NULL;
  IF n > 0 THEN
    RAISE EXCEPTION 'Reprise incomplete : % ligne(s) de budget_reel sans tiers_nature.', n;
  END IF;
END $$;

-- ── 4. La nature devient obligatoire ──────────────────────────────────────
-- Le DEFAULT existe pour la meme raison que celui pose sur factures.org_id a
-- l'etape 3 : NOT NULL sans lui casserait toute creation de ligne depuis
-- l'app, qui n'a jamais envoye cette colonne. 'sans_tiers' est le defaut sur
-- parce qu'il ne pretend rien.
ALTER TABLE public.budget_reel
  ALTER COLUMN tiers_nature SET DEFAULT 'sans_tiers',
  ALTER COLUMN tiers_nature SET NOT NULL;

ALTER TABLE public.budget_reel
  DROP CONSTRAINT IF EXISTS budget_reel_tiers_nature_check;
ALTER TABLE public.budget_reel
  ADD CONSTRAINT budget_reel_tiers_nature_check
  CHECK (tiers_nature IN ('societe', 'personne', 'intermittent', 'sans_tiers'));

-- Au plus un tiers par ligne. Aucun est permis : c'est le cas 4 de
-- resolveTiers, et il ne doit jamais disparaitre d'un ecran.
ALTER TABLE public.budget_reel
  DROP CONSTRAINT IF EXISTS budget_reel_un_seul_tiers;
ALTER TABLE public.budget_reel
  ADD CONSTRAINT budget_reel_un_seul_tiers
  CHECK (num_nonnulls(fournisseur_id, contact_id) <= 1);

-- ── 4 bis. Le preremplissage vaut aussi pour les lignes a venir ───────────
-- Sans ce trigger, le DEFAULT 'sans_tiers' s'appliquerait a toute ligne
-- creee sans nature explicite, quel que soit son regime : une location de
-- materiel se rangerait sous « Sans tiers » dans la vue par tiers, ce qui est
-- l'anti-objectif nomme par la spec. La nature reste modifiable : le trigger
-- ne touche que les lignes qui n'en portent pas, ou qui portent le defaut
-- alors que le regime dit autre chose.
-- SECURITY DEFINER, et pas par confort : le trigger s'execute sinon avec les
-- droits de l'appelant, donc d'un compte authenticated, a qui nous venons de
-- retirer EXECUTE sur nature_du_regime. Toute creation de ligne depuis l'app
-- echouait alors en 403, « permission denied for function nature_du_regime ».
-- search_path fige, parce qu'une fonction DEFINER qui resout ses noms dans le
-- schema de l'appelant execute ce que l'appelant y a mis.
CREATE OR REPLACE FUNCTION public.budget_reel_nature_defaut()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.tiers_nature IS NULL
     OR (TG_OP = 'INSERT' AND NEW.tiers_nature = 'sans_tiers' AND NEW.regime IS NOT NULL) THEN
    NEW.tiers_nature := public.nature_du_regime(NEW.regime);
  END IF;
  RETURN NEW;
END $$;

REVOKE EXECUTE ON FUNCTION public.budget_reel_nature_defaut() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.budget_reel_nature_defaut() FROM anon, authenticated;

DROP TRIGGER IF EXISTS budget_reel_nature_defaut_trg ON public.budget_reel;
CREATE TRIGGER budget_reel_nature_defaut_trg
  BEFORE INSERT ON public.budget_reel
  FOR EACH ROW EXECUTE FUNCTION public.budget_reel_nature_defaut();

-- ── 5. Le cycle de la facture fournisseur ─────────────────────────────────
-- qonto_ok dit aujourd'hui, grossierement, ce que le statut dira finement.
-- On le reporte, puis on le laisse en place, deprecie et non lu : on ne
-- supprime pas une colonne de production dans ce chantier.
UPDATE public.budget_reel
   SET facture_fournisseur_statut = CASE WHEN qonto_ok IS TRUE THEN 'recue' ELSE 'attendue' END
 WHERE facture_fournisseur_statut IS NULL;

ALTER TABLE public.budget_reel
  ALTER COLUMN facture_fournisseur_statut SET DEFAULT 'attendue',
  ALTER COLUMN facture_fournisseur_statut SET NOT NULL;

ALTER TABLE public.budget_reel
  DROP CONSTRAINT IF EXISTS budget_reel_facture_fournisseur_statut_check;
ALTER TABLE public.budget_reel
  ADD CONSTRAINT budget_reel_facture_fournisseur_statut_check
  CHECK (facture_fournisseur_statut IN ('attendue', 'recue', 'payee'));

-- ── 6. Rapprochement par nom EXACT, jamais approximatif ───────────────────
-- budget_reel.fournisseur est un texte libre, et c'est ce que lisent les
-- additifs aujourd'hui. On ne le supprime pas. Cette passe remplit
-- fournisseur_id quand elle trouve une correspondance exacte dans
-- l'organisation du projet, et laisse la ligne sans tiers quand elle ne
-- trouve pas : une correspondance devinee deplace de l'argent sans le dire.
--
-- La condition de nom se compare apres lower(trim(...)) des DEUX cotes : ce
-- n'est pas de l'approximatif, seulement la casse et les espaces de bord.
UPDATE public.budget_reel br
   SET fournisseur_id = f.id
  FROM public.fournisseurs f, public.projects p
 WHERE br.project_id = p.id
   AND f.org_id = p.org_id
   AND br.fournisseur IS NOT NULL
   AND lower(trim(f.nom)) = lower(trim(br.fournisseur))
   AND br.fournisseur_id IS NULL
   AND br.contact_id IS NULL;

CREATE INDEX IF NOT EXISTS budget_reel_fournisseur_id_idx ON public.budget_reel (fournisseur_id);
CREATE INDEX IF NOT EXISTS budget_reel_contact_id_idx     ON public.budget_reel (contact_id);

-- ── 7. Les policies se ferment a anon ─────────────────────────────────────
-- Elles etaient ouvertes a PUBLIC, donc a anon, et ne tenaient que par leur
-- predicat : la forme retiree de factures (20261212110000) puis de clients
-- (20261212160000). Les predicats ne changent pas, seul le role change.
DO $$
DECLARE
  v_read  text;
  v_write text;
  v_check text;
BEGIN
  SELECT qual INTO v_read  FROM pg_policies
   WHERE tablename = 'budget_reel' AND policyname = 'budget_reel_scoped_read';
  SELECT qual, with_check INTO v_write, v_check FROM pg_policies
   WHERE tablename = 'budget_reel' AND policyname = 'budget_reel_scoped_write';

  IF v_read IS NULL OR v_write IS NULL THEN
    RAISE EXCEPTION 'Les policies de budget_reel n''ont pas les noms attendus.';
  END IF;

  EXECUTE 'DROP POLICY budget_reel_scoped_read ON public.budget_reel';
  EXECUTE format(
    'CREATE POLICY budget_reel_scoped_read ON public.budget_reel FOR SELECT TO authenticated USING (%s)',
    v_read);

  EXECUTE 'DROP POLICY budget_reel_scoped_write ON public.budget_reel';
  EXECUTE format(
    'CREATE POLICY budget_reel_scoped_write ON public.budget_reel FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
    v_write, coalesce(v_check, v_write));
END $$;
