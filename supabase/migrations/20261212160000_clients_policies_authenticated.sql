-- Les policies de clients se ferment a anon, comme celles de factures.
--
-- clients_scoped_read et clients_scoped_write etaient ouvertes a PUBLIC,
-- donc a anon, et ne tenaient que par leur predicat
-- `org_id = get_user_org_id()`. La serrure tient : verifie en production
-- avec la cle anon, la lecture repond 200 sur une liste vide, puisque
-- get_user_org_id() est NULL hors session et que la comparaison est alors
-- fausse. Rien ne fuit aujourd'hui.
--
-- Mais une table qui ne tient que par son predicat est a une erreur de
-- predicat pres d'une fuite, et c'est exactement la forme que
-- 20261212110000 a retiree de factures. La porte se ferme en amont :
-- un appelant anonyme est refuse avant que le predicat soit lu.
--
-- clients porte les coordonnees des clients de l'organisation.
--
-- Les predicats ne changent pas, seul le role change. Un compte
-- authenticated garde exactement les memes droits qu'avant.

DROP POLICY IF EXISTS clients_scoped_read ON public.clients;
CREATE POLICY clients_scoped_read ON public.clients
  FOR SELECT TO authenticated
  USING (org_id = public.get_user_org_id());

DROP POLICY IF EXISTS clients_scoped_write ON public.clients;
CREATE POLICY clients_scoped_write ON public.clients
  FOR ALL TO authenticated
  USING (
    org_id = public.get_user_org_id()
    AND public.current_user_role() = ANY (ARRAY['admin', 'charge_prod', 'coordinateur'])
  )
  WITH CHECK (
    org_id = public.get_user_org_id()
    AND public.current_user_role() = ANY (ARRAY['admin', 'charge_prod', 'coordinateur'])
  );
