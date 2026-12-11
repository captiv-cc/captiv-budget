-- Chaque lot de devis porte un numero stable : DE{AAAAMM}-{NNN}.
--
-- Le numero appartient au LOT, pas au devis : la version vit deja dans
-- devis.version_number, et l'affichage les assemble (DE202612-001-V02).
--
-- La suite vient d'une table compteur plutot que d'un max+1 : deux appels
-- dans une meme transaction doivent rendre deux numeros differents, ce qu'un
-- max+1 ne garantit pas tant que rien n'est insere. L'UPSERT ... RETURNING
-- verrouille la ligne et incremente en une seule operation atomique.
-- Contrepartie assumee : une transaction annulee brule un numero.

ALTER TABLE public.devis_lots ADD COLUMN IF NOT EXISTS numero text;

CREATE UNIQUE INDEX IF NOT EXISTS devis_lots_numero_key
  ON public.devis_lots (numero) WHERE numero IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.devis_lots_sequence (
  org_id  uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  periode text NOT NULL,
  dernier integer NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, periode)
);

-- RLS active sans aucune policy : personne n'y touche directement. Seule
-- prochain_numero_lot y accede, en SECURITY DEFINER, donc en proprietaire de
-- la table, ce qui franchit la RLS sans FORCE ROW LEVEL SECURITY.
ALTER TABLE public.devis_lots_sequence ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.prochain_numero_lot(p_org_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_periode text := to_char(now(), 'YYYYMM');
  v_suite   integer;
BEGIN
  IF p_org_id IS NULL THEN
    RAISE EXCEPTION 'prochain_numero_lot : organisation absente.';
  END IF;

  INSERT INTO public.devis_lots_sequence (org_id, periode, dernier)
       VALUES (p_org_id, v_periode, 1)
  ON CONFLICT (org_id, periode)
  DO UPDATE SET dernier = public.devis_lots_sequence.dernier + 1
    RETURNING dernier INTO v_suite;

  RETURN 'DE' || v_periode || '-' || lpad(v_suite::text, 3, '0');
END $$;

-- PostgreSQL accorde EXECUTE a PUBLIC sur toute fonction creee, et PUBLIC
-- inclut anon, dont la cle est publique. On retire, puis on accorde.
REVOKE EXECUTE ON FUNCTION public.prochain_numero_lot(uuid) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.prochain_numero_lot(uuid) TO authenticated;

-- Le numero se pose a la creation, par trigger et non par appel applicatif :
-- c'est le seul endroit ou tous les chemins de creation d'un lot se
-- rejoignent, y compris le seed et une insertion faite a la main. Un numero
-- fourni explicitement n'est jamais ecrase.
CREATE OR REPLACE FUNCTION public.devis_lots_pose_numero()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org uuid;
BEGIN
  IF NEW.numero IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.org_id INTO v_org FROM public.projects p WHERE p.id = NEW.project_id;
  IF v_org IS NULL THEN
    -- Un lot sans projet ou sans organisation ne bloque pas la creation,
    -- il reste simplement sans numero.
    RETURN NEW;
  END IF;

  NEW.numero := public.prochain_numero_lot(v_org);
  RETURN NEW;
END $$;

REVOKE EXECUTE ON FUNCTION public.devis_lots_pose_numero() FROM PUBLIC;

DROP TRIGGER IF EXISTS devis_lots_pose_numero ON public.devis_lots;
CREATE TRIGGER devis_lots_pose_numero
  BEFORE INSERT ON public.devis_lots
  FOR EACH ROW EXECUTE FUNCTION public.devis_lots_pose_numero();

-- Numerotation retroactive : par organisation et par mois de creation, dans
-- l'ordre de creation. L'organisation se lit par le projet, devis_lots n'en
-- portant pas.
WITH num AS (
  SELECT l.id,
         to_char(l.created_at, 'YYYYMM') AS periode,
         row_number() OVER (
           PARTITION BY p.org_id, to_char(l.created_at, 'YYYYMM')
           ORDER BY l.created_at, l.id
         ) AS suite
    FROM public.devis_lots l
    JOIN public.projects p ON p.id = l.project_id
   WHERE l.numero IS NULL
)
UPDATE public.devis_lots l
   SET numero = 'DE' || num.periode || '-' || lpad(num.suite::text, 3, '0')
  FROM num
 WHERE num.id = l.id;

-- Amorcer le compteur sur ce qui vient d'etre pose, sans quoi le premier
-- numero genere entrerait en collision avec un numero retroactif.
INSERT INTO public.devis_lots_sequence (org_id, periode, dernier)
SELECT p.org_id,
       substring(l.numero from 3 for 6),
       max(right(l.numero, 3)::int)
  FROM public.devis_lots l
  JOIN public.projects p ON p.id = l.project_id
 WHERE l.numero ~ '^DE[0-9]{6}-[0-9]+$'
 GROUP BY 1, 2
ON CONFLICT (org_id, periode)
DO UPDATE SET dernier = GREATEST(public.devis_lots_sequence.dernier, EXCLUDED.dernier);
