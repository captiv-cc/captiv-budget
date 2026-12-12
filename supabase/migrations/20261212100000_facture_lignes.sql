-- Une facture porte des lignes, au format que Qonto attend.
--
-- Un bloc de categorie du devis devient une ligne, et les lignes du bloc
-- deviennent sa description. Les ajustements de pied de devis se replient en
-- une seule ligne « Global », de signe libre : une remise globale en montant
-- fixe peut la rendre negative, d'ou l'absence de CHECK sur prix_ht.
--
-- RLS : les policies ne refont pas le controle de factures, elles le
-- DELEGUENT par une sous-requete sur factures. C'est volontaire, et c'est le
-- motif inverse du piege documente dans CLAUDE.md : une policy ouverte a anon
-- ne doit jamais interroger une table dont la RLS exclut anon, parce que la
-- sous-requete rend zero ligne et que le refus est silencieux. Ici le refus
-- silencieux est precisement ce qu'on veut, et les policies sont en plus
-- reservees a authenticated, donc anon est arrete deux fois.
--
-- L'interet de la delegation : l'etape 3 du chantier ARGENT rendra
-- factures.project_id nullable et reecrira la RLS de factures en deux
-- branches. Une policy fille qui delegue suivra sans migration ; une policy
-- qui aurait recopie can_read_outil sur un project_id denormalise, non.

CREATE TABLE IF NOT EXISTS public.facture_lignes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facture_id  uuid NOT NULL REFERENCES public.factures(id) ON DELETE CASCADE,
  titre       text NOT NULL,
  description text,
  quantite    numeric(10,3) NOT NULL DEFAULT 1,
  unite       text,
  prix_ht     numeric(10,2) NOT NULL,
  tva_pct     numeric(5,2)  NOT NULL DEFAULT 20,
  sort_order  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.facture_lignes.prix_ht IS
  'Montant HT de la ligne, de signe libre : la ligne « Global » porte la remise globale et peut etre negative.';

CREATE INDEX IF NOT EXISTS facture_lignes_facture_id_idx
  ON public.facture_lignes (facture_id);

ALTER TABLE public.facture_lignes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS facture_lignes_read  ON public.facture_lignes;
DROP POLICY IF EXISTS facture_lignes_write ON public.facture_lignes;

CREATE POLICY facture_lignes_read ON public.facture_lignes
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.factures f WHERE f.id = facture_id));

-- L'ecriture, elle, ne peut pas se contenter de deleguer : une sous-requete
-- `EXISTS (SELECT 1 FROM factures ...)` est une LECTURE de factures, et les
-- policies permissives de cette table se combinent en OR. Lire le budget
-- (factures_scoped_read) aurait donc suffi a inserer, modifier et supprimer
-- des lignes, alors que le meme compte ne peut pas toucher la facture.
-- Le predicat reprend donc mot pour mot celui de factures_scoped_write.
CREATE POLICY facture_lignes_write ON public.facture_lignes
  TO authenticated
  USING      (EXISTS (SELECT 1 FROM public.factures f
                       WHERE f.id = facture_id
                         AND public.can_edit_outil(f.project_id, 'budget')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.factures f
                       WHERE f.id = facture_id
                         AND public.can_edit_outil(f.project_id, 'budget')));

-- Aucune fonction creee, donc aucun REVOKE a ecrire et aucun compte a mettre
-- a jour dans supabase/tests/securite.sql.
