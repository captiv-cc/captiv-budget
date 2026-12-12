# Budget réel : alléger la page, puis rattacher les coûts aux factures

Conception validée par Hugo le 12/12/2026, sur maquettes, après une relecture
par un constructeur frais qui a rendu 25 points.

Deux livraisons distinctes, dans cet ordre :

1. **Alléger la page du budget réel.** Aucune migration, aucune structure de
   tableau démontée.
2. **Rattacher chaque coût à une facture client.** C'est l'étape 5 du chantier
   ARGENT, et elle a besoin de la première.

---

## 1. Intention

### L'attribution

Le Desk sait ce qu'une facture rapporte. Il ignore ce qu'elle coûte. Le budget
réel liste les dépenses, les factures listent ce qui part chez le client, et les
deux listes ne se parlent pas.

La page globale qui doit remplacer le tableur de Hugo (étape 6) affiche, pour
chaque facture impayée, une colonne « reste » : ce qui lui revient une fois les
coûts déduits. **Cette colonne ne peut pas exister sans le rattachement.**

### L'allègement

Demandé par Hugo le 12/12/2026 devant sa page CHECK IN x CDISCOUNT : « il
faudrait simplifier fortement et alléger cette page pour fluidifier le
workflow ».

Une cause structurelle, une cause visuelle.

**Structurelle** : la section 7 du chantier posait « deux axes, un sélecteur ».
La vue par tiers a été ajoutée **sous** la vue par poste, affichée toujours,
sans sélecteur. La page montre deux fois les mêmes données.

**Visuelle** : trois niveaux de cartes bordées imbriquées, un badge de catégorie
répété sur chaque ligne d'un bloc qui porte déjà cette catégorie, des
placeholders gris sur les cellules vides, et une hiérarchie de couleurs qui met
le coût prévu en avant du coût réel.

---

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs.** Un coût porte la facture client qu'il concerne. Ce qui n'est
rattaché à rien se voit. Une prévision est une cible valide avant d'être émise.
La page se lit sans défiler deux fois la même information.

**Non-objectifs.** Changer un calcul de marge, refait à l'étape 4. Toucher au
suivi des factures fournisseurs. Modifier la saisie des coûts. Démonter la
structure des tableaux.

**Anti-objectifs.**

- Un rattachement invisible. Tout lien posé par la machine est affiché sur la
  ligne et modifiable.
- Une alerte qui crie sur un état normal. Des coûts non rattachés pendant un
  projet en cours sont sains.
- Deux colonnes nommées « Facture » qui parlent de deux choses.
- Un chiffre qui disparaît.
- L'interne recompté comme un coût.

---

## 3. Contraintes

De `CLAUDE.md` : jamais de tiret cadratin dans un texte d'interface ; tout en
français ; JS pur en `.jsx` ; le moins de clics possible, critère qui tranche ;
échelle typographique à six pas (10, 11, 12, 14, 16, 20 px), la règle
`no-restricted-syntax` d'eslint refuse toute autre valeur ; 44 px de haut
minimum sur téléphone ; PostgREST tronque à 1 000 lignes sans le dire ; toute
migration qui crée une fonction lui retire `EXECUTE` à `PUBLIC`.

Trois pièges déjà payés sur cet écran, du chantier ARGENT :

- **Une action de groupe ne doit jamais créer de ligne de budget réel.** Un clic
  sur « Sans tiers » en créait vingt-six au coût prévu, que `withAutoValide`
  passait en « validé ».
- **Quand un nombre est faux ici, chercher tous ses points d'affichage.** La
  cascade de marge en avait trois.
- **`budget_reel.montant_ht` est `NOT NULL DEFAULT 0`**, et l'existence de la
  ligne vaut « saisie ».

Un quatrième, trouvé par la relecture :

- **`withAutoValide` ne passe `valide: true` que si le payload porte
  `montant_ht` ou `paye: true`.** Écrire seulement `facture_id` ne confirme donc
  rien, **à condition** que le rattachement groupé ait son propre chemin
  d'écriture et ne passe pas par `setGroupe`, dont les appels existants joignent
  `montant_ht` et `paye`.

---

## 4. Approches considérées

### Pour l'attribution

**A. Depuis la facture.** Écartée par Hugo : il veut le faire dans le budget
réel, là où les coûts arrivent.

**B. Depuis le budget réel, ligne par ligne.** Retenue, avec une réserve : seule,
elle demanderait vingt-six choix sur un projet garni.

**C. B plus les paquets.** Retenue : bouton groupé sur le bloc et sur le lot,
plus un rattachement implicite quand le lot n'a qu'une facture.

### Pour le partage d'un coût entre deux factures

**Prévu puis écarté par Hugo le 12/12/2026** : « plus de partage entre deux
factures ». La table de liaison `budget_reel_affectations`, son `UNIQUE`, son
montant par rattachement et son trigger d'invariant **disparaissent**. Une
colonne `budget_reel.facture_id` les remplace.

### Pour l'allègement

**A. Refaire la page.** Écartée : l'écran vient d'être refait à l'étape 4, ses
calculs sont justes et chèrement acquis.

**B. Six mesures de structure.** Validée sur maquette, puis **réduite à deux**
après relecture : trois des six cassaient une fonction ou demandaient de
démonter les tableaux. Voir 5.1.

**C. Huit mesures visuelles.** Retenue en remplacement, sur demande de Hugo :
« trouve d'autres façons d'alléger la page, juste du design ». Aucune ne touche
à la structure.

---

## 5. Livraison 1 : alléger

### 5.1 Les deux mesures de structure

1. **Un sélecteur « Par poste / Par tiers »**, qui remplace l'empilement des
   deux vues. Mesure principale : elle retire à elle seule la moitié de la
   hauteur. Le sélecteur s'affiche **toujours**, y compris en mono-lot, à la
   différence de `LotScopeSelector` qui est rendu sous `isMultiLot`.
2. **Les lignes sans coût réel se replient** en une ligne dépliable, qui dit
   leur nombre et le total vendu.

### 5.2 Les trois mesures retirées après relecture

Écrites ici pour qu'on ne les repropose pas sans connaître leur prix.

- **Masquer la colonne Statut quand tout est confirmé.** Le `StatusToggle` est
  le **seul endroit de la vue par poste où `paye` se bascule**. Comme
  `withAutoValide` passe toute ligne saisie en `valide`, la colonne
  disparaîtrait au moment précis où commence le suivi des paiements, et « Reste
  à régler » deviendrait impilotable depuis cette page.
- **Faire remonter les totaux du bloc dans son en-tête.** `BlocFooter` affiche
  huit nombres, pas trois : vente, prévu, réel, écart en %, marge prévue, marge
  réelle, marge en % du CA, « dont X interne et Y structure », plus la pastille
  « Tout réglé ». L'anti-objectif interdit qu'un chiffre disparaisse, et
  l'en-tête porte déjà « Confirmer les N restantes » et « TERMINÉ ».
- **Un en-tête de colonnes unique par lot.** Chaque bloc est un `<table>`
  autonome, dans sa carte, avec son `minWidth` et son `overflow-x-auto`. Un
  en-tête commun n'alignerait rien sans `colgroup` partagé ou tableau unique par
  lot, donc sans refondre les cartes. En mono-lot, `LotBlocsSection` ne rend
  même pas de conteneur de lot où le poser.

### 5.3 Les huit mesures visuelles

Validées sur maquette le 12/12/2026. Conditions d'affichage et CSS : aucun
tableau démonté, aucune colonne supprimée, aucune fonction déplacée.

1. **Une carte au lieu de trois.** Les blocs perdent leur bordure et leur fond
   propres ; un filet les sépare dans la carte du lot.
2. **Le badge de catégorie disparaît de la ligne** quand il répète le nom du
   bloc. « Technique » treize fois dans « Moyens techniques ».
3. **Les placeholders « Tiers... » disparaissent.** Cellule vide.
4. **Le coût prévu passe en gris, le réel en blanc.** Aujourd'hui le prévu est
   en ambre, donc plus visible que la réponse qu'on vient chercher.
5. **L'écart tient sur la même ligne, en pourcentage seul.** L'euro exact passe
   au survol (`title`). Supprime une ligne sur deux dans la moitié du tableau.
6. **La coche de statut devient discrète** dans son état normal, et reprend sa
   couleur dès qu'il reste quelque chose à faire. Elle reste cliquable, et donc
   le « payé » reste pilotable : c'est ce qui la distingue de la mesure retirée.
7. **Les titres de bloc redeviennent du texte**, sans capitales ni couleur
   saturée. Le nombre de lignes passe à côté du titre.
8. **Le pied de bloc perd son gras et ses capitales, garde ses huit nombres.**

### 5.4 Au passage, une mesure de performance

`computeKpis` est appelé par lot **dans le corps du render**, hors `useMemo`, en
plus de `globalKpis` et `displayedKpis` ; `lignesParTiers` et `grouperParTiers`
se recalculent sur tout `reel`. Chaque clic relance l'ensemble. À mémoriser dans
cette livraison : c'est de l'allègement aussi, et la livraison 2 ajoutera un
parcours par lot et par render.

---

## 6. Livraison 2 : rattacher

### 6.1 La donnée

Une colonne sur `budget_reel` :

```sql
ALTER TABLE public.budget_reel
  ADD COLUMN facture_id uuid REFERENCES public.factures(id) ON DELETE SET NULL;
CREATE INDEX budget_reel_facture_id_idx ON public.budget_reel (facture_id);
```

Migration `20261213090000_budget_reel_facture_id.sql`. **Non poussée sans que
Hugo la nomme dans son message**, selon `CLAUDE.md`.

`SET NULL` et non `CASCADE` : supprimer une facture du Desk ne doit pas effacer
la dépense, seulement son rattachement.

Aucune fonction créée, donc aucun `REVOKE ... FROM PUBLIC`, et
`supabase/tests/securite.sql` n'a pas à bouger. `budget_reel` et `factures`
passent tous deux par `can_read_outil(project_id, 'budget')` : qui lit l'un lit
l'autre.

### 6.2 Le menu

Il propose les factures du lot de la ligne, non annulées, avec leur état :
**émise**, **prévue**, ou **réglée**, plus une entrée « Aucune ».

Les lignes **sans lot** (additifs orphelins, `lot_id IS NULL`) se voient
proposer les factures du projet **sans lot**, que `factures.lot_id` autorise
explicitement et dont le seed porte un exemple. Symétrie, pas de cul-de-sac.

Un lot sans aucune facture ni prévision n'affiche pas de menu, mais la mention
« aucune facture sur ce lot ».

**Les prévisions sont des cibles.** C'est la réponse au cas soulevé par Hugo :
les coûts arrivent pendant le tournage, le solde ne sera facturé qu'à la
livraison. Poser la prévision crée la cible. Et comme émettre une prévision ne
crée pas une facture mais change le statut de la même ligne, **le rattachement
suit sans rien refaire**.

### 6.3 Le rattachement groupé

Un bouton sur l'en-tête du bloc et un sur l'en-tête du lot : « Rattacher les N à
▾ ». N ne compte que les lignes **saisies et non encore rattachées**.

Il ne crée jamais de ligne, ne modifie jamais un montant, ne confirme jamais une
ligne. Son chemin d'écriture lui est propre et ne passe pas par `setGroupe`.

### 6.4 Le rattachement implicite d'un lot à facture unique

**Appel de Claude, pas décision de Hugo.**

C'est une **règle de calcul, pas une écriture**. Rien ne s'écrit tant que
personne ne choisit. Quand le lot d'une ligne n'a qu'une seule facture non
annulée, la ligne est considérée comme rattachée à elle, le lien est affiché en
gris avec la mention « seule facture du lot », et un clic l'écrit explicitement.

La règle vit dans **une fonction pure unique**, partagée par la page Budget réel
et la page Factures. C'est la seule façon d'éviter que les deux écrans divergent,
piège nº2 de la section 3.

Une ligne **non saisie** n'a pas de ligne `budget_reel`, donc pas de coût, donc
rien à rattacher. Le rattachement ne concerne que les lignes saisies.

### 6.5 Ce qui n'est rattaché à rien

Affiché dans la barre d'engagement, à côté de « Reste à régler », avec sa somme,
et **suivant le scope de lot** comme ses deux voisins.

**En neutre, pas en ambre.** Des coûts non rattachés sur un projet en cours sont
un état sain ; une pastille ambre crierait pendant tout le projet.

**Un coût non rattaché ne fausse rien.** Il appartient toujours à son lot, donc
la marge du lot et du projet restent justes. Seule la répartition entre les
factures d'un même lot devient incalculable.

### 6.6 Les noms, sur un écran où « facture » est déjà pris trois fois

- Vue par poste, la nouvelle colonne : **« Facture client »**.
- Vue par tiers, la colonne de montant `Facturé` : inchangée.
- Vue par tiers, le cycle attendue → reçue → payée, aujourd'hui `Facture` :
  renommé **« Facture reçue »**.

Ce renommage appartient à la **livraison 2**, pas à la livraison 1 : renommer au
nom d'une colonne qui n'existe pas encore n'aurait pas de sens.

### 6.7 La vue par tiers n'est pas un lieu de rattachement

`grouperParTiers` réunit un tiers **tous lots confondus**, donc un groupe
chevauche plusieurs lots, donc plusieurs jeux de factures. Dans cette livraison,
la vue par tiers n'affiche ni ne modifie le rattachement. À rouvrir si Hugo le
demande.

### 6.8 Côté factures

Sur la page Factures du projet, chaque facture porte ce qu'elle a coûté et ce
qui reste :

```
Acompte 40 %   12 000,00 € HT   Coûts rattachés 8 400,00 €    Reste  3 600,00 €
Solde          13 416,77 € HT   Coûts rattachés 15 200,00 €   Reste -1 783,23 €
```

**Les « coûts rattachés » excluent l'interne.** Appel de Claude, par cohérence
avec la décision structurante de l'étape 4 : l'interne est un bénéfice, pas un
coût. La part interne s'affiche à côté, « dont X interne », comme partout
ailleurs sur cet écran.

**Le dépassement s'affiche en rouge et ne bloque rien.** C'est le signal que
Hugo veut pour arbitrer entre acompte et solde.

`FacturesTab` lit aujourd'hui `factures` **sans pagination** et ne lit pas
`budget_reel`. Elle ne doit pas se mettre à lire toutes les lignes de budget
réel pour trois nombres par facture : l'agrégat se fait **côté serveur**, et la
lecture de `factures` passe par `lireToutesLesPages` au passage.

### 6.9 Les cas limites, et ce qu'on affiche

- **Facture d'un autre lot que la ligne.** Rien ne l'empêche :
  `FactureModal.jsx` écrit `lot_id` à chaque enregistrement, donc déplacer une
  facture laisse derrière elle des rattachements dont le lot ne correspond plus.
  Pas de trigger de cohérence, qui serait lourd : la ligne affiche le nom de la
  facture avec la mention « hors lot », et la page Factures continue de la
  compter. La vérité est le rattachement.
- **Facture illisible.** Depuis `20261212110000`, `factures_scoped_read` a une
  branche sans projet réservée aux admins de l'organisation. PostgREST rend zéro
  ligne sans erreur. La cellule affiche « facture non visible », jamais un vide
  qui ressemblerait à « Aucune ».
- **Lots archivés.** `activeLots` les filtre dans le budget réel, alors que
  `lotById` les garde dans Factures. Un coût de lot archivé n'est ni rattachable
  ni détachable ; sa facture affiche quand même ses coûts rattachés. Consigné,
  pas traité.

---

## 7. Le jeu de test

`supabase/seed.sql` monte six factures dans les quatre statuts, dont une hors
lot, mais **zéro ligne de `budget_reel`**. L'écran qu'on réécrit est vide sur la
pile locale, et aucun chemin nouveau n'est jouable.

Le seed est étendu dans la livraison 1, **produit par la règle du code et non
écrit à la main en face d'elle**, selon la règle du projet. Il doit couvrir : un
lot à plusieurs factures, un lot à facture unique (pour le rattachement
implicite), un lot sans facture, une ligne sans lot, des lignes de régime
Interne, et des lignes sans coût réel (pour le repli).

---

## 8. Laissé au constructeur

- Le découpage des composants. `BudgetReelTab.jsx` fait 1 820 lignes ; le
  sélecteur de vue et le repli sont l'occasion d'en sortir ce qui s'extrait
  proprement, sans refonte.
- La mécanique du menu (composant maison ou `select` natif), aux 44 px près sur
  téléphone.
- Si le choix de vue se mémorise entre deux visites, et où.
- La forme exacte du repli des lignes sans coût.
- Le placement de la colonne « Facture client » dans la grille. **Attention à la
  largeur, pas à la hauteur** : le tableau d'un bloc cumule déjà 576 px de
  `minWidth` dans un `overflow-x-auto`. Une colonne de plus se paie en
  défilement horizontal, et le repli des lignes ne réduit pas la largeur. Sur
  téléphone, la faire passer sous la ligne plutôt qu'à côté.

---

## 9. Ce qui reste ouvert

- **Le format exact de la colonne « reste »** sera figé à l'étape 6, qui la
  consomme. Ici on l'affiche, on ne la met pas en page.
- **Les factures hors projet n'ont pas de budget réel**, donc pas de coûts
  rattachés. Leur « reste » vaut leur montant. À confirmer à l'étape 6.
- **Le « payé » déductible.** Le chantier §7 promettait qu'un coût rattaché à
  l'acompte devienne payable le jour où l'acompte est encaissé, affiché à côté
  de la case. **Reporté à l'étape 6** par appel de Claude, avec la page globale
  qui le consomme.

---

## 10. Risque connu, traité depuis

**Déplacer le budget vers un devis plus récent cassait le lien des coûts**, et
avec un `facture_id` dessus, ces lignes auraient été comptées dans les coûts
d'une facture sans être visibles nulle part : l'anti-objectif du rattachement
invisible, par un chemin que ce chantier n'a pas créé mais qu'il aurait
aggravé.

**Corrigé le 12/12/2026, avant de commencer cette livraison.**
`devis_lines.source_line_id` (migration `20261212210000`, poussée en
production) garde la filiation que la duplication jetait, et
`lib/budgetReelFiliation.js` dresse le plan de ré-affectation. Mesuré par le
vrai chemin de l'app : 24 coûts sur 24 suivent le déplacement, contre 0 avant.

Il reste une limite assumée : **les devis dupliqués avant cette migration
n'ont pas de filiation**, donc leurs coûts ne suivront pas un déplacement. La
confirmation l'annonce avant de demander l'accord, avec leur nombre et leur
montant. Une ligne de budget réel dans ce cas reste rattachée à son ancienne
ligne de devis ; si elle porte en plus un `facture_id`, elle comptera dans les
coûts de sa facture sans s'afficher dans le budget réel. **C'est le seul
chemin par lequel l'anti-objectif subsiste**, et il se referme à mesure que
les devis se redupliquent.

---

## 11. Les appels de Claude

Décisions prises sans Hugo, à vérifier en lisant :

1. Les « coûts rattachés » **excluent l'interne** (6.8).
2. Le « payé déductible » **part à l'étape 6** (9).
3. Le rattachement implicite d'un lot à facture unique est **une règle de
   calcul, pas une écriture**, dans une fonction pure partagée (6.4).
4. Le menu propose aussi les factures **réglées**, avec leur propre étiquette
   (6.2).
5. Les lignes **sans lot** se voient proposer les factures sans lot (6.2).
6. La **vue par tiers** n'affiche ni ne modifie le rattachement (6.7).
7. Un rattachement **vers un autre lot** s'affiche et se compte, sans trigger de
   cohérence (6.9).
8. Le repli de la mesure 2 vise les lignes **sans coût réel**, pas les lignes de
   régime Interne, dont la part de marge doit rester visible (5.1).
9. Le sélecteur de vue s'affiche **toujours**, même en mono-lot (5.1).
10. Le total non rattaché **suit le scope** de lot (6.5).
11. La mémoïsation de `computeKpis` entre dans la **livraison 1** (5.4).
12. L'agrégat des coûts par facture se fait **côté serveur** (6.8).
