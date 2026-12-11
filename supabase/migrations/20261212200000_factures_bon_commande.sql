-- Le bon de commande sur la facture.
--
-- Il y va parce que c'est ce qui s'imprime : un client qui paie sur bon de
-- commande veut le voir sur le document, pas sur la fiche du projet. Le
-- projet garde le sien, que la facture de projet met a jour quand celui qui
-- la saisit en a le droit.
--
-- Aucune fonction creee, donc aucun REVOKE a prevoir.

ALTER TABLE public.factures
  ADD COLUMN IF NOT EXISTS bon_commande text;

COMMENT ON COLUMN public.factures.bon_commande IS
  'Reference du bon de commande du client, telle qu''elle part sur la facture. '
  'Distincte de projects.bon_commande, qui est celle du projet, et de '
  'embauche_dossiers.bon_commande, qui est celle du dossier d''embauche.';

-- Reprise : les factures PLANIFIEES heritent du bon de commande de leur
-- projet. Pas les emises : une facture deja partie peut porter un autre BC,
-- et l'ecraser reecrirait un document que le client a entre les mains.
UPDATE public.factures f
   SET bon_commande = p.bon_commande
  FROM public.projects p
 WHERE f.project_id = p.id
   AND f.statut = 'planifiee'
   AND f.bon_commande IS NULL
   AND p.bon_commande IS NOT NULL;
