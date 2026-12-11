-- L'acceptation d'un devis fige le budget du lot.
--
-- Pourquoi un trigger et non un garde ecrit dans le Desk : un devis passe a
-- 'accepte' par trois chemins, et deux d'entre eux sont des fonctions Edge qui
-- tournent avec la cle de service, hors de portee de tout code React.
--   packages/web/src/pages/DevisPublic.jsx (etat local)
--   supabase/functions/devis-public/index.ts:152
--   supabase/functions/universign-webhook/index.ts:143
-- La base est le seul endroit ou les trois se rejoignent.
--
-- La premiere acceptation fige. Les suivantes ne deplacent rien : le client
-- accepte depuis la page publique, Hugo n'est pas la, donc le deplacement du
-- budget est une decision prise dans le Desk, pas un effet de bord.
-- Un refus posterieur ne libere pas non plus : liberer deplacerait en silence
-- les couts deja constates contre ce budget.

ALTER TABLE public.devis_lots
  ADD COLUMN IF NOT EXISTS budget_fige_devis_id uuid
    REFERENCES public.devis(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS budget_fige_at timestamptz;

CREATE OR REPLACE FUNCTION public.devis_fige_budget_lot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- NEW.lot_id est NOT NULL en base ; le garde ne coute rien et protege
  -- d'une evolution du schema.
  IF NEW.lot_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- « Seulement si rien n'est fige » tient dans le WHERE : atomique, et deux
  -- acceptations concurrentes sur le meme lot ne peuvent pas se doubler.
  UPDATE public.devis_lots
     SET budget_fige_devis_id = NEW.id,
         budget_fige_at       = now()
   WHERE id = NEW.lot_id
     AND budget_fige_devis_id IS NULL;

  RETURN NULL;
END $$;

REVOKE EXECUTE ON FUNCTION public.devis_fige_budget_lot() FROM PUBLIC;

DROP TRIGGER IF EXISTS devis_fige_budget_lot ON public.devis;
CREATE TRIGGER devis_fige_budget_lot
  AFTER UPDATE OF status ON public.devis
  FOR EACH ROW
  WHEN (NEW.status = 'accepte' AND OLD.status IS DISTINCT FROM 'accepte')
  EXECUTE FUNCTION public.devis_fige_budget_lot();

-- Reprise de l'existant : chaque lot qui a deja un devis accepte est fige sur
-- le dernier accepte, c'est-a-dire la plus haute version_number parmi les
-- 'accepte'. C'est exactement ce que pickRefDevis choisit aujourd'hui, donc
-- aucun budget ne change au moment de la migration.
WITH dernier_accepte AS (
  SELECT DISTINCT ON (lot_id) lot_id, id
    FROM public.devis
   WHERE status = 'accepte'
   ORDER BY lot_id, version_number DESC, id
)
UPDATE public.devis_lots l
   SET budget_fige_devis_id = d.id,
       budget_fige_at       = now()
  FROM dernier_accepte d
 WHERE d.lot_id = l.id
   AND l.budget_fige_devis_id IS NULL;
