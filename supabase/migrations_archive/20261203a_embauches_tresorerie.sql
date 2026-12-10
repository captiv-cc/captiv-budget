-- ════════════════════════════════════════════════════════════════════════════
-- 20261203a — Circuit de l'argent, par dossier
-- ════════════════════════════════════════════════════════════════════════════
--
-- Retour Hugo (03/12) : le suivi d'argent se fait PAR DOSSIER, pas par
-- contrat. Son circuit réel, dans cet ordre :
--
--   1. la facture part chez le client ;
--   2. le client paie ;
--   3. les salaires nets sont versés aux intermittents ;
--   4. les cotisations sociales sont mises de côté, les organismes les
--      prélèvent eux-mêmes ensuite (Movinmotion ne prélève rien).
--
-- Quatre dates nullables plutôt qu'un statut : une date renseignée dit que
-- l'étape est faite ET quand, un statut ne dit que la première moitié. Aucune
-- contrainte d'ordre : provisionner avant d'avoir encaissé est un choix de
-- trésorerie, pas une erreur à interdire.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE embauche_dossiers
  ADD COLUMN IF NOT EXISTS facture_envoyee_le           date,
  ADD COLUMN IF NOT EXISTS facture_payee_le             date,
  ADD COLUMN IF NOT EXISTS salaires_verses_le           date,
  ADD COLUMN IF NOT EXISTS cotisations_provisionnees_le date;

COMMENT ON COLUMN embauche_dossiers.facture_envoyee_le IS
  'Date d''envoi de la facture au client. NULL = pas encore envoyée.';
COMMENT ON COLUMN embauche_dossiers.facture_payee_le IS
  'Date d''encaissement. C''est elle qui déclenche le versement des salaires.';
COMMENT ON COLUMN embauche_dossiers.salaires_verses_le IS
  'Date de versement des nets aux intermittents.';
COMMENT ON COLUMN embauche_dossiers.cotisations_provisionnees_le IS
  'Date de mise de côté des cotisations sociales, avant prélèvement par les organismes.';

-- Les dossiers qui attendent encore une étape : la vue Trésorerie les lit.
CREATE INDEX IF NOT EXISTS idx_embauche_dossiers_argent
  ON embauche_dossiers(org_id)
  WHERE cotisations_provisionnees_le IS NULL;

-- ── Part salariale : ce qui sépare le brut du net ───────────────────────────
-- Pour savoir quoi verser et quoi provisionner, il faut couper le coût
-- employeur en deux. Le net exact vient du bulletin ; tant qu'il n'est pas
-- saisi, on l'estime avec ce taux, et l'interface le marque comme estimé.
ALTER TABLE embauche_params
  ADD COLUMN IF NOT EXISTS taux_cotisations_salariales NUMERIC(6,4)
    NOT NULL DEFAULT 0.23 CHECK (taux_cotisations_salariales >= 0
                                 AND taux_cotisations_salariales < 1);

COMMENT ON COLUMN embauche_params.taux_cotisations_salariales IS
  'Part salariale estimée du brut (≈ 23 % pour un intermittent). Sert au net estimé tant que le bulletin n''est pas saisi.';

-- Le net relevé sur le bulletin, à côté du coût employeur relevé.
ALTER TABLE embauche_couts
  ADD COLUMN IF NOT EXISTS net_reel_mm NUMERIC(12,2)
    CHECK (net_reel_mm IS NULL OR net_reel_mm >= 0);

COMMENT ON COLUMN embauche_couts.net_reel_mm IS
  'Net à payer relevé sur le bulletin, hors frais professionnels non soumis. NULL = estimé depuis taux_cotisations_salariales.';

-- ── Type d'œuvre : plus saisi par contrat ───────────────────────────────────
-- Il ne servait qu'à choisir le minimum opposable, que les pastilles de la
-- grille montrent désormais toutes. La colonne reste pour ne rien perdre de
-- ce qui a été saisi, mais l'interface ne l'écrit plus.
COMMENT ON COLUMN embauches.type_oeuvre IS
  'Abandonné le 03/12 : les minima de la grille sont tous proposés, le type d''œuvre ne conditionne plus rien. Conservé pour l''historique.';
