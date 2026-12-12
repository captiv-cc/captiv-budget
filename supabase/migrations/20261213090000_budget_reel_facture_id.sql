-- ════════════════════════════════════════════════════════════════════════════
-- budget_reel.facture_id — à quelle facture client ce coût se rapporte
-- ════════════════════════════════════════════════════════════════════════════
--
-- Le Desk sait ce qu'un projet a coûté. Il ne sait pas ce que CHAQUE facture
-- a coûté : un acompte facturé en mars et un solde en juin se comparent au
-- même tas de dépenses, donc personne ne peut dire si l'acompte couvrait les
-- siennes. Cette colonne est ce lien.
--
-- ON DELETE SET NULL, et non CASCADE : supprimer une facture du Desk ne doit
-- pas effacer la dépense, seulement son rattachement. Le coût appartient
-- toujours à son lot, donc la marge du lot et du projet restent justes même
-- quand plus rien n'est rattaché ; seule la répartition entre les factures
-- d'un même lot devient incalculable.
--
-- Index partiel : la très grande majorité des lignes n'a pas de facture, et
-- toutes les lectures filtrent sur « rattachée à celle-ci ».
--
-- Aucune fonction créée, donc aucun REVOKE à poser ici. `budget_reel` et
-- `factures` passent tous deux par can_read_outil(project_id, 'budget') :
-- qui lit l'un lit l'autre, et la RLS existante suffit.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.budget_reel
  ADD COLUMN IF NOT EXISTS facture_id uuid
    REFERENCES public.factures(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.budget_reel.facture_id IS
  'La facture client à laquelle ce coût se rapporte. NULL tant que personne ne l''a rattaché, ce qui est un état sain sur un projet en cours. Détaché et non supprimé si la facture disparaît.';

CREATE INDEX IF NOT EXISTS budget_reel_facture_id_idx
  ON public.budget_reel (facture_id)
  WHERE facture_id IS NOT NULL;
