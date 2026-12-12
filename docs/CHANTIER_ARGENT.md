# Chantier ARGENT

Devis, budget réel, facturation, prévision. La chaîne complète de l'argent
dans le Desk.

---

## 0. Où on en est

**État : étapes 1 à 5 livrées et en production, la 5 le 12/12/2026, modale de
facture refaite le 12/12/2026, allègement du budget réel livré le 12/12/2026,
sélection multiple livrée le 12/12/2026, étape 6 non commencée.**

Les deux migrations de l'étape 5, `20261213090000_budget_reel_facture_id.sql`
et `20261213091000_v_facture_couts.sql`, sont passées en production le
12/12/2026, Hugo les ayant nommées. Le verrou de la vue a été vérifié depuis
Internet avec la clé anon : `permission denied for view v_facture_couts`.

**Étape 1.** Les lots portent un numéro, l'acceptation fige le budget, le
budget réel suit le devis figé, et le numéro s'imprime sur le PDF et les pages
clientes. Les migrations `20261212090000_devis_lots_numero.sql` et
`20261212091000_devis_lots_figeage.sql` sont passées en production, et la
fonction Edge `devis-public` est déployée.

**Étape 2.** Une facture porte ses lignes, dérivées du devis figé pour une
globale, une seule ligne pour un acompte ou un solde. Le bloc « À recopier
dans Qonto » sort l'en-tête (objet, délai, échéance) et chaque champ de chaque
ligne au format Qonto. La migration `20261212100000_facture_lignes.sql` est
passée en production.

**Étape 3.** Une facture peut exister sans projet : elle porte son `org_id` et
son `client_id`, et seuls les administrateurs la voient. C'était la décision de
Hugo : une facture hors projet n'est rattachée à aucune équipe, donc aucune
équipe n'a de raison de la voir, ni chargé de production, ni coordinateur. La
migration `20261212110000_factures_hors_projet.sql` est passée en production.
La page Compta a été réparée au passage : elle n'affichait qu'une facture sur
cinq et annonçait 0 € en attente sur 2 400 € dus, parce qu'elle filtrait sur un
vocabulaire de statuts que la base n'emploie pas.

**Étape 5.** Chaque coût du budget réel peut désigner la facture client à
laquelle il se rapporte. Une colonne « Facture client » dans la vue par poste,
un menu qui ne propose que les factures du lot non annulées, et deux boutons
de rattachement groupé, sur l'en-tête d'un bloc et sur celui d'un lot. Un lot
qui n'a qu'une facture rattache implicitement, sans rien écrire : un clic
l'écrit. Ce qui n'est rattaché à rien se lit dans la barre, en gris, parce que
c'est l'état normal d'un projet en cours. Côté Factures, chaque ligne dit ce
qu'elle a coûté et ce qui reste, l'interne compté à part, le dépassement en
rouge sans rien bloquer.

Quatre choses qui n'étaient pas dans la conception et qui s'y sont ajoutées :
les additifs ont la colonne aussi, sans quoi des dépenses n'auraient compté
dans aucune facture ; une facture d'un autre lot s'annonce « hors lot » et non
« facture non visible », qui faisait croire à une suppression ; une facture
annulée encore rattachée se signale, sans quoi l'argent paraissait affecté
alors qu'il ne l'était plus ; et les quatre mentions vivent dans une règle
testée à part, pour que l'écran ne les re-décide pas.

### La sélection multiple, livrée le 12/12/2026

Cocher des lignes dans la vue par poste, puis leur appliquer d'un coup un
tiers, une facture, la validation au coût prévu ou le marquage payé. Une case
par ligne, une case par en-tête de bloc, et une barre qui ne paraît qu'avec
une sélection. Les règles vivent à part dans `lib/selectionGroupee.js`, sur le
modèle de `lib/rattachementFacture.js`.

**On n'agit jamais sur une ligne invisible.** Changer un filtre, replier un
bloc ou changer de lot vide la sélection. Sans cette règle, cocher six lignes
puis filtrer « Non payées » marquerait payées des lignes qu'on ne voit plus.

**Payé marque, il ne bascule pas.** `paye: true`, jamais `paye: !paye` : une
sélection mélangée deviendrait moitié payée moitié non, au hasard de son état
de départ. Dé-marquer d'un coup est un non-objectif, écarté par Hugo ; la
pastille d'une ligne le fait toujours.

**Valider nomme la somme, pas seulement le nombre.** Le bouton de bloc se
contente du nombre parce qu'il ne quitte pas un bloc ; une sélection traverse
les blocs, et « 7 lignes » ne dit pas si c'est 400 € ou 40 000 €.

**Chaque action dit ce qu'elle a écarté.** « 4 lignes marquées payées,
5 écartées (5 non saisies). » Sans ce compte, dix lignes cochées, quatre
écrites, et l'écran dirait « fait ». Quand tout est écarté, la phrase part de
là : « Rien à valider (1 additif). » Le détail est entre parenthèses, sans
participe, parce qu'un participe ne peut pas s'accorder à la fois avec « déjà
payée » et avec « additifs ».

**Les lots se comptent sur les lignes rattachables, pas sur la sélection.**
Une ligne estimée n'a pas de saisie, donc pas de `lot_id` connu : comptée
telle quelle, elle faisait passer pour « deux lots » une sélection qui n'en
touchait qu'un, et désactivait le bouton Facture sans raison.

**`cibleFacturer` garde les lignes déjà rattachées**, contrairement à
`lignesARattacher`. Cette dernière sert un bouton d'en-tête qui annonce
« Rattacher les 6 » et parle donc de ce qui traîne ; une sélection dit le
contraire, on a coché ces lignes-là, souvent justement pour changer leur
facture. Sur un projet qui avance, les déjà rattachées sont la majorité.

**Le test SQL de l'implicite posait son cas sur le seed.** Il cherchait un lot
à facture unique ayant des coûts non rattachés, ce que le seed ne garantit
pas : le lot 2 en a une, et aucun coût. Il insère désormais sa ligne dans la
transaction que le `ROLLBACK` efface. Trouvé le 12/12/2026 sur un reset
propre, après que le test eut passé plusieurs fois sur une base garnie à la
main.

Ce qui reste ouvert après l'étape 5 :

- **Le cas « lot sans facture » n'est pas dans le seed.** Il faudrait un
  troisième lot avec son devis, et huit fichiers de tests SQL se calent sur
  les deux lots actuels. Vérifié à la main le 12/12/2026 en annulant
  temporairement les factures du lot 1.
- **Le format de la colonne « reste »** se figera à l'étape 6, qui s'en
  servira vraiment. Et le « payé déductible » y est reporté.
- **La vue par tiers n'est pas un lieu de rattachement**, et c'est voulu :
  `grouperParTiers` réunit un tiers tous lots confondus, donc un groupe
  chevauche plusieurs jeux de factures.

Deux choses à savoir avant de reprendre :

- **`factures.org_id` porte un `DEFAULT get_user_org_id()`.** Il n'était pas
  prévu, mais `NOT NULL` sans lui cassait toute création de facture :
  `FacturesTab.jsx` insère un payload qui n'a jamais porté cette colonne. Le
  défaut est la bonne valeur par construction, la RLS n'autorisant un compte à
  créer une facture que dans sa propre organisation.
- **`emissionBloquee` a changé de comportement pour l'onglet Factures déjà
  livré.** L'étape 3 a repris `baseEgalite` pour qu'une globale sans devis de
  référence se mesure à son propre montant. Conséquence : le contrôle d'écart
  devient calculable là où il ne l'était pas. Il ne bloque plus que les
  CHANGEMENTS de statut, sans quoi une facture déjà émise aux lignes fausses
  devenait entièrement inmodifiable.

**Étape 4.** Le budget réel gagne son axe manquant, le tiers, et l'interne
cesse d'être compté comme un coût.

La décision structurante : un coût externe sort de la société, l'interne non,
c'est Hugo. La cascade est `Vente - Coûts externes = Marge brute, dont Interne
et Reste`, et les deux parts de la marge s'affichent toujours ensemble. La
boucle les additionnait, donc 800 € de son travail sortaient en dépense et un
bloc qui ne porte que du travail interne affichait « marge 0 % ».

Les chiffres qui se contredisaient à l'écran sont réparés : une ligne sans
fournisseur ne disparaît plus du récap (30 € manquaient entre l'en-tête et le
bloc juste en dessous) ; les deux comptes de lignes saisies suivent la même
règle ; « reste à engager » ne s'affiche plus sur un lot entièrement confirmé,
où c'est une économie ; et une marge de 100 % sur un coût nul se lit
« aucun coût posé », parce que c'était une donnée manquante qui ressemblait à
une victoire. Un lot entièrement interne, lui, garde ses 100 % : son coût
externe nul est la vérité, pas un trou.

La relecture de branche a trouvé que trois de ces réparations n'étaient
appliquées qu'à moitié, et c'est la leçon la plus utile de l'étape. La cascade
avait **trois points d'appel**, pas un : l'en-tête, le pied de bloc et la
pastille de l'en-tête de lot. Corriger le premier laissait les deux autres
afficher l'ancien calcul, donc l'écran se contredisait toujours, juste
ailleurs. De même « reste à régler », qui avait trois valeurs sous des mots
presque identiques. **Quand un nombre est faux ici, il faut chercher tous ses
points d'affichage avant de dire qu'il est réparé.**

`RecapPaiements.jsx` et `FournisseurSelect.jsx` sont supprimés. `VueParTiers`
réunit sous un seul tiers des lignes de blocs différents, et `TiersSelect`
permet de choisir le tiers depuis la ligne, sans l'aller-retour par l'écran
Équipe.

Quatre choses à savoir avant de reprendre :

- **`budget_reel.montant_ht` est `NOT NULL DEFAULT 0`**, et l'existence de la
  ligne est ce qui vaut « saisie » dans tout l'écran. Donc `TiersSelect` ne
  crée jamais de ligne pour y poser un tiers : cela ferait monter le compte de
  lignes saisies sans que personne ne saisisse rien, et remplacerait le coût
  prévu par zéro dans la projection. Un fournisseur va dans `devis_lines` tant
  qu'il n'y a pas de saisie, et une personne n'est proposée qu'avec une saisie.
- **Un trigger qui appelle une fonction fermée à `authenticated` doit être
  `SECURITY DEFINER`.** Sinon il s'exécute avec les droits de l'appelant et
  toute création de ligne échoue en 403. Trouvé en lançant l'app, pas par les
  tests : écrit dans un bloc `DO`, le cas passait, parce que les tests de base
  tournent en superutilisateur. **Un test de permission doit s'écrire au niveau
  supérieur du script**, pas dans un `DO`.
- **La nature du tiers ne se déduit pas du régime.** Elle en est préremplie et
  reste modifiable : un frais peut être une société qui facture, les péages en
  sont un. La table de préremplissage vit en deux endroits, `nature_du_regime`
  en SQL et `natureParDefaut` en JS, parce qu'un trigger ne peut pas appeler le
  second. Le cas 4 du test SQL et le premier test de `tiers.test.js` épinglent
  la même table : une divergence casse un test.
- **La migration d'unicité des fournisseurs refuse de s'appliquer s'il y a des
  doublons**, en les nommant tous avec leurs variantes. Elle ne fusionne rien :
  fusionner déplace des références d'argent et choisit quel nom survit, donc
  c'est la décision de Hugo. La jouer répond à la question.
- **Une action de groupe ne doit jamais créer de ligne de budget réel.** Le
  groupe « Sans tiers » peut contenir toutes les lignes du devis : un clic y
  créait vingt-six lignes au coût prévu, que `withAutoValide` passait en
  « validé », et l'écran sautait de « 0/26 confirmées » à « 26/26 » sans que
  personne n'ait rien saisi. C'est la même règle que pour le choix du tiers,
  oubliée un étage plus bas.
- **Trois questions restent ouvertes**, consignées parce qu'elles demandent une
  décision et non du code : l'en-tête n'est pas tombé à trois nombres (la ligne
  d'avancement porte le « reste ou économie » que l'étape a construit, et la
  supprimer déferait ce travail) ; la vue par tiers réunit un tiers tous lots
  confondus, ce qui donne une facture mais ne dit plus quel budget il mange ;
  et `tiers_nature` ne se modifie qu'en effet de bord du choix du tiers, alors
  que la spec la veut éditable, pour le frais qu'une société facture.

`20261212180000_budget_reel_tiers.sql` et
`20261212190000_fournisseurs_nom_unique.sql` sont **passées en production le
11/12/2026**, et `supabase db push --dry-run` répond « Remote database is up
to date ». La seconde n'a pas levé, ce qui répond à la question restée
ouverte : **la production ne porte aucun doublon de fournisseur.**
`20261211210000_fusion_fournisseur_cinecom.sql` n'a donc plus d'objet et reste
non poussée.

Vérifié en production : `anon` lit `budget_reel` en HTTP 200 avec un tableau
vide, et son écriture est refusée en 401 `42501`. **Non vérifié en
production** : qu'un compte connecté crée bien une ligne de budget réel, le
chemin exact du défaut 403 corrigé par le `SECURITY DEFINER`. Le cas 7 du test
l'emprunte en local ; en production il faut ouvrir un budget réel et saisir un
coût une fois.

### Ce qui est déjà là et qu'on garde

Le budget réel n'était pas à construire, il était à reprendre, et l'étape 4
l'a fait. `BudgetReelTab.jsx` adosse chaque ligne du devis à une ligne de
suivi, sans re-saisie, avec coût prévu, coût réel en saisie directe, additifs
par bloc, validé et payé par ligne, totaux par bloc et KPI par lot.
`RecapPaiements.jsx` et `FournisseurSelect.jsx` ont été remplacés par
`VueParTiers.jsx` et `TiersSelect.jsx`.

`factures` existe en base avec `type`, `numero`, `objet`, `delai_paiement`,
`date_echeance`, `qonto_url` et `lot_id`. Trois des six manques de la liste de
Hugo sont donc déjà couverts côté données.

### Ce qui reste à faire

Dans l'ordre, chaque étape rendant la suivante possible :

1. ~~Numérotation des lots, figeage du budget à l'acceptation.~~ **Fait.**
2. ~~Lignes de facture et préparation Qonto.~~ **Fait.**
3. ~~Factures hors projet, avec leur migration de sécurité.~~ **Fait.**
4. ~~Budget réel refait : nature du tiers, deux vues, densité.~~ **Fait.**
5. Attribution des coûts aux factures client. **Conçue le 12/12/2026**, voir
   `docs/superpowers/specs/2026-12-12-budget-reel-allege-attribution-design.md`.
   Sa première livraison, l'allègement de la page, est faite.
6. Page Compta globale.

**Allègement du budget réel, 12/12/2026.** Demandé par Hugo devant sa page
CHECK IN x CDISCOUNT, et livré avant l'attribution, qui a besoin de la place.

Deux mesures de structure. La vue par tiers passe derrière un sélecteur
« Par poste / Par tiers » au lieu d'être empilée sous la vue par poste, ce que
la section 7 décrivait déjà mais qui n'avait jamais été fait ; c'est la mesure
qui retire à elle seule la moitié de la hauteur. Et les lignes saisies à zéro
se replient derrière une ligne qui dit leur nombre et leur vendu.

Huit mesures visuelles, sans toucher à une structure : une carte au lieu de
trois, le badge de régime masqué quand il répète le même mot sur tout un bloc
(sauf « Interne », qui change le calcul de la marge), le placeholder de tiers
retiré, le coût prévu en gris et le réel en blanc, l'écart en pourcentage sur
la même ligne, la coche de l'état « validé » en gris, les titres de bloc en
texte avec leur nombre de lignes, et le pied de bloc sans gras ni capitales,
mais avec ses huit nombres.

Trois mesures ont été écartées après relecture, et leur prix est écrit dans la
section 5.2 de la conception : masquer la colonne Statut supprimerait le seul
endroit de cette vue où `paye` se bascule, le pied de bloc porte huit nombres
et non trois, et un en-tête commun aux blocs n'était pas possible, chacun étant
un tableau autonome.

**Quatre défauts trouvés par Hugo à l'écran, le même jour.** Les colonnes ne
s'alignaient pas d'un bloc à l'autre : chaque tableau calait les siennes sur
son propre contenu, ce que les cartes bordées masquaient et que la carte unique
a rendu criant. Des largeurs partagées en `table-layout: fixed` les alignent au
pixel, sans en-tête commun ; `COLONNES_BLOC` et `STYLE_TABLE_BLOC`
(`atoms.jsx`) sont la seule définition, et tout nouveau tableau de bloc doit
les reprendre. La colonne Produit coupait au passage ses libellés à 160 px
devant 740 px de vide, reste de l'époque où elle se calait sur son contenu.

Le menu du sélecteur de tiers était coupé net au bord du bloc : il se rendait
en `absolute` sous cinq ancêtres qui clippent, dont la carte en
`overflow-hidden`. Il passe en `fixed`, positionné au clic, bascule vers le
haut quand le bas de l'écran manque, et se ferme au défilement puisqu'il ne
suit plus sa ligne. Le quatrième défaut, un membre sans fiche contact, est
dans les pièges de cette section.

**Le coût réel d'une ligne se pose aussi depuis la vue par tiers.** Le total
d'un tiers s'y modifiait déjà, mais il se répartit au prorata sur toutes ses
lignes, ce qui est faux quand une seule a bougé : une location négociée parce
qu'on paie autre chose au même prestataire. Chaque sous-ligne prend donc son
montant directement, et une ligne encore estimée part de son prévisionnel.
Aucune réplication à écrire, les deux vues lisent le même état.

`seed.sql` monte enfin des lignes de `budget_reel`, qu'il n'avait jamais eues :
l'écran s'ouvrait vide sur la pile locale. Elles sont produites depuis
`devis_lines` par la règle du code, et couvrent six cas, dont un bloc
entièrement interne que le devis de test n'avait pas.

**Refonte de la modale de facture, 12/12/2026.** Hors de la numérotation des
étapes : elle reprend ce que les étapes 1 à 4 avaient livré, après que Hugo a
jugé le formulaire de création « une usine à gaz ».

Ce qui est fait : trois écrans au lieu d'un. Poser une prévision en cinq
champs, émettre sur un écran qui ne demande que ce que le client lira, et
modifier, seul écran qui porte le bloc « chez Qonto » (numéro, lien, statut,
date de règlement). Le montant se saisit dans les deux unités. Le bon de
commande vit sur la facture et remonte au projet pour qui a les infos du
projet en écriture, avec un message quand la base refuse. La corbeille arrive
sur la page Comptabilité, réservée aux admins, et sa confirmation nomme le
numéro Qonto et dit que supprimer ne retire que le suivi. Migrations
`20261212200000_factures_bon_commande.sql` et
`20261212200100_projects_bon_commande_projet_info.sql`, **poussées en
production le 12/12/2026**. Tout le chantier a atteint `main` le même jour
par la PR #6, après que les PR #3, #4 et #5 eurent fusionné dans leur
branche de base au lieu de `main` : GitHub ne repointe la base d'une PR
que lorsque la branche de base est supprimée.

Ce qui attend le chantier Qonto : l'émission reste manuelle, le bloc « à
recopier » étant le seul pont. Rien ne part du Desk vers Qonto.

**Le bon de commande figure sur la facture depuis le 12/12/2026**, après
que Hugo l'a cherché en production sur CHECK IN x CDISCOUNT. Il se saisit
dans la modale, remonte au projet, et désormais : l'objet le reprend
(`PROJET <ref> : <titre> (BC <numéro>)`) et le bloc « à recopier » en fait
une ligne copiable à part, entre l'objet et le délai. Avant, il ne
quittait pas le Desk, et un client qui exige sa référence renvoyait la
facture.

`objetSuitBonCommande()` ne recalcule l'objet que s'il vaut exactement ce
que `objetFacture()` aurait produit avec l'ancien numéro. Un objet écrit à
la main n'est jamais écrasé : sans cette garde, saisir une référence
effacerait la phrase que l'utilisateur venait de taper.

**`projects.ref_projet` n'est PAS le bon de commande**, confusion possible
et déjà faite. La « Référence projet » est la nôtre, format « 2026-001 »,
et s'imprime déjà sur les PDF matériel, livrables, logistique, déroulé et
techlist, où elle sert même de titre. Le bon de commande est celui du
client. La plupart des projets de production n'ont pas de `ref_projet`,
d'où les objets qui commencent par « PROJET : ».

Les deux risques connus :

- **Une facture modifiée dans Qonto ne remonte pas.** Le Desk croit ce qu'il a
  enregistré. Un montant corrigé chez Qonto laisse le Desk afficher l'ancien,
  et personne n'est averti.
- **`factures.tva_pct` coexiste avec `facture_lignes.tva_pct`.** Le TTC de la
  facture est une colonne générée depuis le premier, les lignes portent le
  second. Rien ne garantit qu'ils s'accordent : le contrôle d'écart compare
  des HT, pas des taux.

### Ce que Hugo a écarté

- La liaison Qonto. Chantier séparé, **après** cette refonte. Voir section 12.
- Les virements et bénéficiaires SEPA. Aucun agent ne déclenche un paiement.
- Que le Desk calcule un numéro de facture. Qonto les génère, chronologiques.
- Une date obligatoire sur le « payé ». Il ne sait pas quand il paiera, ça
  dépend de quand le client règle.
- Bloquer un déverrouillage de devis déjà facturé. On avertit, on ne bloque pas.

### Le rattachement implicite, tranché le 12/12/2026

Un lot qui n'a qu'une facture rattachable se passe de rattachement écrit.
Le budget réel le calculait dans le navigateur ; la page Factures, qui lit
un agrégat serveur, ne voyait que l'explicite et restait donc muette sur la
configuration la plus courante, un lot et une facture globale.

Trois sorties étaient possibles : résoudre l'implicite dans la vue, écrire
le rattachement à la naissance de la facture unique, ou l'assumer et le dire
côté Factures. **Hugo a choisi la première.** La deuxième écrivait des
données que personne n'a demandées et contredisait une décision déjà prise,
la troisième laissait le cas le plus fréquent à faire à la main.

La règle vit donc à deux endroits, `rattachementFacture.js` et la vue
`v_facture_couts`, parce que les deux écrans ne lisent pas la même chose.
`supabase/tests/facture_couts_implicite.sql` rejoue les mêmes cas que les
tests JS et refuse de passer si l'un des deux dérive.

### Le régime se lit sur la ligne de devis, jamais sur budget_reel

`budget_reel.regime` est une copie nullable qu'aucun trigger ne tient à jour,
renseignée depuis le 11/12/2026 seulement. Toute ligne antérieure vaut NULL,
et `NULL IS DISTINCT FROM 'Interne'` vaut vrai : une vue qui filtre dessus
compte en coût externe tout le budget réel déjà en production, interne
compris. La relecture l'a trouvé avant que la migration parte.

### Ce qui reste ouvert sur l'étape 2

- **Le format de date attendu par Qonto n'est pas vérifié.** L'échéance sort
  en `31/12/2026`. La spec fixe le point décimal des montants, pas les dates.
  À confirmer à la première copie réelle.
- **Sept défauts mineurs sont documentés et différés**, tous invisibles côté
  client. Le huitième, le point décimal du titre d'acompte, est corrigé.
- Aucun appel à l'API Qonto : la copie reste manuelle, par construction.
- Une facture exige toujours un projet. Les factures hors projet sont
  l'étape 3.

### Les pièges

- **Une sous-requête `EXISTS` qui délègue la RLS est une LECTURE.** La policy
  d'écriture de `facture_lignes` déléguait à celle de `factures` par
  `EXISTS (SELECT 1 FROM factures WHERE id = facture_id)`. Les policies
  permissives de `factures` se combinant en OR, `factures_scoped_read`
  suffisait à satisfaire la sous-requête : **lire le budget donnait le droit
  d'insérer, de modifier et de supprimer les lignes de n'importe quelle
  facture visible**, alors que le même compte ne peut pas toucher la facture.
  Trouvé en relecture le 11/12/2026, avant toute poussée. Une policy
  d'écriture reprend le prédicat de l'écriture, jamais celui de la lecture.
  Et un test qui ne compte que les policies et leurs rôles ne voit rien de
  tout ça : `supabase/tests/facture_lignes.sql` a un cinquième cas qui pose un
  prestataire en lecture seule et vérifie le comportement.
- **Un contrôle de montant doit compter la quantité.** `ecartLignes` sommait
  les `prix_ht` seuls alors que Qonto facture quantité × prix unitaire et que
  la colonne « Qté » est libre. Une ligne « Qté 3, Prix HT 500 » valait 500
  pour le Desk et 1 500 chez Qonto, sans un mot à l'écran.
- **PostgREST n'a pas de transaction.** `remplacerLignes` insère d'abord et
  supprime ensuite les ids relevés avant l'insert. Dans l'autre sens, une
  coupure réseau ou un insert refusé laissait la facture sans aucune ligne.
  Le pire cas laisse des doublons, qui se voient et se corrigent.
- **Déplacer le budget vers un devis plus récent cassait le lien des coûts.**
  Trouvé le 12/12/2026 en concevant l'étape 5, **corrigé le même jour.**
  La version cible est une copie, mais ses lignes sont des lignes neuves ;
  `budget_reel.devis_line_id` pointait toujours sur celles de l'ancienne, et
  comme l'écran indexe les coûts sur cette colonne, ils **disparaissaient des
  deux vues tout en existant en base**. Mesuré sur le jeu de test : 24 coûts
  saisis, 0 rattaché après le déplacement, 26 580,08 € devenus invisibles,
  pendant que le message promettait que « les coûts déjà saisis restent ».

  `devis_lines.source_line_id` (migration `20261212210000`) garde la
  correspondance, qui existait une seconde dans `lineIdMap` avant d'être
  jetée. `lib/budgetReelFiliation.js` dresse le plan de ré-affectation et
  remonte la chaîne, donc un saut de la V1 à la V3 retrouve ses coûts.
  Les coûts sont ré-affectés **avant** le lot : dans l'autre sens, un échec
  laisserait le lot sur la nouvelle version avec un écran vide.

  **Les devis dupliqués avant cette migration n'ont pas de filiation**, et
  rien ne peut la leur rendre : leurs coûts ne suivront pas. La confirmation
  l'annonce désormais, avec leur nombre et leur montant, avant de demander
  l'accord. Hugo a écarté l'appariement par nom en secours (12/12/2026) :
  renommer une ligne est précisément ce qu'on fait en changeant de version.

- **`duplicateDevis` dans `DevisTab` était une copie intégrale de
  `duplicateDevisVersion`.** L'en-tête de `lib/devisDuplicate.js` disait
  pourtant la logique « portée de DevisTab.duplicateDevis pour être
  partagée » : la factorisation n'avait jamais été terminée. Les deux copies
  ont divergé dès la première évolution, le 12/12/2026 : `source_line_id`
  n'a été posé que dans une des deux, donc dupliquer depuis la page Devis ne
  gardait aucune filiation. Vu à l'écran, pas dans les tests, qui ne
  couvraient ni l'un ni l'autre chemin. Il ne reste qu'une implémentation.

- **Toute fonction créée est exécutable par `anon` par défaut.** Le `REVOKE`
  explicite est obligatoire, et `supabase/tests/securite.sql` compte.
- **`TAUX_INTERM = 0.67`** dans `features/budget-reel/utils.js` est un
  coefficient en dur, appliqué à tout `isIntermittentLike`, **y compris
  Ext. Intermittent**, donc au-delà de la seule paie. La marge est juste au
  centime sur le matériel et approchée partout ailleurs, tant que les Embauches
  ne remontent pas le montant réel.

---

## 1. Pourquoi

Hugo tient aujourd'hui sa prévision de chiffre d'affaires dans un tableur,
recopié à la main depuis le Desk et depuis Qonto. Le tableur sait ce que le
Desk ignore : quelles factures sont parties, lesquelles sont payées, ce qui
reste une fois les coûts déduits.

Le Desk, lui, sait tout le reste : les devis, les lots, les coûts réels, les
équipes. Mais sa chaîne s'arrête à l'acceptation du devis. Entre le devis
signé et la facture dans Qonto, il n'y a rien.

L'objet du chantier est de fermer cette chaîne, et de rendre le tableur inutile.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs.** Un devis accepté déclenche la facturation. Les factures
d'acompte, de solde et globales existent dans le Desk. Une facture se prépare
au format exact que Qonto attend, et se recopie en un geste. Les coûts
s'attribuent aux factures et le dépassement se voit. Le budget réel dit qui
doit facturer, qui a facturé, qui est payé. Une page globale remplace le
tableur, en séparant ce qui revient à Hugo de ce qui reste à la structure.

**Non-objectifs.** Émettre la facture : c'est Qonto. Générer un numéro de
facture : c'est Qonto. Gérer la TVA au-delà de ce que le Desk fait déjà.
Remplacer la comptabilité.

**Anti-objectifs.** Un écran qui affiche deux totaux contradictoires. Un
rapprochement automatique qui devine. Un chiffre juste qui disparaît parce
qu'une ligne n'a pas de tiers. Une marge où le bénéfice de Hugo est compté
comme une dépense.

## 3. Contraintes

JavaScript pur en `.jsx`, jamais TypeScript. Tout en français, aucun tiret
cadratin dans l'interface. Le moins de clics possible. Jamais de choix
implicite pour un export. Six pas typographiques, la règle de lint refuse le
reste. Plancher tactile de 44 px. Toute migration qui crée une fonction lui
retire `PUBLIC`. La CI doit rester verte.

## 4. Approches considérées

**A. Tout reconstruire autour d'une table de facturation neuve.** Écartée :
`factures` existe déjà avec la bonne forme, et le budget réel tourne. On
jetterait du travail qui marche.

**B. Poser la facturation à côté, sans toucher au budget réel.** Écartée après
l'examen de l'écran réel : le budget réel affiche aujourd'hui deux totaux qui
diffèrent de 30 €, compte l'interne comme un coût, et saute des lignes du
récap. Brancher une couche de plus dessus propagerait ces erreurs.

**C. Reprendre le budget réel sur son axe manquant, puis bâtir la facturation
dessus.** **Retenue.** Le budget réel est organisé par bloc de devis, ce qui
répond à « est-ce que je tiens mon prévisionnel ». L'argent, lui, circule par
tiers : CINECOM facture cinq lignes en une fois, une personne peut facturer sa
pré-production, son tournage, une optique et ses péages en une seule facture.
On ajoute cet axe, et tout le reste s'y adosse.

## 5. Le modèle : l'interne n'est pas un coût

C'est la décision structurante du chantier.

Un coût externe sort de la société. L'interne, non : c'est Hugo. Les
additionner fait disparaître son bénéfice dans une ligne de dépense.

La lecture juste est une cascade :

```
Vente HT
 moins Coûts externes      (ce qui sort)
 = Marge brute
     dont Interne          (bénéfice perso)
     dont Reste            (structure)
```

Le signal est le **régime `'Interne'`**, celui que la fiche affiche déjà en
badge. La colonne booléenne `devis_lines.interne` existe aussi, mais elle n'est
lue nulle part pour un calcul : elle n'est que recopiée lors d'une duplication
ou d'un import (`lib/devisDuplicate.js`, `DevisTab.jsx`). **On s'appuie sur le
régime et on laisse le booléen tranquille.**

**C'est donc une affaire de présentation, pas de modèle**, et le calcul est
même déjà fait : `calcSynthese` renvoie `totalInterne` et `pctInterne`, et
exclut déjà `'Interne'` de `totalMarge` (`if (line.regime !== 'Interne')`). Le
budget réel ne s'en sert pas. Il suffit de le lire.

La règle : aucun écran n'additionne l'interne avec les coûts externes, nulle
part, et les deux parts de la marge brute s'affichent toujours ensemble.

Conséquences directes : le bloc Production du projet Check in Capta n'affiche
plus « marge 0 % », mais 800 € de marge brute dont 800 € d'interne. Le récap
des paiements ne réclame plus à Hugo de se payer lui-même : son total dû passe
de 2 960,17 € à 2 160,17 €. Et l'interne n'est pas attribuable à une facture,
puisqu'il ne sort pas.

Sur une saison, la page globale totalise les deux parts séparément. C'est là
que se lit la rentabilité pro contre perso, qui ne se juge pas projet par
projet.

## 6. Données

### Numérotation des lots

Le numéro appartient au **lot**, pas au devis, puisque `version_number` existe
déjà sur `devis`.

- `devis_lots.numero text` : `DE{AAAAMM}-{séquence}`, exemple `DE202612-001`.
- Affichage : `numero` suffixé de la version, `DE202612-001-V02`.
- Séquence par organisation et par mois, attribuée par une fonction
  `public.prochain_numero_lot(uuid)` en `SECURITY DEFINER` avec verrou
  consultatif, **avec son `REVOKE EXECUTE ... FROM PUBLIC`** et un `GRANT` à
  `authenticated`. Mettre à jour le compte de `supabase/tests/securite.sql`.
- Les lots existants reçoivent un numéro rétroactif, par ordre de création.

### Figeage du budget

- `devis_lots.budget_fige_devis_id uuid REFERENCES devis(id)`
- `devis_lots.budget_fige_at timestamptz`

`lib/lots.js::pickRefDevis` prend déjà le dernier devis **accepté**, et retombe
sur la version la plus haute tous statuts confondus quand aucun ne l'est. Le
défaut n'est donc pas qu'il lise le mauvais devis, mais qu'il **suive** : une
V3 acceptée déplace le budget, et tant que rien n'est accepté le prévisionnel
suit un brouillon qu'on est en train d'écrire.

Le figeage se branche sur `pickRefDevis` plutôt que de le remplacer : quand
`budget_fige_devis_id` est posé, c'est lui qui gagne ; sinon le comportement
actuel reste, pour les lots d'avant.

Accepter une version suivante demande une confirmation explicite, qui dit ce
que le budget devient. Déverrouiller un devis déjà facturé affiche un
avertissement nommant les factures concernées, sans bloquer.

**Un devis accepté puis refusé après coup ne libère pas le budget.** Le figeage
tient jusqu'à l'acceptation d'une autre version. Libérer déplacerait en silence
les coûts déjà constatés contre lui. Décision de Hugo du 11/12/2026.

**Un projet peut s'annuler sans que rien ne se fasse.** C'est un cas distinct
et il lui faut sa sortie, sinon un lot mort gonfle la prévision pour toujours :
archiver le lot (`devis_lots.archived` existe) conserve le budget figé comme
trace, passe ses factures encore à émettre en `annulee`, et le retire des deux
blocs de la page globale. Rien n'est supprimé.

### Nature du tiers

Un frais peut être une société qui facture : les péages de Vinci en sont un.
**La nature ne se déduit donc pas du régime.** Elle est préremplie d'après lui
et reste modifiable.

- `budget_reel.tiers_nature text` dans
  `('societe','personne','intermittent','sans_tiers')`.

Préremplissage, qui doit couvrir **les treize régimes** du CHECK
`devis_lines_regime_check`, sans exception :

| Régime | Nature |
|---|---|
| Location matériel, Technique, Prestation, Prestation facturée, Frais, Frais divers | `societe` |
| Externe, Ext. Intermittent | `personne` |
| Intermittent Technicien, Intermittent Artiste, Intermittent, Salarié CDD | `intermittent` |
| Interne | `sans_tiers` |

Un frais peut venir d'une société comme d'ailleurs : `societe` n'est qu'un
préremplissage, et c'est tout l'objet de rendre la colonne modifiable.

Le cycle de facturation fournisseur n'existe que pour `societe` et `personne`.
Un intermittent ne facture jamais : son montant vient du dossier d'embauches.

- `budget_reel.facture_fournisseur_statut text` dans
  `('attendue','recue','payee')`, défaut `attendue`.
- `budget_reel.facture_fournisseur_recue_le date`
- `budget_reel.facture_fournisseur_echeance date`

`justificatif_url`, `paye` et `valide` existent déjà et restent.

**Trois colonnes existantes recoupent ce cycle et ne doivent pas être
doublonnées en silence :**

- `budget_reel.qonto_ok` (booléen) dit aujourd'hui, grossièrement, ce que le
  nouveau `facture_fournisseur_statut` dira finement. La migration le reporte
  sur le statut (`true` donne `recue`), puis le laisse en place, déprécié et
  non lu. On ne supprime pas une colonne de production dans ce chantier.
- `budget_reel.facture_ref` (texte) garde la référence de la facture
  fournisseur et reste la colonne de référence. `facture_fournisseur_recue_le`
  ne la remplace pas, elle la date.
- `budget_reel.fournisseur` (texte libre) est ce que lisent les additifs
  aujourd'hui. On ne le supprime pas non plus. Une passe de rapprochement par
  nom exact, sur l'organisation, remplit `fournisseur_id` quand elle trouve, et
  laisse la ligne en cas 4 quand elle ne trouve pas. Jamais de rapprochement
  approximatif : une correspondance devinée déplace de l'argent sans le dire.

### Le tiers lui-même

On ne migre pas les liens existants. Le tiers se **résout** par une fonction
unique, `resolveTiers(ligne)` dans `src/lib/tiers.js`, testée, utilisée par les
deux vues et par la page globale, dans cet ordre :

1. le tiers explicite posé sur la ligne de budget réel,
2. sinon le membre d'équipe lié par `projet_membres.devis_line_id`,
3. sinon `devis_lines.fournisseur_id`,
4. sinon `sans_tiers`.

Pour les additifs et les lignes sans ligne de devis, deux colonnes nullables
sur `budget_reel`, avec au plus une renseignée :

- `fournisseur_id uuid REFERENCES fournisseurs(id) ON DELETE SET NULL`
- `contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL`
- `CHECK (num_nonnulls(fournisseur_id, contact_id) <= 1)`

**Le cas 4 ne disparaît jamais d'un écran.** C'est la correction du
`if (!fId) continue` actuel.

### Attribution des coûts

**Cette section est périmée depuis le 12/12/2026.** Elle décrivait une table de
liaison, parce qu'un coût pouvait se partager entre deux factures. Hugo a
écarté le partage ce jour-là : « plus de partage entre deux factures ».

Donc `budget_reel_affectations`, son `UNIQUE`, son montant par rattachement et
son trigger d'invariant **n'existeront pas**. Une colonne les remplace :

```sql
ALTER TABLE public.budget_reel
  ADD COLUMN facture_id uuid REFERENCES public.factures(id) ON DELETE SET NULL;
```

`SET NULL` et non `CASCADE` : supprimer une facture du Desk ne doit pas effacer
la dépense, seulement son rattachement.

Ce qui survit de la section d'origine, et qui reste vrai :

- **Côté facture, signal mou.** La somme des coûts rattachés à une facture
  **peut** la dépasser. C'est précisément ce que Hugo veut voir pour arbitrer
  entre acompte et solde. On l'affiche, on ne l'interdit pas.
- Ce qui reste non affecté est visible, jamais silencieux. Mais en neutre, pas
  en ambre : des coûts non rattachés sur un projet en cours sont un état sain,
  et une pastille d'alerte crierait pendant tout le projet.

Et le rattachement se fait **depuis le budget réel**, là où les coûts arrivent,
pas depuis un panneau ouvert d'un tiers ou d'une facture comme la section 7 le
laissait entendre. Le détail est dans la conception du 12/12/2026.

### Factures hors projet

Hugo facture parfois un cadreur sur une journée, sans projet ni devis.

`factures.project_id` devient nullable. **Mais la RLS de `factures` passe
entièrement par `can_read_outil(project_id, 'budget')` : avec un `project_id`
nul, la facture disparaît pour tout le monde, sans erreur.**

Donc, dans une migration isolée, avec son test d'étanchéité :

- `factures.org_id uuid NOT NULL REFERENCES organisations(id)`
- `factures.client_id uuid REFERENCES clients(id) ON DELETE SET NULL`

**`clients`, pas `contacts`.** C'est déjà la cible de `projects.client_id`, et
cette table porte `nom_commercial`, `raison_sociale`, `siret`, `tva_number`,
`address` et `email` : exactement ce que Qonto réclame pour émettre. Passer par
`contacts` créerait un second référentiel client sans adresse ni numéro de TVA.
- Policies réécrites en deux branches : projet renseigné, le contrôle actuel ;
  projet nul, un contrôle sur `org_id` **réservé aux admins de
  l'organisation**, et à eux seuls. Décision de Hugo du 11/12/2026 : une
  facture hors projet n'est rattachée à aucune équipe, donc aucune équipe n'a
  de raison de la voir. Ni chargé de production, ni coordinateur.
- Les lignes existantes reçoivent leur `org_id` depuis leur projet avant que
  la contrainte `NOT NULL` ne soit posée.

Le client se choisit parmi les `clients` existants ou se crée depuis la
facture, sans quitter l'écran. **Appel de Claude**, pour ne pas bloquer Hugo
un vendredi soir.

### Lignes de facture

```sql
CREATE TABLE public.facture_lignes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facture_id  uuid NOT NULL REFERENCES public.factures(id) ON DELETE CASCADE,
  titre       text NOT NULL,
  description text,
  quantite    numeric(10,3) NOT NULL DEFAULT 1,
  unite       text,
  prix_ht     numeric(10,2) NOT NULL,
  tva_pct     numeric(5,2)  NOT NULL DEFAULT 20,
  sort_order  integer NOT NULL DEFAULT 0
);
```

### La ligne « Global »

Les ajustements de pied de devis ne sont dans aucun bloc. Ils se replient donc
en **une seule ligne nommée « Global »**, de signe libre, dont la description
énumère ses composantes. Décision de Hugo du 11/12/2026.

Quatre composantes, telles que `calcSynthese` les calcule
(`packages/shared/src/lib/cotisations.js`) :

| Composante | Base | Signe |
|---|---|---|
| Mg+Fg, marge globale et frais de gestion | CA des blocs `dans_marge` seulement | + |
| Assurance | CA total, blocs hors marge compris | + |
| Cotisations patronales facturées (`totalCharges`) | intermittents purs | + |
| Remise globale | montant fixe s'il est posé, sinon % du sous-total 2 | − |

**Les cotisations patronales sont le piège.** Elles entrent dans
`sousTotalAvecCharges` mais ne figurent dans aucun `prixVenteHT` de ligne. Les
oublier ferait une facture qui ne tombe pas juste sur un devis avec
intermittents. La facture FA202611-069 tombait juste parce qu'elle n'en
comportait aucun.

Contrôle obligatoire avant la copie vers Qonto : la somme des lignes de
facture, Global compris, doit égaler `totalHTFinal` du devis figé. Un écart
bloque la copie et s'affiche.

### Les lignes de bloc

Un bloc de catégorie du devis devient **une ligne**. Les lignes du bloc
deviennent sa description, une par ligne. C'est le format des factures que
Hugo émet déjà : sa facture FA202611-069 porte trois lignes pour un devis qui
en comptait beaucoup plus.

Contraintes venues de Qonto, à respecter dès la saisie : `titre` à 40
caractères au plus, description avec des retours à la ligne, quantité et
montants en décimal à point, TVA en taux décimal. Un compteur de caractères
sur le titre, pas une troncature silencieuse.

### Le plan de facturation

Acompte, acomptes intermédiaires et solde se définissent **dans les deux
unités, aucune maîtresse** : on saisit des euros ou un pourcentage, l'autre
champ suit. Décision de Hugo du 11/12/2026, plus tard dans la journée que la
règle du seul pourcentage qui figurait ici, et qui ne vaut plus. Son exemple :
« je veux un acompte de 10 KHT sur un devis à 17 783 € HT ».
`devis.acompte_pct` sert de valeur de départ à l'acompte.

Le reste à répartir se calcule **en euros exacts**, jamais en rejouant les
pourcentages : leur arrondi au dixième donnait 7 788,95 € là où il restait
7 783 €, et le solde préremplissait un montant que le reste affiché juste à
côté contredisait.

Le Desk affiche en permanence le reste à répartir et refuse d'émettre tant que
la somme des pourcentages dépasse 100. En dessous de 100, il l'affiche sans
bloquer : un solde peut rester à poser.

Objet de la facture : `PROJET {référence} : {titre du projet}`.

Le numéro rendu par Qonto se recolle dans `factures.numero`, le lien dans
`qonto_url`.

## 7. Le budget réel refait

### Deux vues, un sélecteur

Même données, deux axes, un sélecteur posé là où est le sélecteur de scope.

**Par poste.** Ce qui existe aujourd'hui, allégé. On y va pour vérifier le
budget.

**Par tiers.** Un tiers par ligne, qui regroupe ses postes à travers les blocs
et donne une seule facture. Colonnes : Prévu, Facturé, Écart, état de la
facture. Dépliable sur ses lignes, chacune marquée de son bloc. On y passe le
temps d'après tournage.

Le récap de pied de page disparaît : il devient cette vue, en plein écran et
complète.

L'attribution ne vit dans aucune des deux. C'est un panneau ouvert depuis un
tiers ou depuis une facture, qui montre les deux côtés.

### Le choix du tiers

Aujourd'hui une seule colonne est alimentée par deux sources, et le menu ne
propose que des sociétés : pour une ligne humaine, il faut sortir de l'écran,
aller dans Équipe, attribuer, revenir.

Un seul sélecteur, deux sections, recherche commune, création au bout. Le
régime décide seulement laquelle s'ouvre en premier. Les deux restent
accessibles sans quitter la ligne, parce qu'aucune règle automatique ne tient.

### Le « payé »

Pas de date obligatoire. Mais l'attribution répond à la question : un coût
rattaché à l'acompte devient payable le jour où l'acompte est encaissé. Le
Desk le déduit, et l'affiche à côté de la case. La case reste une case.

### Densité

Seize nombres avant la première ligne aujourd'hui, et trois de plus par ligne
technique sur treize lignes.

L'en-tête tombe à trois : Vente HT, Coûts externes, Marge brute avec ses deux
parts. La TVA se replie derrière un bouton. L'écart par ligne ne s'affiche
qu'au-delà du seuil, puisque le filtre « écart > 10 % » prouve qu'on sait
quand il intéresse. Les pastilles « Reste » des blocs disparaissent, l'en-tête
porte le chiffre une fois. Un lot vide tient en une ligne.

## 8. La page globale

Deux blocs, et ils ne lisent pas la même chose. C'est à dire explicitement.

**Contrats en cours de validation**, lus depuis les **devis** des lots
proposés. Rien n'est engagé, la colonne s'appelle donc « marge prévue ».

**Factures impayées**, lues depuis le **budget réel** et ses coûts affectés.
C'est du constaté, la colonne s'appelle « reste ».

Le retard se calcule depuis `date_echeance`, pas depuis un statut. Par défaut,
seules les impayées, comme dans le tableur de Hugo.

En tête, quatre compteurs dont deux cumulent la saison : ce que Hugo a pris,
ce que la structure a gardé.

## 9. Corriger `Compta.jsx` avant de s'en servir

La page filtre sur `en_retard`, `en_attente`, `envoyee`, `brouillon`,
`reglee`. La base n'accepte que `planifiee`, `emise`, `reglee`, `annulee`. Un
seul mot commun.

Vérifié à l'écran avec trois factures de test : le total facturé et l'encaissé
étaient justes, mais « en attente » affichait 0 € au lieu de 2 400 €, « en
retard » annonçait aucun retard sur 1 200 € échus depuis vingt jours, et seule
la facture réglée apparaissait dans la liste.

Le vocabulaire s'aligne sur la base. Rien d'autre ne marche.

Mais il n'y a rien à inventer : **`FacturesTab.jsx` porte déjà la bonne
logique**, avec son `statutMeta` et son « en retard » dérivé
(`date_echeance < aujourd'hui && statut === 'emise'`), non stocké. La
correction consiste à reprendre ces helpers, pas à écrire un second
vocabulaire à côté du premier.

## 10. Fusion CINECOM

`20261211210000_fusion_fournisseur_cinecom.sql`, écrite et testée en local sur
un doublon fabriqué. Elle garde la ligne qui porte le plus de références, puis
la plus ancienne, complète ses champs vides depuis la perdante, repointe
`devis_lines`, `matos_item_loueurs` et `matos_version_loueur_infos`, écarte les
collisions de contrainte unique au lieu de les violer, supprime la perdante, et
signale les autres doublons de nom sans y toucher. Relancée, elle ne fait rien.

**Non poussée.** Hugo la nomme quand il veut qu'elle parte.

La contrainte d'unicité sur `fournisseurs(org_id, nom)` viendra ensuite, quand
les doublons signalés seront traités.

## 11. Les deux anomalies trouvées sur l'écran réel

**Trente euros qui disparaissent.** L'en-tête dit « reste à régler 2 990,17 € »,
le récap dit « reste 2 960,17 € ». La cause est le `if (!fId) continue` de
`RecapPaiements` : la ligne Optique G-MASTER à 30,00 € n'a pas de prestataire,
elle est sautée. Corrigé par le cas 4 de `resolveTiers`.

**Un nombre qui dit une chose et son contraire.** 277,83 € s'affiche comme
« économie » à côté du coût, et comme « reste à engager » dans la barre de
budget. À 16/16 lignes confirmées, il n'y a rien à engager : c'est de l'argent
économisé. L'étiquette change.

Deux autres, mineures : « 11 lignes saisies » dans l'en-tête contre « 16
lignes · 16/16 saisies » dans le lot, deux comptes justes mais contradictoires
côte à côte ; et une marge de 100 % affichée sur un bloc dont le coût est à
zéro, où une donnée manquante se lit comme une victoire.

## 12. Qonto, plus tard

Chantier séparé, après cette refonte. Décidé le 11/12/2026.

Le MCP Qonto s'adresse à un assistant, pas à une application : chaque appel
tourne sous l'identité de la personne connectée. Le Desk passera par l'API
Business depuis une fonction Edge Supabase, clé en secret de fonction, jamais
dans le navigateur.

Ordre de valeur : `client_invoices.read` d'abord, puisque le sort des factures
émises est la colonne pour laquelle le tableur existe ; puis
`supplier_invoice.read` et `attachment.read` pour les factures fournisseurs que
Qonto collecte. Les transactions demandent `organization.read`, scope sensible
qui ouvre aussi comptes, relevés et virements : première étape sans lui.

Le rapprochement ne sera jamais automatique. Le Desk propose, Hugo confirme.

À regarder avant de coder la page globale : `cash_flow_targets`, que Qonto
propose déjà et qui recouvre une partie du travail.

## 13. Ce qui est laissé au constructeur

Le dessin fin des écrans, dans le langage visuel existant du Desk. Le choix des
composants réutilisés. La forme exacte des triggers d'invariant. La stratégie
de pagination, sachant que PostgREST tronque à 1 000 lignes sans le dire. Le
découpage des migrations, à ceci près que celle des factures hors projet reste
seule et porte son test d'étanchéité.
