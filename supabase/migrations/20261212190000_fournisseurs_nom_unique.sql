-- Un nom de fournisseur est unique dans son organisation.
--
-- Deux « CINECOM » dans la meme organisation, c'est de l'argent eparpille sous
-- deux lignes de la vue par tiers, sans que rien ne le signale. Le
-- rapprochement par nom de la migration precedente en depend aussi : il ne
-- peut rattacher une ligne qu'a UN fournisseur.
--
-- CETTE MIGRATION NE FUSIONNE RIEN. Fusionner deux fournisseurs deplace des
-- references d'argent (budget_reel.fournisseur_id, devis_lines.fournisseur_id,
-- le materiel) et choisit lequel des deux noms survit : c'est une decision de
-- Hugo, pas une consequence d'une contrainte technique. Elle REFUSE de
-- s'appliquer et nomme les doublons, pour qu'il sache exactement quoi fusionner.

-- ── 1. Diagnostic avant tout ──────────────────────────────────────────────
-- Un CREATE UNIQUE INDEX sur une table a doublons echoue avec un message qui
-- ne nomme qu'une seule paire. Celui-ci les nomme toutes.
DO $$
DECLARE
  v_liste text;
  n       integer;
BEGIN
  SELECT count(*), string_agg(format('%s (%s fois : %s)', nom_normalise, doublons, variantes), E'\n  ')
    INTO n, v_liste
    FROM (
      SELECT lower(trim(nom)) AS nom_normalise,
             count(*)         AS doublons,
             array_agg(nom)   AS variantes
        FROM public.fournisseurs
       GROUP BY org_id, lower(trim(nom))
      HAVING count(*) > 1
    ) t;

  IF n > 0 THEN
    RAISE EXCEPTION E'% nom(s) de fournisseur en double. Rien n''a ete modifie.\n  %\n\nFusionne-les avant de rejouer cette migration : la fusion choisit quel nom survit et deplace des references d''argent, donc elle ne se devine pas.', n, v_liste;
  END IF;
END $$;

-- ── 2. La contrainte ──────────────────────────────────────────────────────
-- Sur lower(trim(nom)) : « CINECOM », « Cinecom » et « CINECOM » avec un
-- espace de fin sont le meme loueur. C'est la meme normalisation que le
-- rapprochement de 20261212180000, qui doit rester d'accord avec elle.
--
-- Par organisation, et pas au-dela : deux societes de production peuvent
-- travailler avec le meme loueur sans se voir.
CREATE UNIQUE INDEX IF NOT EXISTS fournisseurs_org_nom_unique
  ON public.fournisseurs (org_id, lower(trim(nom)));
