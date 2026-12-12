# Budget réel allégé : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Alléger la page du budget réel sans démonter la structure de ses tableaux ni déplacer une seule fonction.

**Architecture:** Les règles d'affichage sortent en modules purs testables dans `lib/`, parce que `packages/web` n'a pas `@testing-library` et que les composants ne se testent pas unitairement. Les composants ne gardent que le rendu. Le sélecteur de vue est un état local de `BudgetReelTab`, et le repli des lignes sans coût un état par bloc.

**Tech Stack:** React 18, Vite, JS pur en `.jsx`, vitest, Supabase.

**Spec:** `docs/superpowers/specs/2026-12-12-budget-reel-allege-attribution-design.md`, sections 5 et 7.

## Global Constraints

Copiées de `CLAUDE.md` et de la section 3 de la spec. Elles s'appliquent à chaque tâche.

- **Jamais de tiret cadratin (—) dans un texte d'interface.** Libre dans le code et les commentaires.
- Tout s'écrit en français, interface comme commentaires.
- JS pur en `.jsx`. Ne pas introduire TypeScript.
- Échelle typographique à six pas : 10, 11, 12, 14, 16, 20 px. La règle `no-restricted-syntax` d'`eslint.config.js` refuse toute autre valeur libre que 10 et 11 px.
- 44 px de haut minimum pour tout contrôle tactile sur téléphone. `index.css` l'impose déjà sous 768 px en pointeur grossier pour `button`, `select`, `input`, `textarea`.
- **Aucune migration dans cette livraison.**
- **Aucune action de l'écran ne doit créer une ligne de `budget_reel`.** `montant_ht` est `NOT NULL DEFAULT 0` et l'existence de la ligne vaut « saisie ».
- **`withAutoValide` ne passe `valide: true` que si le payload porte `montant_ht` ou `paye: true`.** Aucune tâche de ce plan n'écrit en base.
- Le seed doit être produit par la règle du code, jamais écrit à la main en face d'elle.
- `npm run lint` et `npm run build` depuis `packages/web`, `npm test` depuis la racine. La CI fait les trois.

## Review Focus

Les cinq cas que la spec implique, qu'aucun test de tâche n'exerce de lui-même, et qui mordraient en production. Chacun reçoit son test dans la tâche qui porte le code.

1. **Un bloc entièrement en régime « Interne »** : le badge ne doit jamais disparaître, sinon la part de marge qui revient à Hugo devient invisible sur la ligne. Test en tâche 2.
2. **Un bloc dont toutes les lignes sont sans coût réel** : le repli ne doit pas vider le bloc au point qu'il paraisse vide. Test en tâche 2.
3. **Un projet mono-lot** : le sélecteur de vue doit s'afficher alors que `LotScopeSelector` ne l'est que sous `isMultiLot`, et `LotBlocsSection` ne rend alors aucun conteneur de lot. Test à l'écran en tâche 3.
4. **Une ligne sans saisie de budget réel** : elle n'a pas de ligne `budget_reel`, donc pas de coût réel. Elle ne doit pas être comptée comme « sans coût réel » et repliée, sinon les lignes qui restent à saisir disparaissent. Test en tâche 2.
5. **Un additif hors devis** : `AdditifRow` porte un `<td>` tiers en `colSpan={2}`. Toute règle qui change le nombre de colonnes casse son alignement. Aucune tâche ne change le nombre de colonnes ; vérification à l'écran en tâche 5.

---

## File Structure

| Fichier | Responsabilité |
|---|---|
| `lib/budgetReelAffichage.js` *(créer)* | Les règles d'affichage pures : quel régime montrer, quelles lignes replier. |
| `lib/budgetReelAffichage.test.js` *(créer)* | Ses tests. |
| `pages/tabs/BudgetReelTab.jsx` *(modifier)* | L'état du sélecteur de vue, la mémoïsation des KPI. |
| `features/budget-reel/components/VueSelector.jsx` *(créer)* | Le sélecteur « Par poste / Par tiers ». |
| `features/budget-reel/components/LineRow.jsx` *(modifier)* | Badge de régime conditionnel, hiérarchie prévu/réel, écart sur une ligne, coche discrète. |
| `features/budget-reel/components/BlocFooter.jsx` *(modifier)* | Perd gras et capitales, garde ses huit nombres. |
| `features/budget-reel/components/TiersSelect.jsx` *(modifier)* | Le placeholder disparaît. |
| `features/budget-reel/components/atoms.jsx` *(modifier)* | `StatusToggle` discret dans son état normal. |
| `supabase/seed.sql` *(modifier)* | Des lignes de budget réel, qu'il n'a pas. |

---

## Task 1 : le jeu de test

Sans lui, rien de ce plan n'est vérifiable à l'écran : `seed.sql` monte six factures mais **zéro ligne de `budget_reel`**.

**Files:**
- Modify: `supabase/seed.sql`

**Interfaces:**
- Produces: une pile locale où les tâches 2 à 6 se vérifient à l'écran.

- [ ] **Step 1: Lire la façon dont le seed produit déjà ses lignes de devis**

Lire `supabase/seed.sql` en entier. Les lignes de `budget_reel` doivent être produites par la même règle que le code : un `INSERT ... SELECT` depuis `devis_lines`, jamais une liste de valeurs écrite à la main.

- [ ] **Step 2: Ajouter les lignes de budget réel**

Sur le projet `33333333-3333-3333-3333-333333333333`, couvrir exactement ces six cas, qui sont ceux que les tâches suivantes exercent :

| Cas | Pourquoi |
|---|---|
| Un bloc où toutes les lignes ont un coût réel | le cas courant |
| Un bloc où 4 lignes sur 13 ont un coût réel nul | le repli de la tâche 4 |
| Un bloc entièrement en régime `Interne` | le badge qui ne doit pas disparaître |
| Un bloc mêlant `Interne` et un autre régime | le badge qui doit rester |
| Un bloc dont toutes les lignes sont sans coût réel | le repli qui ne doit pas vider le bloc |
| Des lignes de devis sans ligne de `budget_reel` | « non saisie » n'est pas « sans coût » |

- [ ] **Step 3: Rejouer la base et compter**

Run: `/opt/homebrew/bin/supabase db reset`
Puis: `docker exec supabase_db_captiv-budget psql -U postgres -d postgres -tAc "SELECT count(*) FROM budget_reel;"`
Expected: un entier non nul.

- [ ] **Step 4: Vérifier `npm run test:db`**

Run: `npm run test:db`
Expected: 32 cas OK, 0 échec. Le seed ne doit casser aucun test de sécurité.

- [ ] **Step 5: Commit**

```bash
git add supabase/seed.sql
git commit -m "test(seed) — des couts reels, que l ecran n avait jamais eus"
```

---

## Task 2 : les règles d'affichage, en module pur

**Files:**
- Create: `packages/web/src/lib/budgetReelAffichage.js`
- Create: `packages/web/src/lib/budgetReelAffichage.test.js`

**Interfaces:**
- Consumes: `estCoutExterne(regime)` de `lib/budgetReelTotaux.js`.
- Produces:
  - `afficherRegime(ligne, lignesDuBloc) → boolean`
  - `partagerLesLignes(lignes, reelByLine) → { visibles: [], repliees: [] }`

**Pourquoi pas de total vendu ici.** La vente d'une ligne n'est pas une colonne de `devis_lines` : elle se calcule, et le code l'obtient partout par `calc.prixVenteHT + calc.chargesFacturees` (`BudgetReelTab.jsx:1358` et `:1502`). Un module pur qui la recalculerait autrement créerait un second chiffre divergent, ce que le piège « un nombre a plusieurs points d'affichage » interdit. Le total des repliées se calcule dans le composant, avec cette formule-là.

- [ ] **Step 1: Écrire les tests de `afficherRegime`**

```js
describe('afficherRegime', () => {
  it("montre toujours le regime Interne, qui change le calcul de la marge", () => {
    const bloc = [{ regime: 'Interne' }, { regime: 'Interne' }]
    expect(afficherRegime({ regime: 'Interne' }, bloc)).toBe(true)
  })

  it('masque un regime identique sur tout le bloc', () => {
    const bloc = [{ regime: 'Technique' }, { regime: 'Technique' }]
    expect(afficherRegime({ regime: 'Technique' }, bloc)).toBe(false)
  })

  it('montre un regime des que le bloc en melange deux', () => {
    const bloc = [{ regime: 'Interne' }, { regime: 'Externe' }]
    expect(afficherRegime({ regime: 'Externe' }, bloc)).toBe(true)
  })

  it('ne montre rien quand la ligne n a pas de regime', () => {
    expect(afficherRegime({}, [{}, {}])).toBe(false)
  })

  it('montre le regime d un bloc d une seule ligne qui est Interne', () => {
    expect(afficherRegime({ regime: 'Interne' }, [{ regime: 'Interne' }])).toBe(true)
  })
})
```

- [ ] **Step 2: Écrire les tests de `partagerLesLignes`**

`reelByLine` est indexé sur `devis_line_id` ; une ligne absente de cet index n'a **pas de saisie**, et n'est donc jamais repliée.

```js
describe('partagerLesLignes', () => {
  const l = (id) => ({ id })

  it('replie les lignes saisies dont le cout reel est nul', () => {
    const r = partagerLesLignes([l('a'), l('b')],
      { a: { montant_ht: 0 }, b: { montant_ht: 253.59 } })
    expect(r.repliees.map((x) => x.id)).toEqual(['a'])
    expect(r.visibles.map((x) => x.id)).toEqual(['b'])
  })

  it("ne replie jamais une ligne sans saisie, qui reste a faire", () => {
    const r = partagerLesLignes([l('a')], {})
    expect(r.repliees).toEqual([])
    expect(r.visibles.map((x) => x.id)).toEqual(['a'])
  })

  it('ne replie rien quand le bloc entier est sans cout', () => {
    const r = partagerLesLignes([l('a'), l('b')],
      { a: { montant_ht: 0 }, b: { montant_ht: 0 } })
    expect(r.repliees).toEqual([])
    expect(r.visibles.length).toBe(2)
  })

  it('traite un montant absent comme une absence de saisie', () => {
    const r = partagerLesLignes([l('a'), l('b')],
      { a: { montant_ht: null }, b: { montant_ht: 253.59 } })
    expect(r.repliees).toEqual([])
  })

  it('rend des listes vides sans entree', () => {
    expect(partagerLesLignes([], {})).toEqual({ visibles: [], repliees: [] })
  })
})
```

Le troisième cas est la règle qui compte : replier un bloc entier le ferait paraître vide, donc on ne replie rien quand il ne resterait aucune ligne visible.

- [ ] **Step 3: Lancer les tests pour les voir échouer**

Run: `npx vitest run src/lib/budgetReelAffichage.test.js`
Expected: FAIL, « afficherRegime is not defined » et « partagerLesLignes is not defined ».

- [ ] **Step 4: Implémenter les deux fonctions dans `lib/budgetReelAffichage.js`**

`afficherRegime(ligne, lignesDuBloc)` : vrai si le régime vaut `'Interne'`, ou si le bloc porte au moins deux régimes distincts. Faux sinon, et faux sans régime.

`partagerLesLignes(lignes, reelByLine)` : partage en `visibles` et `repliees`. Une ligne va dans `repliees` seulement si `reelByLine[ligne.id]` existe et que son `montant_ht` vaut exactement zéro ; un `montant_ht` nul ou absent n'est pas une saisie à zéro. Si `visibles` finirait vide, tout repasse dans `visibles` et `repliees` reste vide.

- [ ] **Step 5: Lancer les tests pour les voir passer**

Run: `npx vitest run src/lib/budgetReelAffichage.test.js`
Expected: PASS, 10 tests.

- [ ] **Step 6: Commit**

```bash
git add packages/web/src/lib/budgetReelAffichage.js packages/web/src/lib/budgetReelAffichage.test.js
git commit -m "feat(budget-reel) — les regles d affichage sortent en module pur"
```

---

## Task 3 : le sélecteur « Par poste / Par tiers »

La mesure qui retire à elle seule la moitié de la hauteur : `VueParTiers` est aujourd'hui rendue **toujours**, sous la vue par poste, sans sélecteur.

**Files:**
- Create: `packages/web/src/features/budget-reel/components/VueSelector.jsx`
- Modify: `packages/web/src/pages/tabs/BudgetReelTab.jsx` (l'état, le rendu conditionnel ligne ~1281)

**Interfaces:**
- Produces: `<VueSelector vue={'poste'|'tiers'} onChange={(v) => void} />`

- [ ] **Step 1: Écrire `VueSelector.jsx`**

Deux onglets, « Par poste » et « Par tiers », sur le modèle visuel de `LotScopeSelector`. 44 px de haut sur téléphone, text-xs (12 px).

- [ ] **Step 2: Poser l'état dans `BudgetReelTab.jsx`**

`const [vue, setVue] = useState('poste')`. Le sélecteur se rend **toujours**, à côté du sélecteur de scope, y compris quand `isMultiLot` est faux : c'est le cas de la majorité des projets, et `LotScopeSelector` n'est rendu que sous `isMultiLot`.

- [ ] **Step 3: Rendre les deux vues exclusives**

La vue par poste (les sections de lot et leurs blocs) ne se rend que si `vue === 'poste'`. `<VueParTiers>` ne se rend que si `vue === 'tiers'`.

- [ ] **Step 4: Vérifier à l'écran**

Lancer l'app, ouvrir `/projets/33333333-3333-3333-3333-333333333333/budget`. Vérifier : les deux vues ne s'affichent jamais ensemble ; le sélecteur est présent sur un projet mono-lot ; passer de l'une à l'autre ne perd aucun chiffre.

- [ ] **Step 5: Vérifier le lint et le build**

Run: `npx eslint src && npm run build`
Expected: 0 erreur, build vert.

- [ ] **Step 6: Commit**

```bash
git add packages/web/src/features/budget-reel/components/VueSelector.jsx packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "feat(budget-reel) — deux vues, un selecteur, comme la conception le disait"
```

---

## Task 4 : le repli des lignes sans coût réel

**Files:**
- Modify: `packages/web/src/pages/tabs/BudgetReelTab.jsx` (le rendu des blocs)

**Interfaces:**
- Consumes: `partagerLesLignes(lignes, reelByLine)` de la tâche 2.

- [ ] **Step 1: Partager les lignes au rendu du bloc**

Appeler `partagerLesLignes` sur les lignes du bloc, à l'intérieur d'un `useMemo`.

- [ ] **Step 2: Rendre la ligne de repli**

Sous les lignes visibles, quand `repliees.length > 0`, une ligne cliquable qui dit leur nombre et le total vendu. Exemple du texte, sans tiret cadratin : `5 lignes de matériel sans coût externe · 400,00 € vendus`. Un clic déplie, un autre replie ; l'état est par bloc.

Le total vendu des repliées s'additionne avec la **même formule que le reste de l'écran**, `calc.prixVenteHT + calc.chargesFacturees`, jamais une autre.

- [ ] **Step 3: Vérifier à l'écran**

Les quatre cas du seed : un bloc avec repli, un bloc sans repli, un bloc entièrement sans coût (rien ne se replie), un bloc avec des lignes non saisies (elles restent visibles).

- [ ] **Step 4: Vérifier lint, build et suite**

Run: `npx eslint src && npm run build && npm test`
Expected: 0 erreur, build vert, suite verte.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "feat(budget-reel) — les lignes sans cout se replient"
```

---

## Task 5 : les huit mesures visuelles

Conditions d'affichage et CSS. Aucun tableau démonté, aucune colonne supprimée, **le nombre de colonnes ne change pas** : `AdditifRow` porte un `<td>` en `colSpan={2}` et le corps de bloc des cellules en `colSpan={5}`.

**Files:**
- Modify: `features/budget-reel/components/LineRow.jsx`, `BlocFooter.jsx`, `TiersSelect.jsx`, `atoms.jsx`
- Modify: `pages/tabs/BudgetReelTab.jsx` (les cartes de bloc)

**Interfaces:**
- Consumes: `afficherRegime(ligne, lignesDuBloc)` de la tâche 2.

- [ ] **Step 1: Une carte au lieu de trois**

Les cartes de bloc perdent bordure et fond propres ; un filet de 1 px les sépare dans la carte du lot.

- [ ] **Step 2: Le badge de régime devient conditionnel**

`LineRow` reçoit `lignesDuBloc` et ne rend `<RegimeBadge>` que si `afficherRegime(line, lignesDuBloc)`. La description (« CAPTIV. », « PCC ») reste toujours : elle porte le fournisseur prévu, pas un doublon.

- [ ] **Step 3: Le placeholder du tiers disparaît**

`TiersSelect.jsx:148` : quand aucun tiers n'est choisi et que le champ n'est pas ouvert, rendre une cellule vide plutôt que « Tiers… ».

- [ ] **Step 4: Inverser la hiérarchie prévu / réel**

Le coût prévu passe en `--txt-3`, le coût réel en `--txt`. Aujourd'hui le prévu est en ambre, donc plus visible que la réponse qu'on vient chercher.

- [ ] **Step 5: L'écart sur la même ligne**

L'écart passe en pourcentage seul, à la suite du réel, au lieu d'une seconde ligne. L'euro exact va dans le `title` de la cellule.

- [ ] **Step 6: La coche discrète**

`StatusToggle` dans `atoms.jsx` : dans son état « confirmé », contour gris et coche grise. Dès qu'il reste une action, il reprend sa couleur. **Il reste cliquable** : c'est le seul endroit de cette vue où `paye` se bascule.

- [ ] **Step 7: Les titres de bloc redeviennent du texte**

Sans capitales ni couleur saturée. Le nombre de lignes passe à côté du titre.

- [ ] **Step 8: Le pied de bloc perd gras et capitales**

`BlocFooter.jsx` : **ses huit nombres restent**, vente, prévu, réel, écart en %, marge prévue, marge réelle, marge en % du CA, « dont X interne et Y structure », plus la pastille « Tout réglé ».

- [ ] **Step 9: Vérifier à l'écran, bloc par bloc**

Comparer avec la maquette. Vérifier en particulier : un bloc tout interne garde ses badges ; les additifs restent alignés ; le « payé » se bascule toujours ; aucun nombre n'a disparu du pied.

- [ ] **Step 10: Vérifier lint, build et suite**

Run: `npx eslint src && npm run build && npm test`
Expected: 0 erreur (la règle `no-restricted-syntax` refuse toute taille hors échelle), build vert, suite verte.

- [ ] **Step 11: Commit**

```bash
git add packages/web/src/features/budget-reel packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "feat(budget-reel) — huit allegements qui ne touchent a aucune structure"
```

---

## Task 6 : la mémoïsation

`computeKpis` est appelé **par lot dans le corps du render**, hors `useMemo`, en plus de `globalKpis` et `displayedKpis` ; `lignesParTiers` et `grouperParTiers` se recalculent sur tout `reel`. Chaque clic relance l'ensemble, et la livraison 2 ajoutera un parcours de plus par lot.

**Files:**
- Modify: `packages/web/src/pages/tabs/BudgetReelTab.jsx:1243-1263`

- [ ] **Step 1: Mémoriser les KPI par lot**

Remplacer l'appel `lotKpis={computeKpis({ lotId: lot.id })}` dans le corps du render par une table calculée une fois, dans un `useMemo` dont les dépendances sont celles que `computeKpis` lit réellement.

- [ ] **Step 2: Mémoriser `lignesParTiers` et `grouperParTiers`**

Même traitement, avec `reel` dans les dépendances.

- [ ] **Step 3: Vérifier qu'aucun chiffre ne bouge**

Comparer à l'écran, avant et après, les KPI de chaque lot et de chaque bloc sur le projet du seed. Une mémoïsation dont les dépendances sont incomplètes fige un chiffre : c'est le risque de cette tâche.

- [ ] **Step 4: Vérifier lint, build et suite**

Run: `npx eslint src && npm run build && npm test`
Expected: 0 erreur, build vert, suite verte. La règle `react-hooks/exhaustive-deps` doit rester silencieuse sans `eslint-disable`.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "perf(budget-reel) — les KPI ne se recalculent plus a chaque rendu"
```

---

## Task 7 : mettre le chantier à jour

Le chantier ARGENT est ce que lira quelqu'un qui ouvre le dossier, pas ce plan.

**Files:**
- Modify: `docs/CHANTIER_ARGENT.md`

- [ ] **Step 1: Corriger la section 0 et la section 7**

Trois choses à écrire : l'allègement est livré et ce qu'il contient ; la table `budget_reel_affectations` de la section 6 est abandonnée au profit d'une colonne `budget_reel.facture_id`, Hugo ayant écarté le partage d'un coût entre deux factures ; l'attribution se fera depuis le budget réel et non depuis un panneau ouvert d'un tiers ou d'une facture, contrairement à ce que dit la section 7.

- [ ] **Step 2: Consigner le risque du déplacement de budget**

`deplacerBudget` ne ré-affecte pas `budget_reel.devis_line_id`, alors que son message de confirmation promet que « les coûts déjà saisis restent ». Les lignes disparaissent des deux vues en existant en base. À traiter pour lui-même, avant la livraison 2 qui l'aggraverait.

- [ ] **Step 3: Commit**

```bash
git add docs/CHANTIER_ARGENT.md
git commit -m "docs(argent) — l allegement est livre, et la table d affectation abandonnee"
```
