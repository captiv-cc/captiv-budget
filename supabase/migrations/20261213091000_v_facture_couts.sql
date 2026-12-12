-- ════════════════════════════════════════════════════════════════════════════
-- v_facture_couts — ce que chaque facture client a coûté
-- ════════════════════════════════════════════════════════════════════════════
--
-- La page Factures a besoin de trois nombres par facture. Les lire en
-- additionnant les lignes côté navigateur voudrait charger tout le budget
-- réel du projet dans un écran qui ne l'affiche pas, et PostgREST tronque à
-- 1 000 lignes sans le dire.
--
-- Et l'agrégat ne peut pas se demander à PostgREST : les fonctions d'agrégat
-- sont désactivées sur cette instance. Vérifié le 12/12/2026, un
-- `montant_ht.sum()` répond
--   HTTP 400 {"code":"PGRST123","message":"Use of aggregate functions is not allowed"}
-- D'où cette vue, et non une requête.
--
-- ELLE RÉSOUT AUSSI LE RATTACHEMENT IMPLICITE. Un lot qui n'a qu'une facture
-- rattachable se passe de rattachement écrit : il n'y a pas d'autre réponse
-- possible. Le budget réel le calcule déjà dans le navigateur ; si la vue ne
-- le faisait pas, la page Factures resterait muette sur la configuration la
-- plus courante, un lot et une facture globale, où elle devrait être la plus
-- simple.
--
-- La règle vit donc à deux endroits, ici et dans `rattachementFacture.js`,
-- parce que les deux écrans ne lisent pas la même chose. `supabase/tests/
-- facture_couts_implicite.sql` existe pour qu'elles ne divergent pas en
-- silence : il rejoue les mêmes cas que les tests JS.
--
-- security_invoker = on : la RLS de l'appelant s'applique aux tables
-- dessous, donc chacun ne voit que les projets qu'il peut déjà lire. Sans
-- elle, la vue tournerait avec les droits de son propriétaire et montrerait
-- les coûts de toutes les organisations.
--
-- L'INTERNE EST COMPTÉ À PART, jamais avec les coûts. Le test est exactement
-- celui de `estCoutExterne` côté JS, soit `regime <> 'Interne'` : le régime
-- nommé « Externe » est bien un coût qui sort de la société, et le confondre
-- avec l'interne fausserait chaque facture.
--
-- LE RÉGIME SE LIT SUR LA LIGNE DE DEVIS, pas sur la saisie du réel. C'est ce
-- que fait le JS, qui le dit en toutes lettres : « Le regime vit sur la ligne
-- de devis, pas sur la saisie du reel » (`computeKpis`), et `resteRegler`
-- teste `estCoutExterne(line.regime)`.
--
-- `budget_reel.regime` existe, mais c'est une copie, nullable, qu'aucun
-- trigger ne tient à jour : vérifié le 12/12/2026, `budget_reel` ne porte que
-- `budget_reel_updated_at` et `budget_reel_nature_defaut_trg`. Elle n'est
-- renseignée que depuis le 11/12/2026, donc toute ligne antérieure vaut NULL,
-- et `NULL IS DISTINCT FROM 'Interne'` vaut VRAI : filtrer dessus compterait
-- en coût externe tout le budget réel déjà en production, interne compris.
-- Et même remplie, elle dériverait dès qu'on change le régime d'une ligne de
-- devis, puisque le JS, lui, suivrait.
--
-- D'où la jointure, et `coalesce` : un additif n'a pas de ligne de devis, et
-- porte son régime lui-même, exactement comme le JS le lit sur `a.regime`.
--
-- Les droits : PostgreSQL accorde EXECUTE à PUBLIC sur les fonctions, et la
-- base porte un ALTER DEFAULT PRIVILEGES qui donne des droits NOMINATIFS sur
-- ce qui est créé. Le même piège vaut pour les vues : `v_compta_factures`
-- porte `anon=arwdDxtm`, c'est-à-dire qu'anon peut y écrire. Un REVOKE à
-- PUBLIC ne retire pas un droit nominatif, donc on retire les deux.
-- ════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE VIEW public.v_facture_couts
WITH (security_invoker = on) AS

-- Les cibles possibles, par lot. C'est `facturesRattachables(factures, lotId)`
-- du JS, mot pour mot : les factures du projet dont le lot est celui-ci, les
-- annulées exclues. Un lot NULL est un lot comme un autre, celui des factures
-- posées avant qu'un devis soit signé.
WITH cibles AS (
  SELECT f.project_id,
         f.lot_id,
         count(*)                            AS nb,
         (array_agg(f.id ORDER BY f.id))[1]  AS seule
    FROM public.factures f
   WHERE f.statut <> 'annulee'
     AND f.project_id IS NOT NULL
   GROUP BY f.project_id, f.lot_id
),

-- Chaque coût, et la facture à laquelle il revient. C'est
-- `rattachementDeLaLigne(saisie, cibles)` : le `facture_id` écrit l'emporte
-- toujours ; sinon, et SEULEMENT si le lot n'a qu'une cible, celle-là.
--
-- `nb = 1`, et non `nb >= 1` : dès qu'il y a deux factures, il n'y a plus de
-- réponse évidente, et deviner déplacerait de l'argent sans que personne ne
-- l'ait demandé.
couts AS (
  SELECT
    coalesce(br.facture_id, CASE WHEN c.nb = 1 THEN c.seule END) AS facture_id,
    br.project_id,
    br.montant_ht,
    coalesce(dl.regime, br.regime) AS regime
  FROM public.budget_reel br
  LEFT JOIN public.devis_lines dl ON dl.id = br.devis_line_id
  LEFT JOIN cibles c
    ON c.project_id = br.project_id
   -- IS NOT DISTINCT FROM, et non `=` : un coût sans lot doit rejoindre les
   -- factures sans lot, et `NULL = NULL` ne vaut pas vrai.
   AND c.lot_id IS NOT DISTINCT FROM br.lot_id
  WHERE br.montant_ht IS NOT NULL
)

SELECT
  facture_id,
  project_id,
  coalesce(sum(montant_ht) FILTER (WHERE regime IS DISTINCT FROM 'Interne'), 0)::numeric
    AS couts_externes,
  coalesce(sum(montant_ht) FILTER (WHERE regime = 'Interne'), 0)::numeric
    AS couts_internes,
  count(*)::integer AS nb_lignes
FROM couts
WHERE facture_id IS NOT NULL
GROUP BY facture_id, project_id;

COMMENT ON VIEW public.v_facture_couts IS
  'Par facture client : les coûts rattachés (hors interne), l''interne à part, et le nombre de lignes. Le régime vient de la ligne de devis, comme côté JS. security_invoker : chacun ne voit que ses projets.';

-- Le REVOKE à authenticated n'est pas redondant avec le GRANT qui suit :
-- sans lui, la vue porte `authenticated=arwdDxtm`, soit l'écriture aussi,
-- héritée des privilèges par défaut du propriétaire. Mesuré sur cette vue
-- même, le 12/12/2026. Les écritures échoueraient (un GROUP BY n'est pas
-- modifiable), mais l'ACL doit dire ce que la migration prétend.
REVOKE ALL ON public.v_facture_couts FROM PUBLIC;
REVOKE ALL ON public.v_facture_couts FROM anon;
REVOKE ALL ON public.v_facture_couts FROM authenticated;
GRANT SELECT ON public.v_facture_couts TO authenticated;
