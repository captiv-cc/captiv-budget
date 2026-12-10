-- ============================================================================
-- URGENT — crew_members était ouverte à Internet.
--
-- Trouvé le 10/12/2026 en jouant les tests de sécurité sur une copie locale de
-- la production. La table crew_members porte les intervenants d'un projet :
-- person_name, email, phone. Or elle n'avait AUCUNE policy, la RLS n'y était
-- pas activée, et le rôle anon détenait GRANT ALL.
--
-- Conséquence : n'importe qui disposant de la clé anon, qui est publique
-- puisqu'elle est livrée dans le bundle du Desk, pouvait lire, modifier,
-- supprimer ou vider la table entière, toutes organisations confondues.
--
-- C'est la seule table du schéma dans ce cas : les 130 autres ont leur RLS.
--
-- Les policies suivent le motif maison (can_see_project / can_edit_outil). La
-- lecture est volontairement large (tout membre qui voit le projet), pour ne
-- retirer l'accès à personne qui l'avait légitimement ; l'écriture suit le
-- droit d'édition du planning, seul module qui écrit dans cette table.
-- ============================================================================

BEGIN;

ALTER TABLE public.crew_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "crew_members_scoped_read"  ON public.crew_members;
CREATE POLICY "crew_members_scoped_read" ON public.crew_members
  FOR SELECT USING (public.can_see_project(project_id));

DROP POLICY IF EXISTS "crew_members_scoped_write" ON public.crew_members;
CREATE POLICY "crew_members_scoped_write" ON public.crew_members
  USING      (public.can_edit_outil(project_id, 'planning'))
  WITH CHECK (public.can_edit_outil(project_id, 'planning'));

-- Ceinture et bretelles : anon n'a aucune raison de toucher cette table.
REVOKE ALL ON TABLE public.crew_members FROM anon;

-- ── Garde-fou ───────────────────────────────────────────────────────────────
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity;
  IF n > 0 THEN
    RAISE EXCEPTION 'il reste % table(s) sans RLS', n;
  END IF;
END $$;

COMMIT;
