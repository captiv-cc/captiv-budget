-- org_id d'une facture ne peut plus pointer vers une autre organisation.
--
-- 20261212110000 a pose les policies de factures en deux branches. La branche
-- « projet renseigne » ne controlait que can_edit_outil(project_id, 'budget')
-- et ne disait rien d'org_id : la colonne qui porte la multi-tenance quand il
-- n'y a pas de projet etait librement reinscriptible par quiconque pouvait
-- editer le budget d'un projet.
--
-- Ce n'etait pas une fuite. La ligne gardait son project_id, donc sa lecture
-- repassait par la branche projet et personne de l'autre organisation ne la
-- voyait ; et repasser ensuite project_id a NULL etait refuse, la branche
-- nulle exigeant org_id = get_user_org_id(). Mais la colonne NOT NULL censee
-- dire a qui appartient la facture pouvait mentir, et c'est elle que la
-- branche hors projet interroge : un total par organisation, un export, une
-- policy future adossee a org_id compteraient une facture etrangere.
--
-- Trouve par la relecture de branche du 11/12/2026, reproduit en base avant
-- correction (cas 6 de supabase/tests/factures_hors_projet.sql).
--
-- La clause ajoutee est sure par construction : can_edit_outil exige deja
-- p.org_id = get_user_org_id(), donc elle ne fait qu'ecrire l'invariant
-- « org_id = l'organisation du projet », jamais une restriction nouvelle.
--
-- La lecture n'est pas touchee : y ajouter la clause ferait disparaitre les
-- factures dont l'org_id a deja ete fausse, au lieu de les montrer.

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
    org_id = public.get_user_org_id()
    AND CASE WHEN project_id IS NOT NULL
          THEN public.can_edit_outil(project_id, 'budget')
          ELSE public.is_admin()
        END
  );
