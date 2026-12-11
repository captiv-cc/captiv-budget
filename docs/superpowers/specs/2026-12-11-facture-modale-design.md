# La modale de facture, refaite

Conception validée avec Hugo le 11/12/2026. Remplace les deux modales de
création de facture du Desk, celle d'un projet et celle hors projet.

---

## Pourquoi

Hugo a ouvert la préversion et a dit : « une usine à gaz ». Il a raison, et la
raison n'est pas le nombre de champs.

La modale demande douze groupes de champs d'un coup, tous au même poids
visuel, et surtout **elle demande à la création des choses qui n'existent
qu'après**. Le numéro Qonto, dont le champ dit lui-même « à remplir après
émission ». Le lien Qonto. La date d'envoi. Le statut. On remplit un
formulaire pour un objet qui n'est pas encore né.

Et elle sert deux moments qui n'ont rien à voir. Hugo l'a dit en une phrase :
**« planifiées = les prévisions des projets lancés, avant facturation ».**
Une prévision est une prévision de trésorerie, posée des semaines à l'avance,
en série sur un projet qui démarre. Une facture est un document qui part chez
un client, une fois, et qu'on relit avant de l'envoyer. Les deux passent
aujourd'hui par le même écran, donc cet écran demande tout, tout le temps.

La facture sera à terme émise depuis le Desk. Ce jour-là, la moitié des champs
cessent d'être des questions pour devenir des réponses.

---

## Objectifs

- Poser une prévision en quatre champs, assez vite pour le faire en série.
- Émettre en relisant, sur un écran qui montre ce qui part chez le client.
- Ne plus jamais demander ce que la machine saura.
- Préparer l'émission dans Qonto sans en dépendre pour livrer.

## Hors objectifs

- **L'appel réel à Qonto.** Chantier séparé, déjà prévu après le budget réel.
  La sortie reste le bloc « copier pour Qonto » existant.
- **La refonte de la page Comptabilité.** C'est l'étape 6 du chantier ARGENT.
  Mais la corbeille et le contrôle de statut y sont ajoutés ici : voir
  « La corbeille ». C'est une réparation, pas la refonte.
- **L'avoir.** Voir « La corbeille » plus bas : Hugo a tranché autrement.
- **Le rapprochement Qonto vers Desk.** Nommé dans les risques, pas construit.

## Anti-objectifs

Ce qui ferait de ce travail un échec même s'il marche :

- **Que le Desk et Qonto disent deux choses différentes sans que ça se voie.**
  Aujourd'hui la recopie est manuelle, donc l'écart saute aux yeux. Une
  émission automatique rend l'écart invisible. Tout ce qui est construit ici
  doit rester lisible comme « ce que le Desk croit », jamais comme une vérité.
- **Qu'une prévision ressemble à une facture.** Si les deux se confondent à
  l'écran, on a déplacé le problème au lieu de le résoudre.
- **Qu'on perde une capacité au passage.** Les quatre types restent, le
  blocage au-delà de 100 % reste, les lignes restent modifiables.

---

## Contraintes

- `packages/web` est en JS pur, en `.jsx`. Pas de TypeScript.
- Tout en français, interface et commentaires. **Jamais de tiret cadratin
  dans un texte d'interface.**
- L'échelle typographique à six pas de `src/index.css`. 44 px de haut minimum
  pour tout contrôle tactile.
- Pas de `@testing-library` dans le projet : un composant ne se teste pas
  unitairement. Toute logique qui mérite un test vit dans un module pur.
- `peutCreerHorsProjet(role)` ne rend vrai que pour `admin`, et la RLS
  l'applique. La modale hors projet n'existe que pour eux.

---

## Les approches considérées

**A. Deux portes.** Poser une prévision et émettre sont deux écrans courts,
chacun avec un seul verbe. **Retenue par Hugo.**

**B. Une modale, deux temps.** Une seule modale avec un sélecteur en haut,
qui révèle les champs d'émission quand on bascule.

**C. Ne rien découper, juste ranger.** Garder la modale unique et la diviser
en sections repliables.

C est écartée : elle traite la hauteur, pas la cause. On continuerait de
demander le numéro Qonto à la création. B tient debout, mais elle garde le
sélecteur à l'écran en permanence pour un choix qu'on ne fait presque jamais,
et elle laisse les deux jeux de champs dans le même composant, donc la même
dérive recommence. A gagne parce que les deux moments ont des fréquences
opposées : poser est fréquent et rapide, émettre est rare et attentif.

Le cas « facturer tout de suite » reste couvert dans A : on pose à 100 % et on
émet dans la foulée, ou le bouton mène directement au second écran.

---

## Écran 1 : poser une prévision

Accessible depuis l'onglet Factures d'un projet. N'existe pas hors projet,
puisqu'il n'y a ni devis ni pourcentage.

**Champs, dans cet ordre :**

| Champ | Détail |
|---|---|
| Lot | **Toujours visible**, y compris sur un projet à un seul lot |
| Type | Acompte · Acompte intermédiaire · Solde · Facture globale |
| | Les libellés se raccourcissent : « Acompte initial » devient « Acompte », « Solde final » devient « Solde ». Les clés en base ne bougent pas. |
| Montant | En euros **ou** en pourcentage du devis, les deux liés |
| Prévue le | Date. Va dans `date_emission`, voir plus bas |
| Bon de commande | Facultatif. Voir « Le bon de commande » |

**Le champ Lot ne se masque jamais**, même sur un projet mono-lot. C'est la
seule façon de créer une facture hors lot, cas que `factures.lot_id` autorise
(nullable, commenté en base « acompte avant signature ») et que l'onglet
Factures range dans un groupe dédié. Le masquer supprimerait la capacité.

**Le montant s'écrit des deux côtés.** Hugo : « je veux un acompte de 10K HT
sur un devis à 17 783 € HT ». Il tape 10 000 dans la case euros, la case
pourcentage affiche 56,2 %. Il tape 30 dans la case pourcentage, la case euros
affiche 5 334,90 €. Aucune des deux n'est maître. Des pastilles de
pourcentages courants restent accessibles d'un clic.

**Le reste à répartir s'affiche en permanence**, sous le montant : « il reste
44 % à répartir sur ce lot », en euros et en pourcentage. C'est la règle que
`lib/planFacturation.js` porte déjà et que l'écran actuel noie.

**Le solde se préremplit tout seul.** Choisir « Solde » met dans le montant ce
qui reste du devis une fois les factures vivantes déduites, les annulées
exclues. Hugo peut l'écraser. C'est la règle du moindre clic : le Desk
connaît le nombre, il ne doit pas le faire calculer.

**Le reste et le solde se calculent en euros, jamais par le pourcentage.**
`resteARepartir` arrondit chaque pourcentage au dixième. Sur le devis à
17 783 € de l'exemple, un solde calculé par 43,8 % donne 7 788,95 € au lieu de
7 783 € : six euros d'écart, et deux nombres qui se contredisent sur le même
écran, ce que ce document s'interdit. Donc `reste = total - Σ montant_ht des
vivantes`, et le pourcentage n'est plus qu'un affichage.

**Le champ pourcentage perd son plafond à 100.** Aujourd'hui il clampe à
[0, 100] alors que le champ euros ne clampe rien : taper 20 000 € sur un devis
à 17 783 € affiche 112 %, mais taper 112 % est impossible. Les deux champs
doivent se comporter pareil, puisqu'aucun n'est maître.

**Au-delà de 100 %, on affiche mais on ne bloque pas ici.** Poser une
prévision à 110 % est une erreur de saisie qu'on corrige ; c'est l'émission
qui refuse. En dessous de 100 %, rien ne s'affiche en rouge : un solde peut
rester à poser, le code le sait déjà.

**« Prévue le » va dans `date_emission`**, qui devient « la date d'émission
prévue » tant que la facture est planifiée, et « la date d'émission » une fois
émise, où le clic l'écrase. Pas de colonne neuve, donc une seule migration
dans ce chantier. Les listes affichent « prévue le » sur une planifiée et
« émission » sur les autres. *Décision de Claude.* L'alternative, une colonne
`date_prevue`, garderait la date prévue en mémoire après émission ; personne
n'a demandé à la relire.

**Le statut n'est pas un champ.** Une prévision est planifiée. Point.

---

## Écran 2 : émettre

Accessible depuis une prévision, ou directement par « Nouvelle facture ».

**Ce qu'il montre, de haut en bas :**

- Le projet, le lot et la part du devis, en une ligne de contexte.
- L'objet, prérempli `PROJET <numéro> : <nom>`, modifiable.
- Le montant, **le même bloc complet qu'à l'écran 1** quand on arrive sans
  prévision, en simple lecture quand on vient d'une prévision. Un seul
  composant de montant pour les deux écrans, pas deux.
- La TVA et le total à payer.
- **Les lignes, repliées**, résumées en « 5 lignes reprises du devis ». Un
  clic les déplie pour corriger. Hors projet, elles se saisissent à la main
  et le bloc s'ouvre déplié, puisqu'il n'y a rien à reprendre.
  Elles se dérivent du devis à l'ouverture **seulement si la facture n'en a
  aucune**, jamais par-dessus des lignes existantes : c'est le seul garde-fou
  contre la perte d'une correction à la main. Le bouton « Reprendre le
  devis » et sa confirmation restent, pour re-dériver exprès.
- Le délai de paiement, réglable, avec l'échéance calculée affichée à côté :
  « 30 jours, soit le 14/02/2027 ». L'échéance part du jour du clic, et non
  plus de `date_envoi` qui disparaît. Un délai de zéro veut dire comptant,
  avec une échéance au jour même : `dateEcheance` rend aujourd'hui `null`
  dans ce cas, à corriger.
- Le bon de commande.
- Le bouton, qui dit où ça part.

**Ce qui n'est plus demandé :** le numéro, le lien Qonto, la date d'envoi, le
statut, la date d'émission. Les quatre premiers viendront de Qonto. La date
d'émission est le jour du clic. *Décision de Claude, non contredite par Hugo.*

**Deux gardes différents vivent sur cet écran**, et il faut les deux :
`blocageDepassement` de `lib/planFacturation.js` refuse l'émission au-delà de
100 % du devis, avec une alerte qui dit le chiffre ; `emissionBloquee` de
`lib/factureLignes.js` refuse le passage en émise quand la somme des lignes,
quantité comprise, ne tombe pas sur sa base. Deux problèmes, deux messages.

**Aujourd'hui le bouton ne parle pas à Qonto.** Il enregistre la facture en
« émise » et ouvre le bloc « copier pour Qonto » déjà construit à l'étape 2.
Le libellé le dit sans mentir. Quand le chantier Qonto livrera, c'est la
destination du bouton qui change, pas l'écran.

---

## Écran 3 : modifier une facture qui existe

Le document ne parlait que de la création, et c'était un trou. `FactureModal`
sert aujourd'hui les deux, et retirer le numéro Qonto, le lien, le statut et
la date de règlement **du formulaire de création** ne doit pas les retirer du
Desk : `ChampsFacture.jsx` en est le seul écrivain de tout le front, et quatre
écrans les lisent.

La règle est donc : **on ne demande rien à la création, on le renseigne à la
modification.**

- Le crayon sur une **planifiée** rouvre l'écran 1. Rien d'autre n'a de sens :
  elle n'est pas partie.
- Le crayon sur une **émise, réglée ou annulée** ouvre l'écran 2, plus un bloc
  « chez Qonto » qui porte le numéro, le lien, le statut et la date de
  règlement. C'est là que Hugo colle le numéro tant que l'émission est
  manuelle, et c'est ce bloc qui disparaîtra le jour où Qonto le rendra.
- Le lot reste figé en modification, comme aujourd'hui.

**La page Comptabilité gagne le même contrôle de statut.** Elle n'a
aujourd'hui qu'une pastille en lecture seule, alors que la modale hors projet
est le seul endroit du Desk où le statut et la date de règlement d'une facture
hors projet se changent. Sans ça, la refonte ferait perdre le règlement d'une
facture hors projet, ce que ce document s'interdit.

---

## Le bon de commande

`projects.bon_commande` **existe déjà**, et la fiche projet l'affiche en
« BC ». Les deux écrans permettent de le renseigner, et pour une facture de
projet, l'enregistrer met à jour le projet. C'est la demande de Hugo :
« pouvoir renseigner dans cette modale le bon de commande qui mettra à jour
dans le projet ».

Une facture hors projet n'a pas de projet où le ranger. **Il faut donc une
colonne `factures.bon_commande`**, renseignée pour toutes les factures, et
une facture de projet écrit aux deux endroits. La colonne de la facture est
ce qui s'imprime ; celle du projet est la référence du dossier.

**Qui a le droit d'y toucher, décision de Hugo du 11/12/2026 : ceux qui ont
les infos du projet en écriture. Les autres voient un message d'erreur, pas un
silence.**

Aujourd'hui la base dit autre chose. Le trigger `projects_guard_admin_cols_trg`
remet l'ancienne valeur de `bon_commande` pour qui n'est ni administrateur ni
chargé de production, et son commentaire pose la règle d'origine : les autres
« éditent l'identité, le planning, les specs, jamais l'administratif ». La
policy d'update, elle, vise déjà `can_edit_outil(id,'projet_info')`. Les deux
ne disent pas la même chose, et c'est le trigger qui gagne, en silence.

**Ce qui change, et seulement ça :** `bon_commande` sort de la liste des huit
colonnes que le trigger verrouille. Les sept autres y restent, `org_id` et
`client_id` en tête : ce sont des frontières entre organisations, pas des
références de dossier. Un numéro de bon de commande n'est pas de la même
nature, et c'est ce qui rend l'ouverture étroite acceptable.

**Pourquoi le message d'erreur ne peut pas venir du trigger.** Un éditeur de
budget sans droit sur les infos du projet ne passe même pas la policy
d'update : PostgREST lui rend zéro ligne, sans erreur, et le trigger n'est
jamais atteint. Le refus doit donc se dire à l'écran : la facture enregistre
son BC, le projet n'est pas touché, et la phrase dit pourquoi. Le trigger
garde quand même sa garde, pour le cas où la policy s'élargirait un jour.

Deux migrations, donc, et pas une :

- `AAAAMMJJHHMMSS_factures_bon_commande.sql` : une colonne texte nullable sur
  `factures`. Pas de fonction, donc pas de `REVOKE` à prévoir. Reprise :
  recopier `projects.bon_commande` **sur les seules factures planifiées**. Une
  facture déjà émise peut porter un autre BC, et l'écraser réécrirait un
  document parti chez un client.
- `AAAAMMJJHHMMSS_projects_bon_commande_projet_info.sql` : retirer
  `bon_commande` du trigger, et mettre à jour le commentaire qui énonce la
  règle, sinon le prochain lecteur appliquera l'ancienne. Un test dans
  `supabase/tests/` vérifie que les sept autres colonnes restent verrouillées,
  et que celle-ci ne l'est plus. **Le fichier doit être ajouté à la liste
  codée en dur de `npm run test:db`, sinon il ne tourne jamais.**

---

## La corbeille

**Décision de Hugo : la corbeille ne touche qu'au Desk, et le dit
clairement.** Pas d'avoir, pas d'interdiction après émission.

La capacité existe déjà dans l'onglet Factures d'un projet, sans condition de
statut. Ce qui manque :

- **La même corbeille dans la page Comptabilité**, où il n'y a aujourd'hui
  qu'un crayon, et seulement pour les factures hors projet. C'est là que Hugo
  a buté. **Elle est réservée aux administrateurs**, décision de Hugo, alors
  que la RLS laisserait un chargé de production supprimer les factures de ses
  projets. L'onglet Factures d'un projet garde la sienne, inchangée.
- **Une confirmation qui dit la vérité** quand la facture porte un numéro ou
  un lien Qonto : supprimer retire le suivi dans le Desk, la facture continue
  d'exister chez Qonto et chez le client. La phrase nomme le numéro.

Pour une facture sans numéro, la confirmation reste celle d'aujourd'hui.

---

## Hors projet

Même écran 2, sans l'écran 1. Les différences, qui sont toutes des absences :

- Un client se choisit ou se crée, au lieu du lot.
- Pas de pourcentage, pas de reste à répartir, pas de blocage à 100 % : il
  n'y a pas de devis à dépasser. Le montant se saisit en euros.
- Les lignes se saisissent à la main, bloc déplié.
- Le bon de commande va sur la facture seule.

Objet, délai de paiement, TVA, bouton : identiques.

---

## Ce que la relecture a corrigé

Un constructeur qui n'avait vu ni ce projet ni cette conversation a lu ce
document. Ce qu'il a trouvé, et qui est déjà repris plus haut :

- Le document retirait le numéro Qonto du front **sans remplaçant**, alors que
  la modale en est le seul écrivain. D'où l'écran 3.
- Masquer le champ Lot supprimait la facture hors lot.
- Le solde calculé par un pourcentage arrondi au dixième se contredit en
  euros.
- Le BC du projet est annulé en silence par un trigger pour une partie des
  utilisateurs de l'onglet.
- Le garde du dépassement s'appelle `blocageDepassement`, pas
  `emissionBloquee`, qui est un autre garde. Les deux vivent sur l'écran 2.
- Le document mettait la page Comptabilité hors objectif puis lui demandait
  une corbeille.

Trois choses qu'il faut savoir avant d'écrire le plan :

- **Le jeu de test ne contient aucune facture.** `supabase/seed.sql` n'insère
  ni `factures`, ni `facture_lignes`, ni `clients`, et pose un seul lot. Rien
  de ce document ne se vérifie localement en l'état : ni le reste à répartir,
  ni le solde, ni le dépassement, ni la corbeille qui nomme un numéro, ni le
  cas hors projet. **Le seed est la première tâche du plan**, et la règle du
  dépôt veut qu'il soit produit par la règle du code, pas écrit à la main.
- **`supabase/schema_prod.sql` est en retard** sur `factures` : ni `org_id`,
  ni `client_id`, ni `project_id` nullable, ni `facture_lignes`. Lire la base
  locale ou les migrations de décembre.
- **Le périmètre est de sept fichiers, pas deux** : `FacturesTab.jsx` (1 940
  lignes, dont 530 pour la seule modale), `ChampsFacture.jsx`,
  `FactureHorsProjetModal.jsx`, `LignesFacture.jsx`, `lib/planFacturation.js`
  et son test, `Compta.jsx`, `DashboardProjetTab.jsx`.

Et deux textes à corriger, parce qu'ils disent le contraire de ce document :

- `docs/CHANTIER_ARGENT.md` écrit « se définissent par un pourcentage saisi,
  pas par un montant. Décision de Hugo du 11/12/2026 ». Hugo a tranché
  l'inverse le même jour, plus tard : les deux unités. L'en-tête de
  `lib/planFacturation.js` porte la même phrase.
- Cette refonte ne figure pas dans la liste « ce qui reste à faire » du
  chantier ARGENT, qui s'arrête à l'étape 6. Elle a besoin de sa ligne.

---

## Deux écritures silencieuses de l'écran 1

L'écran 1 ne les montre pas, mais il doit les poser, sinon deux écrans mentent :

- **`objet`**, prérempli comme à l'écran 2. Le tableau de bord du projet
  affiche `objet || type`, donc une prévision sans objet y imprimerait la clé
  brute `acompte_intermediaire`.
- **`tva_pct`**, repris de `devis.tva_rate`. `factures.montant_ttc` est une
  colonne **générée** depuis `tva_pct`, dont le défaut est 20 : sans ça, la
  prévision de trésorerie TTC est fausse dès qu'un devis est à 10 ou 0 %.

---

## Ce qui est laissé au constructeur

- Le découpage en composants. `ChampsFacture.jsx` porte aujourd'hui les champs
  communs aux deux modales ; il perd la moitié de ses champs et gagne un
  voisin pour l'écran 1. Le constructeur décide s'il le garde ou le remplace.
- La conversion euros ↔ pourcentage, le solde prérempli et le reste à
  répartir vont dans un module pur testable, à côté de
  `lib/planFacturation.js` ou dedans. Pas dans un composant.
- Les animations, s'il y en a. Rien ne l'exige.
- L'ordre exact des champs à l'intérieur d'un bloc, tant que l'ordre des
  blocs est celui écrit plus haut.

## Ce que le constructeur ne décide pas

- Les quatre types de facture, et leurs libellés raccourcis. Liste de Hugo.
- Que le bon de commande du projet suive le droit d'écriture sur les infos du
  projet, et que le refus se dise au lieu de se taire.
- Que la corbeille de la page Comptabilité soit réservée aux administrateurs.
- Que le montant s'écrive dans les deux unités.
- Que le dépassement bloque l'émission et pas la prévision.
- Que la corbeille n'agisse que sur le Desk.
- Que le numéro, le lien, la date d'envoi et le statut quittent le formulaire.

---

## Risques

**Le Desk et Qonto qui divergent.** Le plus sérieux, et il grandit le jour où
l'émission est automatique. Une facture modifiée dans Qonto ne remonte pas.
La parade n'est pas dans cette refonte : c'est `client_invoices.read`, déjà
inscrit en tête du chantier Qonto. À faire avant, ou avec, l'émission.

**Deux TVA.** `factures.tva_pct` et `facture_lignes.tva_pct` coexistent.
Aujourd'hui les lignes héritent toutes du taux du devis, donc rien ne diverge.
Le jour où une facture mélange deux taux, le total de l'en-tête et la somme
des lignes ne diront plus la même chose. Non traité ici, signalé.

**Le client doit exister chez Qonto.** `clients` porte déjà raison sociale,
SIRET, numéro de TVA et adresse de facturation, donc la matière est là. Le
rapprochement est un problème du chantier Qonto, pas de cette modale.
