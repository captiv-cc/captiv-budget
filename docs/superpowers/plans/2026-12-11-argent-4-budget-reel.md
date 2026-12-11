# Budget réel refait Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le budget réel gagne son axe manquant, le tiers, cesse de compter le travail de Hugo comme une dépense, et arrête d'afficher des chiffres qui se contredisent.

**Architecture:** La résolution du tiers sort dans un module pur (`lib/tiers.js`) que les deux vues et la page globale appelleront, parce qu'une règle recopiée à trois endroits diverge. Le calcul de la cascade (vente, coûts externes, marge brute et ses deux parts) sort de même dans `lib/budgetReelTotaux.js` : `packages/web` n'a pas de `@testing-library`, donc tout ce qui n'est pas extrait n'est prouvé par rien. La vue par tiers est une seconde lecture des mêmes données, pas une seconde source.

**Tech Stack:** Vite + React en JS pur (`.jsx`), Supabase (Postgres + RLS), vitest, eslint. Le moteur de calcul du devis vit dans `packages/shared/src/lib/cotisations.js` et **n'est pas touché** : il calcule déjà `totalInterne`, `pctInterne`, et exclut `'Interne'` de `totalMarge` (vérifié aux lignes 150 et 152).

**Spec:** `docs/CHANTIER_ARGENT.md`, sections 5, 6 (« Nature du tiers », « Le tiers lui-même »), 7, 10 et 11. Validée par Hugo le 11/12/2026.

## Global Constraints

Recopiées de `CLAUDE.md` et de la section 3 de la spec, mot pour mot :

- **Jamais de tiret cadratin (—) dans un texte d'interface.** Ni libellés, ni messages, ni PDF. Libre dans le code et les commentaires.
- **Tout s'écrit en français**, interface comme commentaires de code.
- **Pas de TypeScript.** `packages/web` est en JS pur, en `.jsx`.
- **Le moins de clics et de mouvements possible.**
- **Jamais de choix implicite pour un export.**
- **La liste de Hugo fait foi.** On n'ajoute rien « au cas où ».
- **Copie sobre.** Pas de superlatif, pas de ton commercial.
- Six pas typographiques, la règle `no-restricted-syntax` d'`eslint.config.js` refuse le reste. Plancher tactile de 44 px, déjà posé par `index.css` sous `(pointer: coarse) and (max-width: 768px)` : **ne pas le forcer ailleurs.**
- **Toute migration qui crée une fonction lui retire `EXECUTE` à `PUBLIC`**, puis accorde nommément. Mettre à jour le compte dans `supabase/tests/securite.sql` si une fonction s'ouvre à `anon`.
- **Migrations nommées `AAAAMMJJHHMMSS_sujet.sql`**, timestamp purement numérique, jamais de suffixe lettre.
- **Claude ne pousse aucune migration sans que Hugo la nomme dans son message.**
- PostgREST tronque à 1 000 lignes sans le dire : paginer, et trier sur une clé unique.
- La CI (`lint` → `test` → `build`) doit rester verte.

**Anti-objectifs de la spec, qui sont des critères de rejet :** un écran qui affiche deux totaux contradictoires ; un rapprochement automatique qui devine ; un chiffre juste qui disparaît parce qu'une ligne n'a pas de tiers ; une marge où le bénéfice de Hugo est compté comme une dépense.

## Review Focus

Cinq cas que la spec implique, qu'aucune tâche n'exercerait spontanément, et qui mordent dans cet ordre :

1. **Une ligne dont le `regime` est `NULL` ou hors des treize valeurs du CHECK.** `budget_reel.regime` est nullable sans défaut, et des lignes de production en portent. Le préremplissage de `tiers_nature` doit leur donner une valeur, jamais `NULL` : une nature absente ferait disparaître la ligne de la vue par tiers, ce qui est l'anti-objectif nommé. Test en tâche 1.
2. **Un additif pur, sans `devis_line_id` ni tiers posé.** C'est le cas 4 de `resolveTiers`, et c'est exactement la ligne Optique G-MASTER à 30 € que `RecapPaiements` saute aujourd'hui. Elle doit apparaître avec son montant. Test en tâche 2.
3. **Un lot dont toutes les lignes sont au régime `Interne`.** Coûts externes à zéro, marge brute égale à la vente, et une division par zéro guettant le pourcentage. La spec dit qu'une marge de 100 % sur un coût nul est une donnée manquante qui se lit comme une victoire. Test en tâche 3.
4. **Une ligne portant à la fois `fournisseur_id` et `contact_id`.** Le CHECK l'interdit en base, donc l'écran doit l'empêcher avant l'envoi : sans ça, le sélecteur rend une erreur Postgres `23514` brute à Hugo. Test en tâche 5.
5. **Plus de 1 000 lignes de budget réel sur un projet.** La lecture doit être paginée et triée sur `id`. Un projet tronqué afficherait une marge fausse sans rien signaler. Test en tâche 6.

---

## Structure des fichiers

**Créés :**

| Fichier | Responsabilité |
|---|---|
| `supabase/migrations/<ts>_budget_reel_tiers.sql` | Les colonnes du tiers et du cycle fournisseur, le rapprochement par nom exact, les policies resserrées |
| `supabase/tests/budget_reel_tiers.sql` | Étanchéité et invariants de la migration |
| `packages/web/src/lib/tiers.js` | `resolveTiers`, `natureParDefaut`, `NATURES` |
| `packages/web/src/lib/tiers.test.js` | |
| `packages/web/src/lib/budgetReelTotaux.js` | La cascade : vente, coûts externes, marge brute, interne, reste |
| `packages/web/src/lib/budgetReelTotaux.test.js` | |
| `packages/web/src/lib/budgetReelTiersVue.js` | Le regroupement par tiers, pur |
| `packages/web/src/lib/budgetReelTiersVue.test.js` | |
| `packages/web/src/features/budget-reel/components/TiersSelect.jsx` | Le sélecteur unifié, deux sections |
| `packages/web/src/features/budget-reel/components/VueParTiers.jsx` | La vue, qui lit `budgetReelTiersVue` |

**Modifiés :**

| Fichier | Changement |
|---|---|
| `packages/web/src/pages/tabs/BudgetReelTab.jsx` | Lit les deux modules purs, porte le sélecteur de vue, pagine sa lecture |
| `packages/web/src/features/budget-reel/components/KpiBar.jsx` | En-tête à trois nombres, TVA repliée, étiquette d'économie corrigée |
| `packages/web/src/features/budget-reel/components/RecapPaiements.jsx` | Le cas 4 cesse d'être sauté ; le composant disparaît en tâche 6 |
| `packages/web/src/features/budget-reel/components/LineRow.jsx` | Écart affiché au-delà du seuil seulement, `TiersSelect` à la place de `FournisseurSelect` |
| `packages/web/src/features/budget-reel/components/BlocFooter.jsx` | Les pastilles « Reste » disparaissent |
| `package.json` | Le nouveau test de base entre dans `test:db` |
| `docs/CHANTIER_ARGENT.md` | Section 0 à jour |

**Non touché :** `packages/shared/src/lib/cotisations.js`. Le mobile calcule avec, et le calcul de l'interne y est déjà juste.

**Ce que ce plan laisse à l'étape 5, et pourquoi.** La section 7 de la spec dit que « le payé » doit se déduire : un coût rattaché à l'acompte devient payable le jour où l'acompte est encaissé, et le Desk l'affiche à côté de la case. Cette déduction a besoin de `budget_reel_affectations`, la table d'attribution des coûts aux factures, qui est le cœur de l'étape 5. La poser ici obligerait à construire l'attribution dans l'étape 4, donc à fusionner les deux. La case « payé » reste donc une case, sans la mention déduite, et la colonne « état de la facture » de la vue par tiers lit `facture_fournisseur_statut` de la tâche 1, pas l'attribution.

---

### Task 1 : La migration du tiers

**Files:**
- Create: `supabase/migrations/<AAAAMMJJHHMMSS>_budget_reel_tiers.sql`
- Create: `supabase/tests/budget_reel_tiers.sql`
- Modify: `package.json` (ajouter `budget_reel_tiers` à la liste de `test:db`)

**Interfaces:**
- Consumes: rien.
- Produces: les colonnes `budget_reel.tiers_nature`, `fournisseur_id`, `contact_id`, `facture_fournisseur_statut`, `facture_fournisseur_recue_le`, `facture_fournisseur_echeance`.

- [ ] **Step 1 : Écrire `supabase/tests/budget_reel_tiers.sql`**

Six cas, chacun terminé par un `RAISE NOTICE 'OK  cas N : …'`, sur le modèle de `supabase/tests/factures_hors_projet.sql` :

1. `tiers_nature` existe, est `NOT NULL`, et son CHECK vaut exactement `('societe','personne','intermittent','sans_tiers')`.
2. `fournisseur_id` et `contact_id` existent, nullables, en `ON DELETE SET NULL`, et le CHECK `num_nonnulls(fournisseur_id, contact_id) <= 1` refuse une ligne qui porte les deux (attendu : `check_violation`).
3. `facture_fournisseur_statut` existe avec le défaut `'attendue'` et le CHECK `('attendue','recue','payee')`.
4. **Le préremplissage couvre les treize régimes, plus `NULL`.** Poser quatorze lignes, une par régime du CHECK `devis_lines_regime_check` plus une à `regime IS NULL`, et vérifier la nature attribuée contre la table de la spec ; `NULL` donne `'sans_tiers'`. Lever si une seule ligne sort avec `tiers_nature IS NULL`.
5. `qonto_ok = true` a bien donné `facture_fournisseur_statut = 'recue'`, et la colonne `qonto_ok` existe toujours.
6. Les deux policies de `budget_reel` ne visent que `authenticated` (`polroles = ARRAY['authenticated'::regrole]::oid[]`), et plus `PUBLIC`.

- [ ] **Step 2 : Lancer le test, vérifier qu'il échoue**

Run: `npm run test:db`
Expected: ÉCHEC sur le cas 1, « tiers_nature n'existe pas » ou équivalent.

- [ ] **Step 3 : Écrire la migration**

En-tête commentée disant pourquoi, comme `20261212110000_factures_hors_projet.sql`. Dans cet ordre :

1. Ajouter les six colonnes, sans contrainte `NOT NULL` d'abord.
2. Remplir `tiers_nature` par un `UPDATE … CASE regime WHEN … END`, **les treize régimes nommés un par un**, `ELSE 'sans_tiers'` pour `NULL` et l'inattendu.
3. Garde : `RAISE EXCEPTION` si une ligne reste à `tiers_nature IS NULL`.
4. `SET DEFAULT 'sans_tiers'` puis `SET NOT NULL`, et poser le CHECK.
5. Reporter `qonto_ok` : `UPDATE budget_reel SET facture_fournisseur_statut = 'recue' WHERE qonto_ok IS TRUE`. **Ne pas supprimer `qonto_ok`** : on ne supprime pas une colonne de production dans ce chantier.
6. Rapprochement par **nom exact uniquement**, sur l'organisation du projet : `UPDATE budget_reel br SET fournisseur_id = f.id FROM fournisseurs f, projects p WHERE br.project_id = p.id AND f.org_id = p.org_id AND lower(trim(f.nom)) = lower(trim(br.fournisseur)) AND br.fournisseur_id IS NULL AND br.is_additif`. Jamais de rapprochement approximatif : une correspondance devinée déplace de l'argent sans le dire.
7. Index sur `fournisseur_id` et `contact_id`.
8. Rejouer les deux policies de `budget_reel` en `TO authenticated`, prédicats inchangés, comme `20261212160000_clients_policies_authenticated.sql` l'a fait pour `clients`.

Aucune fonction créée, donc aucun `REVOKE` et `securite.sql` inchangé. Le dire dans l'en-tête.

- [ ] **Step 4 : Rejouer la base et lancer tous les tests**

Run: `/opt/homebrew/bin/supabase db reset --local && npm run test:db`
Expected: les six cas OK, et les 19 cas existants toujours verts.

- [ ] **Step 5 : Commit**

```bash
git add supabase/migrations supabase/tests/budget_reel_tiers.sql package.json
git commit -m "feat(budget-reel) — la nature du tiers, et le cycle de la facture fournisseur"
```

**La migration n'est pas poussée.** Hugo la nomme quand il le veut.

---

### Task 2 : `resolveTiers`, et la ligne qui ne disparaît plus

**Files:**
- Create: `packages/web/src/lib/tiers.js`
- Create: `packages/web/src/lib/tiers.test.js`
- Modify: `packages/web/src/features/budget-reel/components/RecapPaiements.jsx:86`

**Interfaces:**
- Consumes: les colonnes de la tâche 1.
- Produces:
  - `export const NATURES = ['societe', 'personne', 'intermittent', 'sans_tiers']`
  - `export function natureParDefaut(regime): string` — un des `NATURES`, jamais `undefined`
  - `export function resolveTiers(ligne, contexte): { type, id, nom, nature }` où `type` vaut `'fournisseur' | 'contact' | 'sans_tiers'`, `id` est un uuid ou `null`, `nom` une chaîne jamais vide, `nature` un des `NATURES`. `contexte` porte `{ membreByLine, fournisseurById, contactById, devisLineById }`.

- [ ] **Step 1 : Écrire les tests**

```js
describe('natureParDefaut', () => {
  it('couvre les treize regimes du CHECK', () => {
    expect(natureParDefaut('Location matériel')).toBe('societe')
    expect(natureParDefaut('Technique')).toBe('societe')
    expect(natureParDefaut('Prestation')).toBe('societe')
    expect(natureParDefaut('Prestation facturée')).toBe('societe')
    expect(natureParDefaut('Frais')).toBe('societe')
    expect(natureParDefaut('Frais divers')).toBe('societe')
    expect(natureParDefaut('Externe')).toBe('personne')
    expect(natureParDefaut('Ext. Intermittent')).toBe('personne')
    expect(natureParDefaut('Intermittent Technicien')).toBe('intermittent')
    expect(natureParDefaut('Intermittent Artiste')).toBe('intermittent')
    expect(natureParDefaut('Intermittent')).toBe('intermittent')
    expect(natureParDefaut('Salarié CDD')).toBe('intermittent')
    expect(natureParDefaut('Interne')).toBe('sans_tiers')
  })

  it('ne rend jamais undefined sur un regime absent ou inconnu', () => {
    for (const r of [null, undefined, '', 'Regime invente']) {
      expect(NATURES).toContain(natureParDefaut(r))
    }
  })
})

describe('resolveTiers', () => {
  it('prend le tiers explicite de la ligne avant tout', () => { /* fournisseur_id pose gagne sur le membre et sur devis_lines */ })
  it('prend le membre d equipe quand la ligne ne porte pas de tiers', () => { /* projet_membres.devis_line_id */ })
  it('prend devis_lines.fournisseur_id en troisieme', () => {})

  it('rend sans_tiers pour une ligne qui n a rien, et ne la perd pas', () => {
    // C'est la ligne Optique G-MASTER a 30,00 €, que RecapPaiements sautait
    // par `if (!fId) continue`. Les 30 € manquaient entre l'en-tete
    // (2 990,17 €) et le recap (2 960,17 €).
    const t = resolveTiers({ id: 'l1', montant_ht: 30 }, contexteVide)
    expect(t.type).toBe('sans_tiers')
    expect(t.id).toBeNull()
    expect(t.nom).toBeTruthy()
  })

  it('ne rend jamais un nom vide, meme si le tiers lie a disparu', () => {})
})
```

Le libellé du cas 4 est `'Sans tiers'`. Aucun tiret cadratin.

- [ ] **Step 2 : Lancer, vérifier l'échec**

Run: `npx vitest run src/lib/tiers.test.js`
Expected: FAIL, « natureParDefaut is not a function ».

- [ ] **Step 3 : Implémenter `lib/tiers.js`**

L'ordre de résolution est celui de la spec : tiers explicite sur la ligne, puis membre d'équipe par `projet_membres.devis_line_id`, puis `devis_lines.fournisseur_id`, puis `sans_tiers`.

- [ ] **Step 4 : Lancer, vérifier le vert**

Run: `npx vitest run src/lib/tiers.test.js`
Expected: PASS.

- [ ] **Step 5 : Remplacer le saut de `RecapPaiements.jsx:86`**

`if (!fId) continue` disparaît au profit de `resolveTiers`. Un groupe « Sans tiers » reçoit ces lignes. Le composant disparaîtra en tâche 6 ; on le corrige ici parce que la tâche 6 ne doit pas être le seul endroit où les 30 € réapparaissent.

- [ ] **Step 6 : Vérifier à l'écran**

Run: `npm run dev`, ouvrir le budget réel d'un projet portant un additif sans fournisseur.
Expected: le total du récap égale celui de l'en-tête, au centime.

- [ ] **Step 7 : Commit**

```bash
git add packages/web/src/lib/tiers.js packages/web/src/lib/tiers.test.js packages/web/src/features/budget-reel/components/RecapPaiements.jsx
git commit -m "fix(budget-reel) — une ligne sans tiers ne disparait plus"
```

---

### Task 3 : L'interne est un bénéfice, pas un coût

**Files:**
- Create: `packages/web/src/lib/budgetReelTotaux.js`
- Create: `packages/web/src/lib/budgetReelTotaux.test.js`
- Modify: `packages/web/src/pages/tabs/BudgetReelTab.jsx:599-630`

**Interfaces:**
- Consumes: `natureParDefaut` de la tâche 2.
- Produces: `export function cascade(lignes, venteHT): { venteHT, coutsExternes, margeBrute, interne, reste, pctMargeBrute }`. Les lignes au régime `'Interne'` **ne sont jamais ajoutées** à `coutsExternes`. `pctMargeBrute` vaut `null`, pas `0` ni `1`, quand `venteHT` est à zéro.

- [ ] **Step 1 : Écrire les tests**

```js
describe('cascade', () => {
  it('ne compte pas l interne dans les couts externes', () => {
    const c = cascade(
      [
        { regime: 'Interne', montant_ht: 800 },
        { regime: 'Technique', montant_ht: 500 },
      ],
      2000,
    )
    expect(c.coutsExternes).toBe(500)
    expect(c.margeBrute).toBe(1500)
    expect(c.interne).toBe(800)
    expect(c.reste).toBe(700)
  })

  it('les deux parts de la marge brute s additionnent a la marge brute', () => {
    const c = cascade([{ regime: 'Interne', montant_ht: 800 }, { regime: 'Frais', montant_ht: 120 }], 2000)
    expect(c.interne + c.reste).toBeCloseTo(c.margeBrute, 9)
  })

  it('un lot entierement interne a zero cout externe', () => {
    // Review Focus 3 : la marge brute egale la vente, et rien ne divise par zero.
    const c = cascade([{ regime: 'Interne', montant_ht: 800 }], 800)
    expect(c.coutsExternes).toBe(0)
    expect(c.margeBrute).toBe(800)
    expect(c.pctMargeBrute).toBe(1)
  })

  it('rend null et non 100 % quand il n y a pas de vente', () => {
    // Une marge de 100 % sur un coût nul est une donnée manquante qui se lit
    // comme une victoire. L'ecran doit pouvoir dire « pas de donnee ».
    expect(cascade([], 0).pctMargeBrute).toBeNull()
  })

  it('ignore un montant absent ou illisible plutot que de rendre NaN', () => {
    const c = cascade([{ regime: 'Frais', montant_ht: null }, { regime: 'Frais' }], 100)
    expect(c.coutsExternes).toBe(0)
    expect(Number.isNaN(c.margeBrute)).toBe(false)
  })
})
```

- [ ] **Step 2 : Lancer, vérifier l'échec**

Run: `npx vitest run src/lib/budgetReelTotaux.test.js`
Expected: FAIL, « cascade is not a function ».

- [ ] **Step 3 : Implémenter `cascade`**

- [ ] **Step 4 : Lancer, vérifier le vert**

- [ ] **Step 5 : Brancher `BudgetReelTab.jsx` sur `cascade`**

La boucle des lignes 607-627 ajoute aujourd'hui tout montant au coût, quel que soit le régime. Elle passe par `cascade`. Les totaux `coutPrevu`, `coutReelConfirme` et `coutReelProjete` gardent leurs noms ; seule l'exclusion de l'interne change.

- [ ] **Step 6 : Vérifier à l'écran sur un projet portant des lignes Interne**

Expected: le bloc qui affichait « marge 0 % » affiche une marge brute dont l'interne est une part nommée, et le total dû du récap baisse d'autant.

- [ ] **Step 7 : Commit**

```bash
git add packages/web/src/lib/budgetReelTotaux.js packages/web/src/lib/budgetReelTotaux.test.js packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "feat(budget-reel) — le travail interne est un benefice, pas une depense"
```

---

### Task 4 : Les chiffres qui se contredisent

**Files:**
- Modify: `packages/web/src/features/budget-reel/components/KpiBar.jsx:68,142-154`
- Modify: `packages/web/src/pages/tabs/BudgetReelTab.jsx:703-704`
- Modify: `packages/web/src/lib/budgetReelTotaux.js` (+ son test)

**Interfaces:**
- Consumes: `cascade` de la tâche 3.
- Produces: `export function resteOuEconomie(coutPrevu, coutReelConfirme, nbLignes, nbLignesSaisies): { cle, montant }` où `cle` vaut `'reste_a_engager'` ou `'economie'`.

- [ ] **Step 1 : Écrire les tests**

```js
describe('resteOuEconomie', () => {
  it('parle d economie quand toutes les lignes sont saisies', () => {
    // 16/16 lignes confirmees : il n'y a plus rien a engager, les 277,83 €
    // sont de l'argent economise. L'ecran disait « reste a engager » a cote
    // d'un « economie » portant le meme nombre.
    expect(resteOuEconomie(3000, 2722.17, 16, 16)).toEqual({ cle: 'economie', montant: 277.83 })
  })

  it('parle de reste a engager tant qu une ligne manque', () => {
    expect(resteOuEconomie(3000, 2722.17, 16, 15)).toEqual({ cle: 'reste_a_engager', montant: 277.83 })
  })

  it('ne rend jamais un montant negatif', () => {
    expect(resteOuEconomie(3000, 3500, 16, 16).montant).toBe(0)
  })

  it('traite un lot vide sans diviser par zero', () => {
    expect(resteOuEconomie(0, 0, 0, 0)).toEqual({ cle: 'economie', montant: 0 })
  })
})
```

- [ ] **Step 2 : Lancer, vérifier l'échec**

- [ ] **Step 3 : Implémenter, puis brancher `KpiBar.jsx:142`**

L'étiquette suit `cle` : « Reste à engager » ou « Économie ». Le `'· économie'` de la ligne 68 ne change pas, c'est l'écart par ligne, qui est juste.

- [ ] **Step 4 : Lancer, vérifier le vert**

- [ ] **Step 5 : Aligner les deux comptes de lignes**

L'en-tête annonce « 11 lignes saisies » quand le lot annonce « 16 lignes · 16/16 saisies ». Les deux comptes sont justes et comptent des ensembles différents. Faire dire à l'en-tête ce que le lot dit, sur le même ensemble, et le prouver à l'écran sur le projet qui portait l'écart.

- [ ] **Step 6 : Marge sur coût nul**

Quand `coutPrevu` et le coût réel valent tous deux zéro, l'écran n'affiche pas « 100 % » mais l'absence de donnée. `cascade` rend déjà `null` pour ce cas ; l'affichage le respecte.

- [ ] **Step 7 : Vérifier à l'écran**

Expected: aucun couple de nombres contradictoires sur l'écran, en-tête et blocs confondus.

- [ ] **Step 8 : Commit**

```bash
git add packages/web/src/lib/budgetReelTotaux.js packages/web/src/lib/budgetReelTotaux.test.js packages/web/src/features/budget-reel/components/KpiBar.jsx packages/web/src/pages/tabs/BudgetReelTab.jsx
git commit -m "fix(budget-reel) — deux nombres qui se contredisaient cote a cote"
```

---

### Task 5 : Le sélecteur de tiers unifié

**Files:**
- Create: `packages/web/src/features/budget-reel/components/TiersSelect.jsx`
- Create: `packages/web/src/features/budget-reel/tiersChoix.js` + `.test.js`
- Modify: `packages/web/src/features/budget-reel/components/LineRow.jsx`

**Interfaces:**
- Consumes: `NATURES`, `natureParDefaut` de la tâche 2.
- Produces:
  - `TiersSelect({ value, onChange, nature, orgId })`, `value` valant `{ type, id }`.
  - `export function payloadTiers(choix): { fournisseur_id, contact_id } | null` — **au plus une des deux clés renseignée**, l'autre explicitement `null`.

- [ ] **Step 1 : Écrire les tests de `payloadTiers`**

```js
describe('payloadTiers', () => {
  it('pose fournisseur_id et met contact_id a null', () => {
    expect(payloadTiers({ type: 'fournisseur', id: 'f1' })).toEqual({ fournisseur_id: 'f1', contact_id: null })
  })

  it('pose contact_id et met fournisseur_id a null', () => {
    expect(payloadTiers({ type: 'contact', id: 'c1' })).toEqual({ fournisseur_id: null, contact_id: 'c1' })
  })

  it('n envoie jamais les deux a la fois', () => {
    // Review Focus 4 : le CHECK num_nonnulls(...) <= 1 refuserait la ligne
    // avec une erreur 23514 brute. L'ecran ne doit pas lui donner l'occasion.
    const p = payloadTiers({ type: 'fournisseur', id: 'f1', contactId: 'c1' })
    expect([p.fournisseur_id, p.contact_id].filter(Boolean)).toHaveLength(1)
  })

  it('vide les deux pour sans_tiers', () => {
    expect(payloadTiers({ type: 'sans_tiers' })).toEqual({ fournisseur_id: null, contact_id: null })
  })

  it('rend null sur un choix sans identifiant', () => {
    expect(payloadTiers({ type: 'fournisseur' })).toBeNull()
  })
})
```

- [ ] **Step 2 : Lancer, vérifier l'échec**

- [ ] **Step 3 : Implémenter `payloadTiers`, puis `TiersSelect.jsx`**

Deux sections dans un seul menu, recherche commune, création au bout, sur le modèle de `ClientSelect.jsx` livré à l'étape 3 (liste paginée triée sur `id` dans la requête, tri d'affichage par `localeCompare(…, 'fr')`). **Le régime décide seulement laquelle des deux sections s'ouvre en premier ; les deux restent accessibles sans quitter la ligne.**

- [ ] **Step 4 : Lancer, vérifier le vert**

- [ ] **Step 5 : Remplacer `FournisseurSelect` par `TiersSelect` dans `LineRow.jsx`**

`FournisseurSelect.jsx` reste en place : d'autres écrans l'importent.

- [ ] **Step 6 : Vérifier à l'écran**

Expected: sur une ligne humaine, choisir la personne sans quitter le budget réel. Aujourd'hui il faut aller dans Équipe, attribuer, revenir.

- [ ] **Step 7 : Commit**

```bash
git add packages/web/src/features/budget-reel
git commit -m "feat(budget-reel) — un seul selecteur pour les societes et les personnes"
```

---

### Task 6 : La vue par tiers

**Files:**
- Create: `packages/web/src/lib/budgetReelTiersVue.js` + `.test.js`
- Create: `packages/web/src/features/budget-reel/components/VueParTiers.jsx`
- Modify: `packages/web/src/pages/tabs/BudgetReelTab.jsx`
- Delete: `packages/web/src/features/budget-reel/components/RecapPaiements.jsx`

**Interfaces:**
- Consumes: `resolveTiers` (tâche 2), `cascade` (tâche 3).
- Produces: `export function grouperParTiers(lignes, contexte): Array<{ cle, nom, nature, type, prevu, facture, ecart, statutFacture, postes }>` où `postes` porte `{ id, libelle, bloc, prevu, reel }`.

- [ ] **Step 1 : Écrire les tests**

```js
describe('grouperParTiers', () => {
  it('regroupe les postes d un tiers a travers les blocs', () => {
    // CINECOM facture cinq lignes en une fois : un tiers, une ligne, et ses
    // postes deplies portent chacun le nom de son bloc.
  })

  it('garde un groupe pour les lignes sans tiers', () => {
    // Le cas 4 ne disparait jamais d'un ecran.
  })

  it('classe les tiers sans en perdre aucun', () => {
    // La somme des prevus des groupes egale celle des lignes d'entree.
  })

  it('trie sur une cle unique, donc sans doublon ni trou', () => {
    // Review Focus 5 : deux tiers de meme nom restent deux groupes.
  })
})
```

- [ ] **Step 2 : Lancer, vérifier l'échec**

- [ ] **Step 3 : Implémenter `grouperParTiers`, puis `VueParTiers.jsx`**

Colonnes : Prévu, Facturé, Écart, état de la facture. Dépliable sur ses lignes, chacune marquée de son bloc.

- [ ] **Step 4 : Lancer, vérifier le vert**

- [ ] **Step 5 : Poser le sélecteur de vue et paginer la lecture**

Le sélecteur va là où est le sélecteur de scope. La lecture de `budget_reel` passe par `lireToutesLesPages` avec `.order('id')` : PostgREST tronque à 1 000 lignes sans le dire, et un projet tronqué afficherait une marge fausse sans rien signaler.

- [ ] **Step 6 : Supprimer `RecapPaiements.jsx` et son import**

Le récap de pied de page devient cette vue, en plein écran et complète. Vérifier qu'aucun autre fichier ne l'importe avant de le supprimer.

- [ ] **Step 7 : Vérifier à l'écran, les deux vues sur le même projet**

Expected: le total de la vue par tiers égale celui de la vue par poste, au centime.

- [ ] **Step 8 : Commit**

```bash
git add -u packages/web/src
git commit -m "feat(budget-reel) — la vue par tiers, et le recap qui devient un ecran"
```

---

### Task 7 : La densité

**Files:**
- Modify: `packages/web/src/features/budget-reel/components/KpiBar.jsx`
- Modify: `packages/web/src/features/budget-reel/components/LineRow.jsx`
- Modify: `packages/web/src/features/budget-reel/components/BlocFooter.jsx`

**Interfaces:**
- Consumes: `cascade` (tâche 3).
- Produces: rien de nouveau.

- [ ] **Step 1 : L'en-tête tombe à trois nombres**

Vente HT, Coûts externes, Marge brute avec ses deux parts affichées **ensemble, toujours**. Seize nombres aujourd'hui avant la première ligne.

- [ ] **Step 2 : La TVA se replie derrière un bouton**

- [ ] **Step 3 : L'écart par ligne ne s'affiche qu'au-delà du seuil**

Le seuil est celui du filtre existant « écart > 10 % », qui prouve qu'on sait quand l'écart intéresse. Trois nombres de moins par ligne technique, sur treize lignes.

- [ ] **Step 4 : Les pastilles « Reste » des blocs disparaissent**

L'en-tête porte le chiffre une fois.

- [ ] **Step 5 : Un lot vide tient en une ligne**

- [ ] **Step 6 : Lint, tests, build**

Run: `npx eslint src && npm test && npm run build`
Expected: 0 erreur, le nombre de warnings inchangé, tous les tests verts, build vert.

- [ ] **Step 7 : Vérifier à l'écran, et compter**

Expected: trois nombres avant la première ligne, contre seize.

- [ ] **Step 8 : Commit**

```bash
git add -u packages/web/src/features/budget-reel
git commit -m "refactor(budget-reel) — seize nombres avant la premiere ligne, puis trois"
```

---

### Task 8 : La fusion CINECOM et sa contrainte

**Files:**
- Modify: `supabase/migrations/20261211210000_fusion_fournisseur_cinecom.sql` (si les doublons réels l'exigent)
- Create: `supabase/migrations/<AAAAMMJJHHMMSS>_fournisseurs_nom_unique.sql`
- Modify: `docs/CHANTIER_ARGENT.md` section 0

**Interfaces:**
- Consumes: la réponse de Hugo sur les doublons réels de `fournisseurs(org_id, nom)`.
- Produces: rien que le code lise.

**Cette tâche dépend d'une réponse de Hugo.** La requête lui a été donnée le 11/12/2026 :
`SELECT org_id, lower(trim(nom)), count(*), array_agg(nom) FROM fournisseurs GROUP BY 1,2 HAVING count(*) > 1;`
Sans réponse, **faire les étapes 1 et 5 seulement**, et consigner l'attente au ledger. Poser une contrainte d'unicité sur une table qui porte des doublons casse la migration en production.

- [ ] **Step 1 : Rejouer la migration de fusion en local et vérifier qu'elle est idempotente**

Run: `/opt/homebrew/bin/supabase db reset --local && npm run test:db`
Expected: tous les cas verts. Relancée, la fusion ne fait rien.

- [ ] **Step 2 : Écrire la migration de contrainte unique**

`CREATE UNIQUE INDEX CONCURRENTLY`-non : une migration Supabase tourne dans une transaction. Index unique ordinaire sur `(org_id, lower(trim(nom)))`, précédé d'une garde `RAISE EXCEPTION` nommant les doublons restants, pour que l'échec dise quoi corriger au lieu de rendre une violation de contrainte nue.

- [ ] **Step 3 : Test de base**

Un cas de plus dans `supabase/tests/budget_reel_tiers.sql` : deux fournisseurs de même nom dans la même organisation sont refusés, deux de même nom dans deux organisations sont acceptés.

- [ ] **Step 4 : Rejouer, vérifier le vert**

- [ ] **Step 5 : Mettre à jour la section 0 de `docs/CHANTIER_ARGENT.md`**

L'état, ce qui reste, ce que Hugo a écarté, les pièges. Nommer les migrations non poussées, et dire que le `DEFAULT` de `tiers_nature` existe pour la même raison que celui d'`org_id` à l'étape 3.

- [ ] **Step 6 : Commit**

```bash
git add supabase docs/CHANTIER_ARGENT.md
git commit -m "feat(fournisseurs) — un nom par organisation, apres la fusion"
```

---

## Ordre et dépendances

1 → 2 → 3 → 4 → 5 → 6 → 7, en série : chaque tâche consomme l'interface de la précédente. La 8 ne dépend que de la réponse de Hugo et peut se faire à tout moment après la 1.

La branche se coupe de `argent-3-factures-hors-projet`, dont la PR [#4](https://github.com/captiv-cc/captiv-budget/pull/4) n'est pas fusionnée.
