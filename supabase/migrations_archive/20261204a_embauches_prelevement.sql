-- ════════════════════════════════════════════════════════════════════════════
-- 20261204a — Le circuit se termine quand les organismes ont prélevé
-- ════════════════════════════════════════════════════════════════════════════
--
-- Retour Hugo (04/12) : « manque une étape payé ? ». Mettre les cotisations
-- de côté n'est pas les avoir payées : l'argent dort sur le compte en
-- attendant qu'Audiens, l'URSSAF et les Congés Spectacles le prélèvent. Tant
-- que ce prélèvement n'a pas eu lieu, la somme n'est pas disponible, et le
-- dossier n'est pas soldé.
--
-- C'est donc la dernière étape, celle qui sort le dossier de l'onglet Argent.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE embauche_dossiers
  ADD COLUMN IF NOT EXISTS cotisations_prelevees_le date;

COMMENT ON COLUMN embauche_dossiers.cotisations_prelevees_le IS
  'Date à laquelle les organismes ont prélevé les cotisations mises de côté. Solde le dossier.';

-- L'index suivait l'ancienne dernière étape : il suit la nouvelle.
DROP INDEX IF EXISTS idx_embauche_dossiers_argent;
CREATE INDEX IF NOT EXISTS idx_embauche_dossiers_argent
  ON embauche_dossiers(org_id)
  WHERE cotisations_prelevees_le IS NULL;
