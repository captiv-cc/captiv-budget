-- Outils par projet : chaque projet n'affiche que les outils qu'il utilise.
-- Le module pur packages/web/src/lib/outils.js décide de l'affichage à partir
-- de cette colonne et de la table des préréglages ci-dessous.

-- 1. La liste des outils actifs d'un projet.
--    NULL veut dire « tout afficher ». C'est ce qui dispense de reprendre les
--    projets existants : aucun UPDATE, aucun DEFAULT, ils gardent leur
--    affichage actuel jusqu'à ce que quelqu'un règle la liste.
ALTER TABLE public.projects ADD COLUMN outils_actifs text[];

COMMENT ON COLUMN public.projects.outils_actifs IS
  'Clés des outils affichés sur le projet. NULL = tout afficher (projets existants non repris).';

-- 2. OMISSION VOULUE : outils_actifs n'est PAS ajoutée à
--    projects_guard_admin_cols. Hugo a décidé le 11/12/2026 que tous ceux qui
--    peuvent éditer la fiche projet (y compris coordinateur et prestataire via
--    le droit projet_info) peuvent la régler. Ce n'est pas un oubli : ne pas
--    l'ajouter au trigger pour « réparer ».

-- 3. Les préréglages par type de projet, un jeu d'outils par organisation.
CREATE TABLE public.org_outils_prereglages (
  id          uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  type_projet text NOT NULL,
  outils      text[] NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, type_projet)
);

COMMENT ON TABLE public.org_outils_prereglages IS
  'Outils proposés par défaut pour un type de projet, par organisation. Lecture : membres de l''organisation. Écriture : admins.';

-- 4. RLS : même forme que les autres tables par organisation
--    (get_user_org_id, is_admin). Aucune policy ouverte à anon, et anon perd
--    aussi les droits de table que Supabase accorde par défaut.
ALTER TABLE public.org_outils_prereglages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.org_outils_prereglages FROM anon;

CREATE POLICY "org_outils_prereglages_read" ON public.org_outils_prereglages
  FOR SELECT TO authenticated
  USING (org_id = public.get_user_org_id());

CREATE POLICY "org_outils_prereglages_write" ON public.org_outils_prereglages
  FOR ALL TO authenticated
  USING (org_id = public.get_user_org_id() AND public.is_admin())
  WITH CHECK (org_id = public.get_user_org_id() AND public.is_admin());

-- updated_at suit les modifications, comme sur projects (set_updated_at existe
-- déjà dans le baseline : aucune fonction créée, donc aucun REVOKE à poser).
CREATE TRIGGER org_outils_prereglages_updated_at
  BEFORE UPDATE ON public.org_outils_prereglages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Aucune fonction créée ici : pas de REVOKE EXECUTE à poser, et le compte des
-- fonctions ouvertes à anon dans supabase/tests/securite.sql ne bouge pas.
