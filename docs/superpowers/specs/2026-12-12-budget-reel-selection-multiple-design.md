# Sélection multiple dans le budget réel

**Conception courte, 12/12/2026. Approuvée par Hugo le 12/12/2026.**

## Pourquoi

La vue par poste du budget réel pose quatre choses sur chaque ligne : un
tiers, une facture client, le passage de estimé à validé, et le passage à
payé. Chacune coûte un menu à ouvrir et un clic. Sur un bloc de vingt-neuf
lignes, c'est vingt-neuf fois le même geste.

Trois raccourcis existent déjà, et ils sont tous attachés à un bloc ou à un
lot : « appliquer à tout le bloc » dans le menu de tiers, « Confirmer les N
restantes » sur l'en-tête de bloc, et le rattachement de facture sur
l'en-tête de bloc et de lot. Aucun ne permet de choisir **lesquelles**.

C'est ce que Hugo a demandé le 12/12/2026 en voyant l'écran : cocher des
lignes, puis leur appliquer d'un coup un statut, une facture ou un tiers.

## Objectifs

- Choisir un sous-ensemble arbitraire de lignes, dans un bloc ou à travers
  plusieurs blocs d'un même écran.
- Leur appliquer d'un coup : un tiers, une facture, la validation au coût
  prévu, le marquage payé.
- Ne jamais écrire sur une ligne que l'utilisateur ne voit pas.
- Dire ce qui a été fait et ce qui a été écarté, à chaque fois.

## Non-objectifs

- La vue par tiers n'est pas un lieu de sélection. `grouperParTiers` réunit
  un tiers tous lots confondus, donc une sélection y chevaucherait plusieurs
  jeux de factures. Décidé à l'étape 5, inchangé.
- Pas de dé-marquage groupé (repasser des lignes en non payées). Le geste
  par ligne reste. Si le besoin apparaît, il se posera à ce moment-là.
- Les boutons de bloc et de lot restent. Ils coûtent un clic là où la
  sélection en coûterait dix.

## Anti-objectifs

Ce qui ferait échouer le travail même s'il fonctionne :

- Une action groupée qui écrit sur des lignes sorties de l'écran par un
  filtre.
- Une action qui ignore des lignes en silence. Un additif ne se valide pas,
  une ligne non saisie ne se rattache pas : si l'écran n'en dit rien,
  l'utilisateur croit avoir traité vingt-quatre lignes alors qu'il en a
  traité dix-huit.
- Une colonne de cases qui casse l'alignement des six colonnes actuelles,
  obtenu à l'étape 5.

## Contraintes

Règles du projet : français partout, jamais de tiret cadratin dans un texte
d'interface, JavaScript en `.jsx`, le moins de clics possible, échelle
typographique à six pas, 44 px de haut pour un contrôle tactile.

Trois contraintes trouvées dans le code :

- **Un additif ne se valide pas.** `AdditifRow` passe `onConfirmAtPrevu={null}` :
  un additif n'a pas de prévu à confirmer, il est son propre montant.
- **Une sélection sur deux lots ne peut pas recevoir de facture.** Les
  factures proposées sont celles du lot (`facturesRattachables`). Deux lots,
  aucune facture commune.
- **Une ligne sans saisie se comporte à part.** `selectTiers` écrit sur la
  ligne de devis quand il n'y a pas d'entrée, mais un choix de type
  `contact` ne fait rien du tout. Et `lignesARattacher` exclut déjà les
  lignes sans montant.

## Approches considérées

**Cases à cocher et barre d'actions.** Une colonne de cases à gauche, une
case par en-tête de bloc, une barre qui apparaît en bas. Coût : une colonne
de plus dans un tableau déjà à 851 px de large minimum.

**Agir sur ce qui est filtré, sans cases.** La barre de filtres compte déjà
« Non payées 24 » ; on y ajoute les actions. Zéro clic pour sélectionner,
zéro colonne. Mais on ne peut en écarter aucune, ce qui est précisément ce
que Hugo a demandé.

**Clic et shift-clic sur les lignes.** Pas de colonne, mais chaque ligne est
déjà pleine de contrôles, et un geste invisible ne se découvre pas.
Écartée.

**Retenue : la première, avec la force de la deuxième dedans.** La case
d'en-tête de bloc ne coche que les lignes **visibles**, filtres compris.
Filtrer « Non payées » puis cocher l'en-tête donne les vingt-quatre en un
clic, et on peut en décocher une.

## Ce que Hugo voit

Une colonne de cases à gauche de chaque ligne, dans la vue par poste
seulement, et seulement quand le budget est modifiable. Les additifs ont
leur case comme les autres.

Une case dans l'en-tête de chaque bloc. Elle coche les lignes de ce bloc
actuellement visibles. Elle est à moitié remplie quand une partie seulement
est cochée.

Dès qu'une ligne est cochée, une barre apparaît en bas de l'écran :

```
  6 lignes sélectionnées        Tiers   Facture   Valider   Payé    Tout décocher
```

Chaque bouton ouvre le même menu que son équivalent par ligne. Échap vide la
sélection.

## Les règles

**On n'agit jamais sur une ligne invisible.** Changer un filtre, changer de
lot, replier un bloc ou changer de version de devis vide la sélection.

**Chaque action dit ce qu'elle a fait et ce qu'elle a écarté.** Jamais un
simple « 24 lignes traitées » quand six ont été sautées. Par exemple :
« 18 coûts rattachés, 6 lignes non saisies ignorées. »

**Payé marque payé, ne bascule pas.** Une sélection mélangée devient toute
payée. Basculer ligne à ligne reste possible par la pastille.

**Valider ne touche que les lignes estimées** de la sélection, et confirme
chacune à son coût prévu, exactement comme le bouton de bloc. Les lignes
déjà validées et les additifs sont écartés, et la barre le dit.

**Valider demande confirmation en nommant le total.** Le bouton de bloc
annonce aujourd'hui « Confirmer 7 lignes au coût prévu ? ». Une sélection
arbitraire traverse les blocs, donc la confirmation nomme aussi la somme qui
va être écrite : c'est de l'argent, et le nombre de lignes ne le dit pas.

**Facture se désactive sur deux lots**, en donnant la raison plutôt qu'en
restant muet.

**Tiers s'applique ligne à ligne**, par `selectTiers`, qui sait déjà traiter
une ligne sans saisie. Un choix de type contact sur une ligne sans saisie ne
fait rien : ces lignes-là comptent dans ce qui est écarté.

## Ce qui est laissé au constructeur

- Où vit l'état de la sélection, et sous quelle forme.
- Le dessin exact de la barre, pourvu qu'elle ne couvre pas la dernière
  ligne du tableau.
- La largeur de la colonne de cases, pourvu que les six colonnes actuelles
  restent alignées d'un bloc à l'autre.
- Si les quatre actions groupées passent par un module testable à part, sur
  le modèle de `rattachementFacture.js`. Recommandé : les règles de ce
  document (qui est écarté, ce qui est annoncé) sont exactement le genre de
  chose qui dérive entre quatre boutons.
