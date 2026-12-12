# Sélection multiple dans le budget réel, plan d'implémentation

> **Pour les exécutants agentiques :** SOUS-SKILL REQUISE : utiliser
> superpowers:subagent-driven-development ou superpowers:executing-plans pour
> dérouler ce plan tâche par tâche. Les étapes sont des cases à cocher.

**But :** cocher un sous-ensemble arbitraire de lignes dans la vue par poste
du budget réel, puis leur appliquer d'un coup un tiers, une facture, la
validation au coût prévu ou le marquage payé.

**Architecture :** les règles (qui est écarté, ce qui est annoncé) vivent dans
un module pur `lib/selectionGroupee.js`, testé à part, sur le modèle de
`lib/rattachementFacture.js` livré à l'étape 5. L'écran n'y ajoute qu'un
ensemble de clés sélectionnées, une colonne de cases, et une barre d'actions
qui appelle les chemins d'écriture existants.

**Pile :** React 18 en `.jsx`, Vite, vitest, Supabase. Aucune migration.

**Conception :** `docs/superpowers/specs/2026-12-12-budget-reel-selection-multiple-design.md`

## Contraintes globales

- Tout en français, interface et commentaires.
- **Jamais de tiret cadratin (—) dans un texte d'interface.** Libre dans le
  code et les commentaires.
- JavaScript pur en `.jsx`. Pas de TypeScript.
- Échelle typographique à six pas : 10, 11, 12 (`text-xs`), 14 (`text-sm`),
  16 (`text-base`), 20 (`text-xl`). `eslint` refuse toute autre valeur libre
  hors 10 et 11 px.
- Le moins de clics et de mouvements possible : c'est le critère qui tranche.
- Copie sobre. Pas de superlatif.
- `npm run lint` à 0 erreur, `npm test` vert, `npm run build` vert.
- Le jeton de couleur de surface élevée est `--bg-elev`. `--bg-el` n'existe
  pas.

## Points de vigilance pour la relecture

Cinq cas que la conception implique sans que les tâches les nomment, et que
chaque tâche indiquée doit couvrir par un test :

1. **Sélection d'une seule ligne** : les phrases doivent s'accorder au
   singulier, « 1 ligne validée » et non « 1 lignes validées ». L'accord est
   construit par l'appelant, pas par `phraseResultat` : tâches 5 et 6,
   vérifié à l'écran tâche 7.
2. **Sélection entièrement écartée** (on clique Valider sur trois additifs) :
   l'écran doit dire que rien n'a été fait, jamais « 0 lignes validées ».
   Tâche 1.
3. **Un bloc replié pendant qu'une de ses lignes est cochée** : la règle « on
   n'agit jamais sur une ligne invisible » s'applique au repli comme au
   filtre. Tâche 3.
4. **Budget non modifiable** (`canEdit` faux, devis verrouillé) : aucune case,
   aucune barre, aucun chemin d'écriture atteignable. Tâche 2 et tâche 3.
5. **Une ligne de devis et un additif portant le même identifiant** : les deux
   vivent dans des tables différentes, donc l'ensemble de sélection doit les
   distinguer. Tâche 1.

---

### Tâche 1 : le module des règles

**Fichiers :**
- Créer : `packages/web/src/lib/selectionGroupee.js`
- Test : `packages/web/src/lib/selectionGroupee.test.js`

**Interfaces :**
- Consomme : `lignesARattacher(lignes, reelByLine, factures)` de
  `lib/rattachementFacture.js`.
- Produit :
  - `cleLigne(ligne) → string` : `'l:<id>'` pour une ligne de devis,
    `'a:<id>'` pour un additif. C'est la clé de l'ensemble de sélection.
  - `cibleValider(lignes, reelByLine) → { cibles, ignorees }`
  - `ciblePayer(lignes, reelByLine) → { cibles, ignorees }`
  - `cibleFacturer(lignes, reelByLine) → { cibles, ignorees }`
  - `cibleTiers(lignes, reelByLine, choix) → { cibles, ignorees }`
  - `lotsDeLaSelection(lignes, reelByLine) → Array<string|null>`
  - `totalAValider(cibles, coutPrevu) → number`, `coutPrevu` étant
    `(ligne) => number`
  - `phraseResultat(faits, ignorees, infinitif) → string`, `infinitif` étant
    le verbe employé quand il n'y a rien à faire (« valider », « rattacher »)

  `cibles` est un tableau de lignes, `ignorees` un tableau de
  `{ raison: string, nombre: number }` sans entrée à zéro.

- [ ] **Étape 1 : écrire les tests qui échouent**

```js
const L = (id, extra = {}) => ({ id, ...extra })
const A = (id, extra = {}) => ({ id, isAdditif: true, ...extra })

describe('cleLigne', () => {
  it('distingue une ligne de devis d’un additif de même identifiant', () => {
    expect(cleLigne(L('x'))).not.toBe(cleLigne(A('x')))
  })
})

describe('cibleValider', () => {
  it('ne retient que les lignes estimées', () => {
    const reel = { a: { montant_ht: 100 }, b: {} }
    const r = cibleValider([L('a'), L('b'), L('c')], reel)
    expect(r.cibles.map((l) => l.id)).toEqual(['b', 'c'])
    expect(r.ignorees).toEqual([{ raison: 'déjà validées', nombre: 1 }])
  })

  it('écarte les additifs, qui n’ont pas de prévu à confirmer', () => {
    const r = cibleValider([A('x'), L('a')], {})
    expect(r.cibles.map((l) => l.id)).toEqual(['a'])
    expect(r.ignorees).toEqual([{ raison: 'additifs', nombre: 1 }])
  })
})

describe('ciblePayer', () => {
  it('écarte les lignes sans saisie, qu’un marquage créerait à 0 €', () => {
    const reel = { a: { montant_ht: 100, paye: false } }
    const r = ciblePayer([L('a'), L('b')], reel)
    expect(r.cibles.map((l) => l.id)).toEqual(['a'])
    expect(r.ignorees).toEqual([{ raison: 'non saisies', nombre: 1 }])
  })

  it('écarte les lignes déjà payées', () => {
    const reel = { a: { montant_ht: 100, paye: true } }
    expect(ciblePayer([L('a')], reel).ignorees).toEqual([
      { raison: 'déjà payées', nombre: 1 },
    ])
  })

  it('retient un additif saisi', () => {
    const r = ciblePayer([A('x', { montant_ht: 50, paye: false })], {})
    expect(r.cibles).toHaveLength(1)
  })
})

describe('cibleTiers', () => {
  it('écarte les lignes sans saisie quand le choix est un contact', () => {
    const reel = { a: { montant_ht: 100 } }
    const r = cibleTiers([L('a'), L('b')], reel, { type: 'contact' })
    expect(r.cibles.map((l) => l.id)).toEqual(['a'])
    expect(r.ignorees).toEqual([{ raison: 'sans saisie', nombre: 1 }])
  })

  it('retient les lignes sans saisie quand le choix est un fournisseur', () => {
    const r = cibleTiers([L('a'), L('b')], {}, { type: 'fournisseur' })
    expect(r.cibles).toHaveLength(2)
    expect(r.ignorees).toEqual([])
  })
})

describe('lotsDeLaSelection', () => {
  it('rend les lots distincts, le lot absent compris', () => {
    const reel = { a: { lot_id: 'L1' }, b: { lot_id: 'L1' }, c: {} }
    expect(lotsDeLaSelection([L('a'), L('b'), L('c')], reel)).toEqual(['L1', null])
  })

  it('lit le lot d’un additif sur l’additif lui-même', () => {
    expect(lotsDeLaSelection([A('x', { lot_id: 'L2' })], {})).toEqual(['L2'])
  })
})

describe('totalAValider', () => {
  it('somme les coûts prévus des cibles', () => {
    expect(totalAValider([L('a'), L('b')], (l) => (l.id === 'a' ? 100 : 250))).toBe(350)
  })
})

describe('phraseResultat', () => {
  it('se tait sur les écartées quand il n’y en a pas', () => {
    expect(phraseResultat('7 lignes validées', [], 'valider')).toBe('7 lignes validées.')
  })

  it('nomme chaque raison, entre parenthèses', () => {
    expect(
      phraseResultat(
        '5 lignes validées',
        [
          { raison: 'déjà validées', nombre: 3 },
          { raison: 'additifs', nombre: 2 },
        ],
        'valider',
      ),
    ).toBe('5 lignes validées, 5 écartées (3 déjà validées, 2 additifs).')
  })

  it('dit que rien n’a été fait plutôt que d’annoncer zéro', () => {
    expect(
      phraseResultat('', [{ raison: 'additifs', nombre: 3 }], 'valider'),
    ).toBe('Rien à valider : 3 additifs écartés.')
  })
})
```

Le dernier cas est celui où tout a été écarté : `faits` est vide, et c'est
`infinitif` qui nomme l'action, parce que deviner « valider » à partir de
« validées » marcherait pour un verbe et pas pour le suivant.

- [ ] **Étape 2 : lancer les tests pour les voir échouer**

Lancer : `npx vitest run packages/web/src/lib/selectionGroupee.test.js`
Attendu : ÉCHEC, « Failed to resolve import "./selectionGroupee" ».

- [ ] **Étape 3 : écrire `packages/web/src/lib/selectionGroupee.js`**

Un en-tête de module qui dit pourquoi ces règles sont à part : quatre boutons
qui écartent chacun des lignes différentes dérivent en silence si chacun
décide pour soi. Une ligne « est saisie » quand elle a un `montant_ht` non
nul : pour une ligne de devis, dans `reelByLine[ligne.id]` ; pour un additif,
sur l'additif lui-même. `cibleFacturer` délègue à `lignesARattacher`, qui
porte déjà cette règle, et compte les écartées par différence.

- [ ] **Étape 4 : lancer les tests pour les voir passer**

Lancer : `npx vitest run packages/web/src/lib/selectionGroupee.test.js`
Attendu : SUCCÈS, 14 tests.

- [ ] **Étape 5 : lancer la suite entière**

Lancer : `npm test`
Attendu : tous verts, aucun fichier en échec.

- [ ] **Étape 6 : commit**

```bash
git add packages/web/src/lib/selectionGroupee.js packages/web/src/lib/selectionGroupee.test.js
git commit -m "feat(budget-reel) — les regles de la selection groupee, a part"
```

---

### Tâche 2 : la colonne de cases

**Fichiers :**
- Modifier : `packages/web/src/features/budget-reel/components/atoms.jsx`
- Modifier : `packages/web/src/features/budget-reel/components/LineRow.jsx`
- Modifier : `packages/web/src/features/budget-reel/components/AdditifRow.jsx`

**Interfaces :**
- Consomme : rien de la tâche 1.
- Produit : `LineRow` et `AdditifRow` acceptent `selectionnee` (booléen),
  `onToggleSelection` (fonction sans argument) et `selectionActive` (booléen,
  faux quand le budget n'est pas modifiable). Quand `selectionActive` est
  faux, aucune cellule de case n'est rendue.

- [ ] **Étape 1 : ajouter la colonne à `COLONNES_BLOC`**

Une septième colonne `{ cle: 'selection', label: '', align: 'center', width: 32 }`
**en première position**, et `STYLE_TABLE_BLOC.minWidth` augmenté de 32.

Le `label` est vide : la case d'en-tête de bloc vit dans l'en-tête du bloc,
pas dans celui du tableau.

- [ ] **Étape 2 : rendre la cellule dans `LineRow` et `AdditifRow`**

Une `<td>` en tête de ligne, rendue seulement si `selectionActive`, contenant
un `<input type="checkbox">` de 14 px lié à `selectionnee`, avec
`onChange={onToggleSelection}`. La zone cliquable de la cellule fait 44 px de
haut sur téléphone.

- [ ] **Étape 3 : corriger les `colSpan` des lignes de synthèse**

Tous les `colSpan={6}` des deux fichiers et de `BudgetReelTab.jsx` passent à
`7` quand `selectionActive`, et restent à `6` sinon.

- [ ] **Étape 4 : vérifier l'alignement à l'écran**

Lancer le Desk, ouvrir `/projets/33333333-3333-3333-3333-333333333333/budget`,
et relever en JavaScript la position gauche de chaque `<th>` de chaque bloc.
Attendu : les positions sont identiques d'un bloc à l'autre, comme à l'étape 5.

- [ ] **Étape 5 : lancer lint et tests**

Lancer : `npm run lint` puis `npm test`
Attendu : 0 erreur, suite verte.

- [ ] **Étape 6 : commit**

```bash
git add packages/web/src/features/budget-reel/components/
git commit -m "feat(budget-reel) — une case a cocher par ligne"
```

---

### Tâche 3 : l'état de la sélection et la case d'en-tête

**Fichiers :**
- Modifier : `packages/web/src/pages/tabs/BudgetReelTab.jsx`

**Interfaces :**
- Consomme : `cleLigne` de la tâche 1 ; les props de la tâche 2.
- Produit : dans `BudgetReelTab`, un état `selection` (un `Set` de clés), les
  fonctions `basculerLigne(ligne)`, `basculerBloc(lignesVisiblesDuBloc)`,
  `viderSelection()`, et `lignesSelectionnees` (le tableau des lignes
  visibles dont la clé est dans l'ensemble). Exposées dans `handlers`.

- [ ] **Étape 1 : poser l'état et les trois fonctions**

`selection` est un `Set` de clés, jamais de lignes : une ligne rechargée
depuis Supabase est un nouvel objet, et un `Set` d'objets perdrait la
sélection à chaque rafraîchissement.

- [ ] **Étape 2 : vider la sélection quand ce qui est visible change**

Un `useEffect` qui appelle `viderSelection()` quand `filters`, `kpiScope`,
`blocsReplies` ou la version de devis affichée changent. C'est la règle « on
n'agit jamais sur une ligne invisible » de la conception.

- [ ] **Étape 3 : la case d'en-tête de bloc**

Dans l'en-tête de chaque bloc, avant le libellé, un `<input type="checkbox">`
rendu seulement si `canEdit`. Il coche les lignes du bloc **actuellement
visibles**, additifs compris, c'est à dire `catLines` et `catAdditifs` après
filtrage, jamais `allCatLines`. Sa propriété `indeterminate` est vraie quand
une partie seulement est cochée.

- [ ] **Étape 4 : vérifier les trois comportements à l'écran**

Ouvrir le budget du projet de test et relever, en JavaScript :
1. cocher l'en-tête d'un bloc de six lignes coche six cases ;
2. activer le filtre « Non payées » vide la sélection ;
3. replier le bloc vide la sélection.

Attendu : les trois se vérifient. Le point 3 couvre le point de vigilance nº3.

- [ ] **Étape 5 : vérifier qu'un budget non modifiable n'a aucune case**

Sur un projet où `canEdit` est faux, relever le nombre de
`input[type=checkbox]` dans la vue par poste.
Attendu : zéro. Couvre le point de vigilance nº4.

- [ ] **Étape 6 : commit**

```bash
git add packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "feat(budget-reel) — la selection, et la case d en-tete de bloc"
```

---

### Tâche 4 : la barre d'actions

**Fichiers :**
- Créer : `packages/web/src/features/budget-reel/components/BarreSelection.jsx`

**Interfaces :**
- Consomme : `lotsDeLaSelection` de la tâche 1 ;
  `LIBELLE_STATUT_FACTURE` et le composant `FactureSelect` existant.
- Produit : `export default function BarreSelection({ nombre, lignes,
  reelByLine, facturesDuLot, nomDuLot, onTiers, onFacture, onValider,
  onPayer, onVider })`. Ne rend rien quand `nombre` vaut zéro.

- [ ] **Étape 1 : écrire le composant**

Une barre en position `fixed` en bas de la fenêtre, au-dessus du contenu,
avec `z-index` supérieur à celui des tableaux et une marge basse qui ne
recouvre pas la dernière ligne. À gauche, « N lignes sélectionnées » en 12 px.
À droite, quatre boutons, `Tiers`, `Facture`, `Valider`, `Payé`, puis
`Tout décocher`.

Le bouton `Facture` est désactivé quand `lotsDeLaSelection(lignes,
reelByLine).length > 1`, et affiche alors en 10 px la raison :
`sélection sur N lots`.

- [ ] **Étape 2 : Échap vide la sélection**

Un écouteur `keydown` sur `document`, retiré au démontage, qui appelle
`onVider` sur la touche `Escape`.

- [ ] **Étape 3 : vérifier à l'écran**

Cocher deux lignes de deux lots différents, et relever : la barre affiche
« 2 lignes sélectionnées », le bouton `Facture` est désactivé, la raison dit
« sélection sur 2 lots », et Échap fait disparaître la barre.

- [ ] **Étape 4 : lancer lint et tests**

Lancer : `npm run lint` puis `npm test`
Attendu : 0 erreur, suite verte.

- [ ] **Étape 5 : commit**

```bash
git add packages/web/src/features/budget-reel/components/BarreSelection.jsx packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "feat(budget-reel) — la barre d actions de la selection"
```

---

### Tâche 5 : Tiers et Facture branchés

**Fichiers :**
- Modifier : `packages/web/src/pages/tabs/BudgetReelTab.jsx`

**Interfaces :**
- Consomme : `cibleTiers`, `cibleFacturer`, `phraseResultat` de la tâche 1 ;
  `selectTiers` et `setFactureLigne`, qui existent déjà.
- Produit : `tiersGroupe(choix)` et `factureGroupe(factureId)` dans
  `handlers`, toutes deux vidant la sélection après coup.

- [ ] **Étape 1 : écrire `tiersGroupe(choix)`**

Partitionne `lignesSelectionnees` par `cibleTiers`, applique `selectTiers`
ligne à ligne sur les cibles, puis annonce par `notify.success` la
`phraseResultat` construite sur « N tiers posés ». Vide la sélection.

Au-delà de trois cibles, une confirmation `window.confirm` nommant le tiers
choisi, comme `rattacherLeGroupe` le fait déjà pour les factures.

- [ ] **Étape 2 : écrire `factureGroupe(factureId)`**

Délègue à `rattacherLeGroupe(lignesSelectionnees, factureId)`, qui porte déjà
la confirmation au-delà de trois et son propre message, puis vide la
sélection. Ne pas réécrire un second chemin d'écriture.

- [ ] **Étape 3 : vérifier à l'écran qu'aucun montant ne bouge**

Relever en SQL `(id, montant_ht, valide, paye)` de toutes les lignes du
projet de test, cocher cinq lignes, poser un tiers, puis relever à nouveau.
Attendu : seuls `fournisseur_id` ou `contact_id` changent, et le `diff` sur
les quatre colonnes est vide.

- [ ] **Étape 4 : vérifier le message des écartées**

Cocher trois lignes saisies et trois non saisies, poser une facture.
Attendu : le message dit « 3 coûts rattachés, 3 écartées (3 non saisies). »

- [ ] **Étape 5 : commit**

```bash
git add packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "feat(budget-reel) — un tiers et une facture sur la selection"
```

---

### Tâche 6 : Valider et Payé branchés

**Fichiers :**
- Modifier : `packages/web/src/pages/tabs/BudgetReelTab.jsx`

**Interfaces :**
- Consomme : `cibleValider`, `ciblePayer`, `totalAValider`, `phraseResultat`
  de la tâche 1 ; `confirmLineAtPrevu`, `saveLineReel`, `updateAdditif` et
  `refCout`, qui existent déjà.
- Produit : `validerGroupe()` et `payerGroupe()` dans `handlers`.

- [ ] **Étape 1 : écrire `validerGroupe()`**

Partitionne par `cibleValider`. Si les cibles sont vides, annonce la
`phraseResultat` et s'arrête sans rien écrire. Sinon, demande confirmation en
nommant **le nombre et la somme** :

```
Confirmer 7 lignes au coût prévu ? 4 210,00 € seront écrits.
```

Le montant passe par `fmtEur`, et la somme par `totalAValider(cibles, (l) =>
refCout(l, membreByLine[l.id]))`. Puis `confirmLineAtPrevu` ligne à ligne, et
`notify.success` de la `phraseResultat` sur « N lignes validées ». Vide la
sélection.

- [ ] **Étape 2 : écrire `payerGroupe()`**

Partitionne par `ciblePayer`. **Marque payé, ne bascule pas** : écrit
`paye: true`, jamais `paye: !paye`. Une ligne de devis passe par
`saveLineReel(id, { paye: true, montant_ht, valide, tva_rate })` en reprenant
les valeurs de l'entrée existante, comme le fait déjà `onTogglePaye` ; un
additif passe par `updateAdditif(id, { paye: true })`. Annonce la
`phraseResultat` sur « N lignes marquées payées ». Vide la sélection.

- [ ] **Étape 3 : vérifier que la confirmation nomme la bonne somme**

Cocher des lignes estimées dans deux blocs différents, cliquer `Valider`,
lire le texte de la confirmation, l'annuler, et comparer la somme annoncée au
total des coûts prévus de ces lignes relevé en SQL.
Attendu : les deux coïncident, et rien n'a été écrit après l'annulation.

- [ ] **Étape 4 : vérifier le cas entièrement écarté**

Cocher trois additifs seulement, cliquer `Valider`.
Attendu : « Rien à valider : 3 additifs écartés. », aucune écriture, aucune
fenêtre de confirmation. Couvre le point de vigilance nº2.

- [ ] **Étape 5 : vérifier qu'un marquage groupé ne crée aucune ligne à 0 €**

Cocher dix lignes dont six non saisies, cliquer `Payé`, puis compter en SQL
les lignes de budget réel du projet.
Attendu : le compte est inchangé, et le message annonce les six écartées.

- [ ] **Étape 6 : lancer la suite complète**

Lancer : `npm test` puis `npm run lint` puis `npm run build`
Attendu : suite verte, 0 erreur de lint, build vert.

- [ ] **Étape 7 : commit**

```bash
git add packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "feat(budget-reel) — valider et marquer paye sur la selection"
```

---

### Tâche 7 : la vérification d'ensemble et la documentation

**Fichiers :**
- Modifier : `docs/CHANTIER_ARGENT.md`

- [ ] **Étape 1 : vérifier le cas d'une seule ligne**

Cocher une seule ligne et déclencher chacune des quatre actions.
Attendu : « 1 ligne validée. », « 1 coût rattaché. », au singulier partout.
Couvre le point de vigilance nº1.

- [ ] **Étape 2 : rejouer le jeu de test**

Lancer : `supabase db reset` puis `npm run test:db`
Attendu : le reset passe, `test:db` sort à 0 avec 37 cas.

- [ ] **Étape 3 : vérifier qu'aucun tiret cadratin n'est entré en interface**

Lancer : `git diff main --  '*.jsx' | grep -n '^+.*—'`
Attendu : aucune ligne, ou seulement des commentaires.

- [ ] **Étape 4 : mettre à jour la section 0 du chantier**

Ajouter la sélection multiple à l'état livré, retirer la ligne « La sélection
multiple » de « ce qui reste ouvert », et consigner les décisions prises :
payé marque sans basculer, valider nomme la somme, chaque action dit ce
qu'elle a écarté.

- [ ] **Étape 5 : commit**

```bash
git add docs/CHANTIER_ARGENT.md
git commit -m "docs(argent) — la selection multiple est livree"
```
