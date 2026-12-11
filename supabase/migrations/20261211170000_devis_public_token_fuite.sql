-- ============================================================================
-- Un devis sur deux n'était pas public : ils l'étaient tous.
--
-- La policy « devis_public_token » autorisait la lecture de tout devis dont
-- public_token n'est pas nul, sans jamais vérifier que le demandeur connaît
-- ce jeton. Or la colonne a pour valeur par défaut uuid_generate_v4() : tout
-- devis en possède un dès sa création. La policy visant le rôle « public »,
-- qui inclut anon, et la clé anon étant livrée dans le bundle du Desk,
-- n'importe qui pouvait lire le titre, la marge, l'acompte, les remises et
-- le message client de TOUS les devis, toutes organisations confondues.
--
-- Vérifié le 11/12/2026 sur la base locale par un simple appel HTTP avec la
-- seule clé publique, sans authentification ni jeton.
--
-- La policy ne sert à rien : la page publique d'un devis passe par la
-- fonction Edge « devis-public », qui valide le jeton côté serveur avec la
-- clé de service. La supprimer ne casse donc aucun partage.
--
-- On retire au passage les droits d'écriture d'anon sur les devis et leurs
-- lignes : PostgreSQL les accorde largement par défaut et rien ne les
-- justifie ici, les dépôts publics passant tous par des fonctions Edge.
-- ============================================================================

DROP POLICY IF EXISTS "devis_public_token" ON public.devis;

REVOKE ALL ON TABLE public.devis            FROM anon;
REVOKE ALL ON TABLE public.devis_lines      FROM anon;
REVOKE ALL ON TABLE public.devis_categories FROM anon;

-- Garde-fou : plus aucune policy ne doit se contenter de constater la
-- présence d'un jeton. Le secret doit être comparé, pas supposé.
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pg_policies
   WHERE schemaname = 'public' AND qual IS NOT NULL
     AND qual ~* '(token|share)[^)]*IS NOT NULL';
  IF n <> 0 THEN
    RAISE EXCEPTION 'Il reste % policy(ies) qui ne vérifient que la présence d''un jeton', n;
  END IF;
END $$;
