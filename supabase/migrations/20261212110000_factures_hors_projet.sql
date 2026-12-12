-- Une facture peut exister sans projet.
--
-- Hugo facture parfois un cadreur sur une journee, sans projet ni devis.
-- Mais la RLS de factures passait ENTIEREMENT par can_read_outil(project_id)
-- et can_edit_outil(project_id) : avec un project_id nul, ces fonctions
-- rendent faux, donc la facture disparaitrait pour tout le monde, sans
-- erreur. Rendre project_id nullable sans toucher aux policies aurait
-- produit des lignes invisibles et inecrivables.
--
-- D'ou : une organisation obligatoire, un client facultatif, et des policies
-- en deux branches. La branche sans projet est reservee aux admins de
-- l'organisation. Decision de Hugo du 11/12/2026 : une facture hors projet
-- n'est rattachee a aucune equipe, donc aucune equipe n'a de raison de la
-- voir, ni chargé de production ni coordinateur.
--
-- clients, et non contacts : c'est deja la cible de projects.client_id, et
-- cette table porte raison_sociale, siret, tva_number, address et email,
-- exactement ce que Qonto reclame pour emettre.
--
-- Aucune fonction creee ici, donc aucun REVOKE a PUBLIC a ecrire et aucun
-- compte a mettre a jour dans supabase/tests/securite.sql.

-- 1. Les deux colonnes, d'abord sans contrainte pour pouvoir reprendre
--    l'existant.
ALTER TABLE public.factures
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organisations(id);

ALTER TABLE public.factures
  ADD COLUMN IF NOT EXISTS client_id uuid
    REFERENCES public.clients(id) ON DELETE SET NULL;

-- 2. Reprise AVANT la contrainte : chaque facture herite de l'organisation
--    de son projet. Toutes en ont un a ce stade, project_id etant encore
--    NOT NULL.
UPDATE public.factures f
   SET org_id = p.org_id
  FROM public.projects p
 WHERE p.id = f.project_id
   AND f.org_id IS NULL;

-- 3. Un garde, pour que l'echec se lise au lieu de se deviner : si une
--    facture restait sans organisation, le SET NOT NULL echouerait avec un
--    message qui ne dirait pas laquelle ni pourquoi.
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.factures WHERE org_id IS NULL;
  IF n > 0 THEN
    RAISE EXCEPTION
      'Reprise incomplete : % facture(s) sans org_id. Leur projet est introuvable ou sans org_id ; corriger avant de reappliquer.', n;
  END IF;
END $$;

-- 4. L'organisation devient obligatoire : c'est elle qui porte la RLS quand
--    il n'y a pas de projet.
--
--    Avec un defaut, sans quoi la colonne casserait toute creation de
--    facture : FacturesTab envoie un payload qui n'a jamais porte d'org_id,
--    et il n'est pas le seul chemin d'insertion. Le defaut est la bonne
--    valeur par construction, puisque la RLS n'autorise un compte a creer
--    une facture que dans sa propre organisation. Un insert joue en
--    superutilisateur, lui, rend NULL et doit nommer l'organisation : c'est
--    ce que font les fichiers de supabase/tests/.
ALTER TABLE public.factures ALTER COLUMN org_id SET DEFAULT public.get_user_org_id();
ALTER TABLE public.factures ALTER COLUMN org_id SET NOT NULL;

-- 5. Et le projet devient facultatif.
ALTER TABLE public.factures ALTER COLUMN project_id DROP NOT NULL;

-- 6. Les deux chemins de lecture de la page Compta.
CREATE INDEX IF NOT EXISTS factures_org_id_idx    ON public.factures (org_id);
CREATE INDEX IF NOT EXISTS factures_client_id_idx ON public.factures (client_id);

-- 7. Les policies de factures, en deux branches. Elles passent au passage de
--    PUBLIC a authenticated : elles etaient ouvertes a anon, et seul leur
--    predicat les fermait (get_user_org_id() rend nul pour anon). Une seule
--    serrure la ou CLAUDE.md en demande deux.
DROP POLICY IF EXISTS factures_scoped_read ON public.factures;
CREATE POLICY factures_scoped_read ON public.factures
  FOR SELECT TO authenticated
  USING (
    CASE WHEN project_id IS NOT NULL
      THEN public.can_read_outil(project_id, 'budget')
      ELSE org_id = public.get_user_org_id() AND public.is_admin()
    END
  );

DROP POLICY IF EXISTS factures_scoped_write ON public.factures;
CREATE POLICY factures_scoped_write ON public.factures
  FOR ALL TO authenticated
  USING (
    CASE WHEN project_id IS NOT NULL
      THEN public.can_edit_outil(project_id, 'budget')
      ELSE org_id = public.get_user_org_id() AND public.is_admin()
    END
  )
  WITH CHECK (
    CASE WHEN project_id IS NOT NULL
      THEN public.can_edit_outil(project_id, 'budget')
      ELSE org_id = public.get_user_org_id() AND public.is_admin()
    END
  );

-- 8. Et celle des lignes, qui delegue a factures et doit donc suivre les
--    deux branches. Laissee sur can_edit_outil(f.project_id), elle rendrait
--    faux sur un project_id nul : PERSONNE ne pourrait ecrire les lignes
--    d'une facture hors projet, et le refus serait silencieux.
DROP POLICY IF EXISTS facture_lignes_write ON public.facture_lignes;
CREATE POLICY facture_lignes_write ON public.facture_lignes
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.factures f
       WHERE f.id = facture_id
         AND CASE WHEN f.project_id IS NOT NULL
               THEN public.can_edit_outil(f.project_id, 'budget')
               ELSE f.org_id = public.get_user_org_id() AND public.is_admin()
             END
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.factures f
       WHERE f.id = facture_id
         AND CASE WHEN f.project_id IS NOT NULL
               THEN public.can_edit_outil(f.project_id, 'budget')
               ELSE f.org_id = public.get_user_org_id() AND public.is_admin()
             END
    )
  );
