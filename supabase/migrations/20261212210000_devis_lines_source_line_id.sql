-- ════════════════════════════════════════════════════════════════════════════
-- devis_lines.source_line_id — d'où vient une ligne dupliquée
-- ════════════════════════════════════════════════════════════════════════════
--
-- Déplacer le budget d'un lot vers un devis plus récent cassait le lien des
-- coûts. La V2 est une copie de la V1, mais ses lignes sont des lignes neuves,
-- avec d'autres identifiants ; `budget_reel.devis_line_id` continuait de
-- pointer sur celles de la V1. Comme l'écran indexe les coûts sur cette
-- colonne, ils disparaissaient des deux vues tout en restant en base. Mesuré
-- le 12/12/2026 sur le jeu de test : 24 coûts saisis, 0 rattaché après le
-- déplacement, 26 580,08 € devenus invisibles. Le message de confirmation
-- promettait pourtant que « les coûts déjà saisis restent ».
--
-- La correspondance entre l'ancienne ligne et la nouvelle existait une
-- seconde, dans `lineIdMap` au moment de la copie, puis elle était jetée.
-- Cette colonne la garde.
--
-- ON DELETE SET NULL : supprimer une ligne de la V1 ne doit pas emporter la
-- ligne de la V2 qui en descend. La filiation se perd, le travail non.
--
-- Les devis déjà dupliqués en production n'ont pas cette trace, et rien ne
-- peut la leur rendre : un déplacement sur eux ne fera pas suivre les coûts.
-- C'est connu et assumé (choix de Hugo, 12/12/2026).
--
-- Aucune fonction créée, donc aucun REVOKE à poser. La colonne hérite des
-- policies de `devis_lines`.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.devis_lines
  ADD COLUMN IF NOT EXISTS source_line_id uuid
    REFERENCES public.devis_lines(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.devis_lines.source_line_id IS
  'La ligne dont celle-ci est la copie, posée à la duplication d''un devis en nouvelle version. Sert à faire suivre budget_reel.devis_line_id quand le budget du lot se déplace vers cette version. NULL sur toute ligne créée à la main, et sur les devis dupliqués avant le 12/12/2026.';

CREATE INDEX IF NOT EXISTS devis_lines_source_line_id_idx
  ON public.devis_lines (source_line_id)
  WHERE source_line_id IS NOT NULL;
