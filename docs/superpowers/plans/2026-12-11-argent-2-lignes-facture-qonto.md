# ARGENT 2 : lignes de facture et préparation Qonto

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une facture du Desk porte des lignes au format exact que Qonto
attend, dérivées du devis figé du lot, et se recopie champ par champ sans
ressaisie.

**Architecture:** Une table `facture_lignes` fille de `factures`, qui hérite
de sa RLS par `facture_id`. Trois modules purs dans `lib/` portent tout le
calcul : la dérivation des lignes depuis le devis figé, la mise au format
Qonto, et le plan de facturation en pourcentages. L'écran les assemble dans
un composant de `features/factures/`, pour ne pas faire grossir
`FacturesTab.jsx`, déjà à 2 042 lignes.

**Tech Stack:** JS pur en `.jsx`, React 18, Vite, Supabase (Postgres + RLS),
vitest, `@captiv/shared` pour `calcLine` et `calcSynthese`.

**Spec:** `docs/CHANTIER_ARGENT.md`, sections 2, 3, 6 (« Lignes de facture »,
« La ligne Global », « Les lignes de bloc », « Le plan de facturation ») et 13.
Conception validée par Hugo le 11/12/2026.

## Global Constraints

- **Jamais de tiret cadratin (—) dans un texte d'interface**, PDF compris. Libre
  dans le code et les commentaires.
- **Tout s'écrit en français**, interface comme commentaires de code.
- **JS pur en `.jsx`**, jamais TypeScript dans `packages/web`.
- **Le moins de clics et de mouvements possible.**
- **Jamais de choix implicite pour un export.** Si la copie vers Qonto peut
  sortir sous deux formes, on demande.
- **La liste de Hugo fait foi.** On n'ajoute aucun champ « au cas où ».
- **Copie sobre.** Pas de superlatif, pas de ton commercial.
- Six pas typographiques seulement (10, 11, 12, 14, 16, 20 px) ; la règle
  `no-restricted-syntax` d'ESLint refuse toute autre valeur libre.
- Plancher tactile de 44 px sur téléphone.
- **Toute migration qui crée une fonction lui retire `PUBLIC`**, puis
  `REVOKE ... FROM anon, authenticated` si aucun compte utilisateur ne doit
  l'appeler. Ce plan ne crée aucune fonction : si une tâche en introduit une,
  la règle s'applique et le compte de `supabase/tests/securite.sql` se met à
  jour.
- Nommage des migrations : `AAAAMMJJHHMMSS_sujet.sql`, timestamp purement
  numérique. Le CLI ignore silencieusement tout suffixe lettre.
- La CI (`lint` → `test` → `build`) doit rester verte.
- `titre` d'une ligne Qonto : **40 caractères au plus**, compteur affiché,
  **jamais de troncature silencieuse**.
- Contrainte de la spec, à tenir par construction : **la somme des lignes de
  facture, Global compris, égale `totalHTFinal` du devis figé.**

## Review Focus

Six cas que la spec implique, qu'aucun test de tâche n'exerce, et qui
mordraient Hugo. Chacun reçoit son test dans la tâche qui porte le code.

1. **Les arrondis au centime.** Chaque ligne de bloc est arrondie à deux
   décimales ; leur somme peut dériver de `totalHTFinal` de quelques centimes,
   et le contrôle bloquerait alors la copie d'une facture juste. La ligne
   Global absorbe le résidu, et la dérivation garantit l'égalité par
   construction. Test en tâche 2.
2. **Un devis dont la troncature PostgREST a mangé des lignes.**
   `ProjetLayout.jsx:324` charge `devis_lines` pour tous les devis du projet
   d'un seul `.in()`, sans pagination : au-delà de 1 000 lignes, PostgREST
   tronque sans le dire, et la synthèse comme la dérivation sortent fausses.
   Tâche 5, étape 5 : le chargement passe par `lib/pagination.js`, dont les
   tests existent déjà. Pas de test neuf, un chemin de code corrigé.
3. **Une remise globale en montant fixe supérieure au sous-total.** La ligne
   Global devient négative et le total de la facture aussi. La dérivation doit
   rendre une ligne de signe libre, pas un `Math.max(0, ...)`. Test en tâche 2.
4. **Un bloc dont toutes les lignes sont désactivées** (`use_line = false`).
   Il ne doit produire aucune ligne de facture, pas une ligne à 0 € que Hugo
   devrait effacer dans Qonto. Test en tâche 2.
5. **Un acompte intermédiaire dont le titre frôle la limite Qonto.**
   `« Acompte intermédiaire 15 % »` fait 26 caractères, mais un pourcentage à
   une décimale et un libellé plus long le pousseraient au delà de 40, et la
   copie se bloquerait sur une facture juste. Test en tâche 2.
6. **Un lot sans devis de référence** (`pickRefDevis` rend `null`) : l'écran de
   lignes doit proposer la saisie manuelle, pas planter ni proposer une
   dérivation vide. Vérifié à l'écran en tâche 5, étape 7 : un composant sans
   logique propre, que la vérification dans l'app réelle couvre mieux qu'un
   test de rendu.

---

## Structure des fichiers

| Fichier | Responsabilité |
|---|---|
| `supabase/migrations/20261212100000_facture_lignes.sql` | Table `facture_lignes`, index, RLS héritée de `factures` |
| `supabase/tests/facture_lignes.sql` | Étanchéité de la RLS, invariant de cascade |
| `packages/web/src/lib/factureLignes.js` | Dérivation des lignes depuis le devis figé, contrôle d'écart |
| `packages/web/src/lib/factureLignes.test.js` | Tests de la dérivation |
| `packages/web/src/lib/qontoFormat.js` | Mise au format Qonto (titre, décimales, taux de TVA) |
| `packages/web/src/lib/qontoFormat.test.js` | Tests du format |
| `packages/web/src/lib/planFacturation.js` | Pourcentage d'une facture, reste à répartir sur le lot |
| `packages/web/src/lib/planFacturation.test.js` | Tests du plan de facturation |
| `packages/web/src/features/factures/LignesFacture.jsx` | Éditeur de lignes : dérivation, saisie, compteur, bandeau d'écart |
| `packages/web/src/features/factures/CopieQonto.jsx` | Panneau de copie champ par champ |
| `packages/web/src/pages/tabs/FacturesTab.jsx` | Branchement : lignes dans la modale, reste à répartir, objet automatique |
| `packages/web/src/pages/ProjetLayout.jsx` | Expose `devisLinesByDevis` et `devisCatsByDevis`, déjà chargés |
| `package.json` | `test:db` : ajout de `facture_lignes` à la boucle |

---

### Task 1: Table `facture_lignes` et son étanchéité

**Files:**
- Create: `supabase/migrations/20261212100000_facture_lignes.sql`
- Create: `supabase/tests/facture_lignes.sql`
- Modify: `package.json:20` (boucle `test:db`)

**Interfaces:**
- Consumes: rien.
- Produces: table `public.facture_lignes` avec les colonnes
  `id uuid`, `facture_id uuid NOT NULL`, `titre text NOT NULL`,
  `description text`, `quantite numeric(10,3) NOT NULL DEFAULT 1`,
  `unite text`, `prix_ht numeric(10,2) NOT NULL`,
  `tva_pct numeric(5,2) NOT NULL DEFAULT 20`,
  `sort_order integer NOT NULL DEFAULT 0`, `created_at timestamptz`.

- [ ] **Step 1: Écrire le test d'étanchéité `supabase/tests/facture_lignes.sql`**

Même forme que `supabase/tests/figeage_budget.sql` : `\set ON_ERROR_STOP on`,
un `BEGIN;`, un bloc `DO $$` qui lève une exception nommée par cas, un
`ROLLBACK;` final. Quatre cas :

1. `facture_lignes` a bien `rowsecurity = true` dans `pg_tables`.
2. Il existe exactement deux policies sur la table, une `SELECT` et une
   `ALL`, et **aucune n'est ouverte à `anon`** : vérifier que `polroles` ne
   contient pas `anon` dans `pg_policy`.
3. Supprimer une facture supprime ses lignes (cascade) : insérer une facture
   et deux lignes, supprimer la facture, compter zéro ligne restante.
4. `prix_ht` accepte une valeur négative (la ligne Global est de signe libre)
   et refuse un `titre` nul.

- [ ] **Step 2: Enregistrer le test dans `package.json`**

Ajouter `facture_lignes` à la liste de la boucle `test:db`, après
`figeage_budget`.

- [ ] **Step 3: Lancer le test pour le voir échouer**

Run: `supabase start && npm run test:db`
Expected: ÉCHEC sur `facture_lignes`, `relation "public.facture_lignes" does not exist`.

- [ ] **Step 4: Écrire la migration**

La table telle que la spec la pose, plus :
- `created_at timestamptz NOT NULL DEFAULT now()`, par cohérence avec le reste
  du schéma.
- `CREATE INDEX facture_lignes_facture_id_idx ON public.facture_lignes (facture_id)`.
- `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`.
- Deux policies qui **héritent de la RLS de `factures` par sous-requête sur
  `facture_id`**, et non en recopiant `can_read_outil` sur un `project_id`
  dénormalisé : la facture hors projet de l'étape 3 réécrira la RLS de
  `factures`, et une policy fille qui délègue suivra sans migration.

```sql
CREATE POLICY facture_lignes_read ON public.facture_lignes FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.factures f WHERE f.id = facture_id));

CREATE POLICY facture_lignes_write ON public.facture_lignes
  USING (EXISTS (SELECT 1 FROM public.factures f WHERE f.id = facture_id))
  WITH CHECK (EXISTS (SELECT 1 FROM public.factures f WHERE f.id = facture_id));
```

La sous-requête sur `factures` est elle-même filtrée par la RLS de `factures`,
qui exclut `anon` : c'est le motif inverse du piège documenté dans `CLAUDE.md`,
et il est ici volontaire, puisque `anon` ne doit rien voir. Le commentaire en
tête de migration doit le dire, sinon la prochaine lecture croira à une erreur.

Pas de `GRANT` à écrire : aucune fonction n'est créée.

- [ ] **Step 5: Lancer le test pour le voir passer**

Run: `supabase db reset && npm run test:db`
Expected: `== facture_lignes ==` suivi des quatre `OK`, et les trois autres
fichiers toujours verts.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20261212100000_facture_lignes.sql supabase/tests/facture_lignes.sql package.json
git commit -m "feat(factures) — une facture porte des lignes"
```

**La migration ne part pas en production dans cette tâche.** Hugo la nomme
dans son message, migration par migration.

---

### Task 2: Dérivation des lignes depuis le devis figé

> Le test de cette tâche importe `titreTropLong` de la tâche 3. Si les tâches
> sont jouées dans l'ordre, écrire `qontoFormat.js` avant ce test, ou jouer la
> tâche 3 d'abord : elle ne dépend de rien.

**Files:**
- Create: `packages/web/src/lib/factureLignes.js`
- Create: `packages/web/src/lib/factureLignes.test.js`

**Interfaces:**
- Consumes: `titreTropLong` de `./qontoFormat` (tâche 3, dans le test seulement) ;
  `calcLine`, `calcSynthese`, `TAUX_DEFAUT` de `../lib/cotisations` ;
  `applyCategoryDansMarge` de `../lib/devisLines` ; `getBlocInfo` de
  `../lib/blocs` (signature `getBlocInfo(catName: string)`).
- Produces:
  - `lignesDepuisDevis(categories, lines, devis, synthese) -> Array<LigneFacture>`
    où `LigneFacture = { titre, description, quantite, unite, prix_ht, tva_pct, sort_order }`.
    `categories` = lignes de `devis_categories` ; `lines` = lignes de
    `devis_lines` **déjà normalisées par `applyCategoryDansMarge`** ;
    `devis` = `{ tva_rate }` ; `synthese` = retour de `calcSynthese`.
  - `ligneAcompte(facture, refDevis, pct) -> LigneFacture`, la ligne unique
    d'une facture qui ne vaut qu'un pourcentage du devis. `refDevis` est la
    référence client du devis, telle que `refDevisClient` de `lib/lots.js` la
    rend ; `pct` le pourcentage.
  - `ecartLignes(lignes, totalHTFinal) -> number`, l'écart en euros arrondi au
    centime, `0` quand la facture tombe juste.
  - `exigeEgaliteDevis(type) -> boolean`, vrai pour le seul type `'globale'`.

**Décisions que l'implémenteur ne peut pas prendre seul :**

- **Seule la facture globale porte le détail par bloc.** Décision de Hugo du
  11/12/2026. Un acompte, un acompte intermédiaire et un solde portent **une
  seule ligne**, dont le montant est celui de la facture : des lignes qui
  totaliseraient 100 % du devis sur une facture qui en annonce 30 seraient
  l'écran à deux totaux contradictoires que les anti-objectifs de la spec
  écartent. La contrainte d'égalité de la spec ne vaut donc que pour le type
  `'globale'`, et `exigeEgaliteDevis` est ce qui le dit au reste du code.
- **La ligne unique tient dans les 40 caractères de Qonto.** `titre` =
  `« Acompte 30 % »`, `« Acompte intermédiaire 15 % »` ou `« Solde 70 % »`
  selon le type, et la référence du devis va dans `description`, sous la forme
  `« Sur devis DE202612-001-V02 »`. Le titre complet ne tiendrait pas : la
  variante intermédiaire dépasse. `quantite` = `1`, `unite` = `'F'`,
  `sort_order` = `0`.
- **Un bloc devient une ligne.** `titre` = `getBlocInfo(cat.name).label ||
  cat.name`. `description` = les lignes actives du bloc, une par ligne,
  séparées par `\n`, chacune rendue par `produit || description || ref`, les
  vides omises. `quantite` = `1`, `unite` = `'F'`, `tva_pct` =
  `Number(devis.tva_rate) || 20`.
- **`prix_ht` d'un bloc** = somme des `calcLine(l, TAUX_DEFAUT).prixVenteHT` de
  ses lignes actives, arrondie au centime. Les cotisations patronales n'y sont
  pas : `calcLine` ne les met dans aucun `prixVenteHT`.
- **Ordre** : les blocs par `sort_order` croissant puis par `name`, la ligne
  Global toujours en dernier. `sort_order` de sortie = l'index dans le tableau
  rendu, à partir de 0.
- **Un bloc sans aucune ligne active ne produit rien.**
- **La ligne Global absorbe le résidu d'arrondi.** `prix_ht` de Global =
  `round2(synthese.totalHTFinal) - somme des prix_ht des blocs`. C'est ce qui
  rend l'égalité vraie par construction, et c'est la bonne place : les quatre
  composantes de Global sont justement les ajustements globaux.
- **La description de Global énumère ses composantes non nulles**, dans cet
  ordre et avec ces libellés exacts, chacune suivie de son montant en euros :
  `Mg+Fg`, `Assurance`, `Cotisations patronales facturées`, `Remise globale`.
  Quand le résidu d'arrondi n'est pas nul, une dernière ligne `Arrondi` le
  nomme. Sans cette ligne, la description annoncerait une somme différente du
  montant.
- **Global est omise quand son `prix_ht` est nul.** Signe libre sinon :
  une remise globale en montant fixe peut la rendre négative.

- [ ] **Step 1: Écrire les tests**

```js
import { describe, it, expect } from 'vitest'
import { lignesDepuisDevis, ecartLignes, ligneAcompte, exigeEgaliteDevis } from './factureLignes'
import { titreTropLong } from './qontoFormat'
import { calcSynthese, TAUX_DEFAUT } from './cotisations'
import { applyCategoryDansMarge } from './devisLines'

// Un devis à deux blocs, dont un intermittent pur, pour que les cotisations
// patronales entrent dans Global sans figurer dans aucun prix de vente.
const CATS = [
  { id: 'c1', devis_id: 'd1', name: 'Équipe', sort_order: 0, dans_marge: true },
  { id: 'c2', devis_id: 'd1', name: 'Matériel', sort_order: 1, dans_marge: true },
]
const LINES = [
  { id: 'l1', devis_id: 'd1', category_id: 'c1', produit: 'Cadreur', regime: 'Intermittent Technicien',
    use_line: true, dans_marge: true, nb: 1, quantite: 2, unite: 'J', tarif_ht: 300, remise_pct: 0, cout_ht: null },
  { id: 'l2', devis_id: 'd1', category_id: 'c2', produit: 'Caméra', regime: 'Location matériel',
    use_line: true, dans_marge: true, nb: 1, quantite: 2, unite: 'J', tarif_ht: 150, remise_pct: 0, cout_ht: 50 },
]
const DEVIS = { tva_rate: 20 }

function synthese(global = {}) {
  return calcSynthese(applyCategoryDansMarge(LINES, CATS), 20, 30, TAUX_DEFAUT, global)
}

describe('lignesDepuisDevis', () => {
  it('rend une ligne par bloc, le bloc en titre et ses lignes en description', () => {
    const l = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, synthese())
    expect(l[0].titre).toBe('Équipe')
    expect(l[0].description).toBe('Cadreur')
    expect(l[0].prix_ht).toBe(600)
    expect(l[1].titre).toBe('Matériel')
    expect(l[1].prix_ht).toBe(300)
  })

  it('la somme des lignes egale totalHTFinal, Global comprise', () => {
    const s = synthese({ marge_globale_pct: 12, assurance_pct: 1.5 })
    const l = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, s)
    expect(ecartLignes(l, s.totalHTFinal)).toBe(0)
  })

  it('porte les cotisations patronales dans Global, qu aucun prix de vente ne contient', () => {
    const s = synthese()
    const l = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, s)
    const global = l.find((x) => x.titre === 'Global')
    // 600 de brut intermittent à 0,67 = 402 de cotisations facturées.
    expect(s.totalCharges).toBe(402)
    expect(global.prix_ht).toBe(402)
    expect(global.description).toContain('Cotisations patronales facturées')
  })

  it('rend Global negative quand la remise en montant depasse le sous-total', () => {
    const s = synthese({ remise_globale_montant: 2000 })
    const l = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, s)
    const global = l.find((x) => x.titre === 'Global')
    expect(global.prix_ht).toBeLessThan(0)
    expect(ecartLignes(l, s.totalHTFinal)).toBe(0)
  })

  it('omet un bloc dont toutes les lignes sont desactivees', () => {
    const lines = LINES.map((l) => (l.category_id === 'c2' ? { ...l, use_line: false } : l))
    const s = calcSynthese(applyCategoryDansMarge(lines, CATS), 20, 30, TAUX_DEFAUT, {})
    const out = lignesDepuisDevis(CATS, applyCategoryDansMarge(lines, CATS), DEVIS, s)
    expect(out.map((x) => x.titre)).not.toContain('Matériel')
  })

  it('omet Global quand aucun ajustement ne la peuple', () => {
    const lines = LINES.filter((l) => l.id === 'l2')
    const s = calcSynthese(applyCategoryDansMarge(lines, CATS), 20, 30, TAUX_DEFAUT, {})
    const out = lignesDepuisDevis(CATS, applyCategoryDansMarge(lines, CATS), DEVIS, s)
    expect(out.map((x) => x.titre)).toEqual(['Matériel'])
  })

  it('numerote sort_order a partir de 0 et met Global en dernier', () => {
    const s = synthese({ assurance_pct: 2 })
    const out = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, s)
    expect(out.map((x) => x.sort_order)).toEqual(out.map((_, i) => i))
    expect(out[out.length - 1].titre).toBe('Global')
  })

  it('fait tomber la facture juste malgre les arrondis de ligne', () => {
    // 3 × 33,333 = 99,999 par bloc : chaque bloc arrondi gagne un dixieme de
    // centime, et l assurance garantit qu une ligne Global existe pour les
    // absorber.
    const lines = [
      { ...LINES[0], regime: 'Prestation facturée', quantite: 3, tarif_ht: 33.333, cout_ht: 0 },
      { ...LINES[1], quantite: 3, tarif_ht: 33.333, cout_ht: 0 },
    ]
    const s = calcSynthese(applyCategoryDansMarge(lines, CATS), 20, 30, TAUX_DEFAUT, { assurance_pct: 1 })
    const out = lignesDepuisDevis(CATS, applyCategoryDansMarge(lines, CATS), DEVIS, s)
    expect(out.find((x) => x.titre === 'Global')).toBeTruthy()
    expect(ecartLignes(out, s.totalHTFinal)).toBe(0)
  })
})

describe('ecartLignes', () => {
  it('rend l ecart en euros quand une ligne a ete modifiee a la main', () => {
    expect(ecartLignes([{ prix_ht: 100 }, { prix_ht: 50 }], 160)).toBe(-10)
  })
})

describe('ligneAcompte', () => {
  it('nomme le type et le pourcentage, le devis en description', () => {
    const l = ligneAcompte(
      { type: 'acompte', montant_ht: 390.6, tva_pct: 20 },
      'DE202612-001-V02',
      30,
    )
    expect(l.titre).toBe('Acompte 30 %')
    expect(l.description).toBe('Sur devis DE202612-001-V02')
    expect(l.prix_ht).toBe(390.6)
    expect(l.quantite).toBe(1)
    expect(l.sort_order).toBe(0)
  })

  it('tient dans les 40 caracteres de Qonto, type le plus long compris', () => {
    const l = ligneAcompte({ type: 'acompte_intermediaire', montant_ht: 100 }, 'DE202612-001-V02', 15)
    expect(l.titre).toBe('Acompte intermédiaire 15 %')
    expect(titreTropLong(l.titre)).toBe(false)
  })

  it('nomme le solde par son nom', () => {
    expect(ligneAcompte({ type: 'solde', montant_ht: 1 }, 'DE202612-001-V02', 70).titre)
      .toBe('Solde 70 %')
  })

  it('laisse la description vide sans reference de devis', () => {
    expect(ligneAcompte({ type: 'acompte', montant_ht: 1 }, '', 30).description).toBe('')
  })
})

describe('exigeEgaliteDevis', () => {
  it('n exige l egalite que de la facture globale', () => {
    expect(exigeEgaliteDevis('globale')).toBe(true)
    expect(exigeEgaliteDevis('acompte')).toBe(false)
    expect(exigeEgaliteDevis('acompte_intermediaire')).toBe(false)
    expect(exigeEgaliteDevis('solde')).toBe(false)
  })
})
```

- [ ] **Step 2: Lancer les tests pour les voir échouer**

Run: `npm test -w packages/web -- factureLignes.test.js`
Expected: ÉCHEC, `lignesDepuisDevis is not a function`.

- [ ] **Step 3: Implémenter `lignesDepuisDevis`, `ligneAcompte`, `ecartLignes` et `exigeEgaliteDevis` dans `packages/web/src/lib/factureLignes.js`**

Les signatures et les décisions ci-dessus les déterminent. Un `round2(n)`
local, non exporté, pour l'arrondi au centime.

- [ ] **Step 4: Lancer les tests pour les voir passer**

Run: `npm test -w packages/web -- factureLignes.test.js`
Expected: PASS, 14 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/lib/factureLignes.js packages/web/src/lib/factureLignes.test.js
git commit -m "feat(factures) — les lignes se derivent du devis fige"
```

---

### Task 3: Format Qonto

**Files:**
- Create: `packages/web/src/lib/qontoFormat.js`
- Create: `packages/web/src/lib/qontoFormat.test.js`

**Interfaces:**
- Consumes: rien.
- Produces:
  - `TITRE_MAX = 40`
  - `titreTropLong(titre) -> boolean`
  - `champsQonto(ligne) -> { titre, description, quantite, prix_ht, tva }`,
    tous des chaînes prêtes à coller : décimales à point, `quantite` à trois
    décimales au plus sans zéros inutiles, `prix_ht` à deux décimales, `tva`
    en taux décimal (`20` donne `'0.2'`).

**Décisions :**

- `champsQonto` **ne tronque jamais** le titre. Le compteur de l'écran avertit,
  l'utilisateur coupe.
- `unite` ne sort pas de `champsQonto` : Qonto n'a pas ce champ sur une ligne
  de facture, et la spec ne le réclame pas dans la liste des contraintes.
  L'unité reste stockée, pour la relecture dans le Desk.
- `description` sort telle quelle, retours à la ligne compris.

- [ ] **Step 1: Écrire les tests**

```js
import { describe, it, expect } from 'vitest'
import { champsQonto, titreTropLong, TITRE_MAX } from './qontoFormat'

describe('champsQonto', () => {
  it('rend les montants en decimal a point, deux decimales', () => {
    expect(champsQonto({ prix_ht: 1234.5 }).prix_ht).toBe('1234.50')
  })

  it('rend la TVA en taux decimal', () => {
    expect(champsQonto({ tva_pct: 20 }).tva).toBe('0.2')
    expect(champsQonto({ tva_pct: 5.5 }).tva).toBe('0.055')
  })

  it('rend une quantite entiere sans decimales inutiles', () => {
    expect(champsQonto({ quantite: 1 }).quantite).toBe('1')
    expect(champsQonto({ quantite: 2.5 }).quantite).toBe('2.5')
  })

  it('garde les retours a la ligne de la description', () => {
    expect(champsQonto({ description: 'Cadreur\nAssistant' }).description).toBe('Cadreur\nAssistant')
  })

  it('ne tronque jamais le titre', () => {
    const long = 'A'.repeat(60)
    expect(champsQonto({ titre: long }).titre).toBe(long)
  })

  it('rend un montant negatif tel quel', () => {
    expect(champsQonto({ prix_ht: -250 }).prix_ht).toBe('-250.00')
  })
})

describe('titreTropLong', () => {
  it('accepte un titre de 40 caracteres et refuse 41', () => {
    expect(TITRE_MAX).toBe(40)
    expect(titreTropLong('A'.repeat(40))).toBe(false)
    expect(titreTropLong('A'.repeat(41))).toBe(true)
  })

  it('compte les caracteres accentues pour un', () => {
    expect(titreTropLong('É'.repeat(40))).toBe(false)
  })
})
```

- [ ] **Step 2: Lancer les tests pour les voir échouer**

Run: `npm test -w packages/web -- qontoFormat.test.js`
Expected: ÉCHEC, `champsQonto is not a function`.

- [ ] **Step 3: Implémenter `packages/web/src/lib/qontoFormat.js`**

Pour le comptage de caractères, `[...titre].length` et non `titre.length` :
un accent composé compterait double en unités UTF-16.

- [ ] **Step 4: Lancer les tests pour les voir passer**

Run: `npm test -w packages/web -- qontoFormat.test.js`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/lib/qontoFormat.js packages/web/src/lib/qontoFormat.test.js
git commit -m "feat(factures) — le format que Qonto attend"
```

---

### Task 4: Plan de facturation

**Files:**
- Create: `packages/web/src/lib/planFacturation.js`
- Create: `packages/web/src/lib/planFacturation.test.js`

**Interfaces:**
- Consumes: rien.
- Produces:
  - `pctFacture(facture, totalHTFinal) -> number`, le pourcentage du devis que
    représente `facture.montant_ht`, arrondi au dixième. `0` si
    `totalHTFinal <= 0`.
  - `resteARepartir(factures, totalHTFinal) -> { pctTotal, pctReste, depasse }`.
    `pctTotal` = somme des pourcentages des factures, **les annulées exclues** ;
    `pctReste` = `100 - pctTotal` ; `depasse` = `pctTotal > 100`.
  - `pctDepart(type, acomptePct) -> number`, le pourcentage de départ proposé
    par type de facture.

**Décisions :**

- **Les factures annulées ne comptent pas.** Une facture annulée ne consomme
  pas le devis, et la laisser dans la somme bloquerait Hugo après une erreur
  de saisie.
- **`pctReste` peut être négatif.** C'est ce que l'écran affiche, et
  `depasse` est ce qui refuse l'émission. Deux informations, pas une.
- **En dessous de 100, rien ne bloque.** La spec le dit : un solde peut rester
  à poser.
- `pctDepart` reprend ce que `FacturesTab.jsx:655` calcule déjà dans
  `defaultPctForType` : acompte = `acomptePct`, solde = `100 - acomptePct`,
  globale = 100, acompte intermédiaire = `acomptePct`. Elle remplace
  `defaultPctForType`, qui disparaît en tâche 6.

- [ ] **Step 1: Écrire les tests**

```js
import { describe, it, expect } from 'vitest'
import { pctFacture, resteARepartir, pctDepart } from './planFacturation'

describe('pctFacture', () => {
  it('rend le pourcentage du devis, arrondi au dixieme', () => {
    expect(pctFacture({ montant_ht: 300 }, 1000)).toBe(30)
    expect(pctFacture({ montant_ht: 333 }, 1000)).toBe(33.3)
  })

  it('rend 0 sans devis chiffre', () => {
    expect(pctFacture({ montant_ht: 300 }, 0)).toBe(0)
  })
})

describe('resteARepartir', () => {
  it('somme les pourcentages et rend le reste', () => {
    const r = resteARepartir([{ montant_ht: 300 }, { montant_ht: 400 }], 1000)
    expect(r.pctTotal).toBe(70)
    expect(r.pctReste).toBe(30)
    expect(r.depasse).toBe(false)
  })

  it('exclut les factures annulees', () => {
    const r = resteARepartir(
      [{ montant_ht: 300 }, { montant_ht: 900, statut: 'annulee' }],
      1000,
    )
    expect(r.pctTotal).toBe(30)
  })

  it('signale le depassement et rend un reste negatif', () => {
    const r = resteARepartir([{ montant_ht: 800 }, { montant_ht: 400 }], 1000)
    expect(r.depasse).toBe(true)
    expect(r.pctReste).toBe(-20)
  })

  it('ne depasse pas a exactement 100', () => {
    expect(resteARepartir([{ montant_ht: 1000 }], 1000).depasse).toBe(false)
  })

  it('rend un plan vide sans facture', () => {
    expect(resteARepartir([], 1000)).toEqual({ pctTotal: 0, pctReste: 100, depasse: false })
  })
})

describe('pctDepart', () => {
  it('propose l acompte du devis, et son complement pour le solde', () => {
    expect(pctDepart('acompte', 30)).toBe(30)
    expect(pctDepart('acompte_intermediaire', 30)).toBe(30)
    expect(pctDepart('solde', 30)).toBe(70)
  })

  it('propose 100 pour une facture globale', () => {
    expect(pctDepart('globale', 30)).toBe(100)
  })
})
```

- [ ] **Step 2: Lancer les tests pour les voir échouer**

Run: `npm test -w packages/web -- planFacturation.test.js`
Expected: ÉCHEC, `pctFacture is not a function`.

- [ ] **Step 3: Implémenter `packages/web/src/lib/planFacturation.js`**

- [ ] **Step 4: Lancer les tests pour les voir passer**

Run: `npm test -w packages/web -- planFacturation.test.js`
Expected: PASS, 9 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/lib/planFacturation.js packages/web/src/lib/planFacturation.test.js
git commit -m "feat(factures) — le plan de facturation en pourcentages"
```

---

### Task 5: L'éditeur de lignes

**Files:**
- Create: `packages/web/src/features/factures/LignesFacture.jsx`
- Create: `packages/web/src/features/factures/lignesFactureData.js`
- Create: `packages/web/src/features/factures/lignesFactureData.test.js`
- Modify: `packages/web/src/pages/ProjetLayout.jsx` (expose les lignes et
  catégories de devis déjà chargées ; pagine leur chargement)

**Interfaces:**
- Consumes: `lignesDepuisDevis`, `ecartLignes` (tâche 2) ; `titreTropLong`,
  `TITRE_MAX` (tâche 3) ; table `facture_lignes` (tâche 1).
- Produces:
  - `preparerInsert(factureId, lignes) -> Array<Row>`, les lignes prêtes à
    insérer : `facture_id` attaché, `sort_order` renumeroté à partir de 0, les
    champs étrangers à la table écartés, les défauts de la table appliqués.
  - `chargerLignes(factureId) -> Promise<Array<LigneFacture & {id}>>`
  - `remplacerLignes(factureId, lignes) -> Promise<void>`, qui efface puis
    réinsère, en une transaction logique côté client : `delete` puis `insert`,
    l'insert d'abord construit en mémoire pour ne jamais laisser une facture
    sans lignes en cas d'échec de validation.
  - `<LignesFacture factureId devisData synthese onEcart />`, où
    `devisData = { categories, lines, devis }` ou `null`.
  - De `ProjetLayout`, dans le contexte : `devisLinesByDevis` et
    `devisCatsByDevis`, deux objets indexés par `devis_id`.

**Décisions :**

- **`ProjetLayout` expose ce qu'il charge déjà.** Les lignes et catégories de
  devis sont lues à `ProjetLayout.jsx:324` puis jetées dans des `const`. Les
  mettre en `state` et dans `ctx` évite une seconde requête, et garantit que
  la dérivation part exactement des lignes qui ont produit la synthèse
  affichée.
- **La pagination se pose là, pas ailleurs.** Ce `.in('devis_id', dvIds)` sans
  pagination est le seul endroit où la troncature à 1 000 lignes de PostgREST
  peut fausser un chiffre d'argent. Passer par un helper de pagination, trié
  sur `id` qui est unique.
- **La dérivation est un geste, pas un effet de bord.** Un bouton « Reprendre
  le devis » remplace les lignes ; il demande confirmation quand des lignes
  existent déjà, en disant combien seront remplacées.
- **Le bouton dérive selon le type de la facture** : `lignesDepuisDevis` pour
  une facture globale, `ligneAcompte` pour les trois autres. Son libellé le
  dit : « Reprendre le devis » pour la globale, « Poser la ligne d'acompte »
  sinon.
- **Le bandeau d'écart ne s'affiche que là où l'égalité est exigée**, c'est à
  dire sur la facture globale, selon `exigeEgaliteDevis`. Sur un acompte, la
  somme des lignes vaut le montant de la facture et non celui du devis : un
  bandeau y serait un faux signal.
- **Le bandeau d'écart est permanent dès qu'il y a un écart.** Il nomme le
  montant et le sens, sans tiret cadratin : « Les lignes totalisent 12,30 € de
  moins que le devis. »
- **Le compteur de titre** affiche `n/40` et passe en rouge au-delà. Pas de
  troncature, pas de blocage de la saisie : la copie vers Qonto est ce qui
  refuse.

- [ ] **Step 1: Écrire le test de `lignesFactureData`**

Les deux fonctions touchent Supabase ; ce qui se teste sans réseau, c'est la
préparation des lignes à insérer. Test de `preparerInsert(factureId, lignes)`,
exportée du même fichier :

```js
import { describe, it, expect } from 'vitest'
import { preparerInsert } from './lignesFactureData'

describe('preparerInsert', () => {
  it('attache la facture et renumerote sort_order', () => {
    const out = preparerInsert('f1', [
      { titre: 'B', prix_ht: 10, sort_order: 7 },
      { titre: 'A', prix_ht: 20, sort_order: 2 },
    ])
    expect(out.map((l) => l.sort_order)).toEqual([0, 1])
    expect(out.every((l) => l.facture_id === 'f1')).toBe(true)
  })

  it('ne transmet pas les champs absents de la table', () => {
    const out = preparerInsert('f1', [{ titre: 'A', prix_ht: 1, id: 'vieux', devis_id: 'x' }])
    expect(out[0].id).toBeUndefined()
    expect(out[0].devis_id).toBeUndefined()
  })

  it('met les defauts de la table sur une ligne incomplete', () => {
    const out = preparerInsert('f1', [{ titre: 'A', prix_ht: 5 }])
    expect(out[0].quantite).toBe(1)
    expect(out[0].tva_pct).toBe(20)
  })
})
```

- [ ] **Step 2: Lancer le test pour le voir échouer**

Run: `npm test -w packages/web -- lignesFactureData.test.js`
Expected: ÉCHEC, `preparerInsert is not a function`.

- [ ] **Step 3: Implémenter `lignesFactureData.js`**

`preparerInsert(factureId, lignes)`, `chargerLignes(factureId)` et
`remplacerLignes(factureId, lignes)`. Les deux dernières passent par
`supabase` de `../../lib/supabase`.

- [ ] **Step 4: Lancer le test pour le voir passer**

Run: `npm test -w packages/web -- lignesFactureData.test.js`
Expected: PASS, 3 tests.

- [ ] **Step 5: Exposer lignes et catégories de devis depuis `ProjetLayout`**

Deux `useState` de plus, remplis dans le chargement existant, ajoutés à `ctx`
sous `devisLinesByDevis` et `devisCatsByDevis`. Le chargement passe par la
pagination de `lib/pagination.js`, sur `id`.

- [ ] **Step 6: Écrire `LignesFacture.jsx`**

Un tableau éditable à six colonnes, dans cet ordre : titre, description,
quantité, unité, prix HT, TVA. Plus le bouton « Reprendre le devis », le
compteur de titre et le bandeau d'écart. Langage visuel existant du Desk, six pas
typographiques, 44 px de haut sur téléphone. `EtatVide` quand la facture n'a
aucune ligne et qu'aucun devis de référence n'existe : une phrase alignée à
gauche, pas d'icône centrée.

- [ ] **Step 7: Vérifier dans l'app réelle**

Run: `npm run lint && npm test && npm run build`, puis lancer le Desk local et
ouvrir une facture du projet de test.
Expected: lint 0 erreur, tests verts, build vert ; à l'écran, « Reprendre le
devis » remplit les lignes, la somme tombe sur le total du devis, et le
bandeau d'écart apparaît dès qu'un `prix_ht` est modifié à la main. Vérifier
aussi un lot sans devis : l'éditeur propose la saisie, sans erreur console.

- [ ] **Step 8: Commit**

```bash
git add packages/web/src/features/factures packages/web/src/pages/ProjetLayout.jsx
git commit -m "feat(factures) — l editeur de lignes, et la pagination des lignes de devis"
```

---

### Task 6: Copie vers Qonto, objet automatique, reste à répartir

**Files:**
- Create: `packages/web/src/features/factures/CopieQonto.jsx`
- Modify: `packages/web/src/pages/tabs/FacturesTab.jsx`

**Interfaces:**
- Consumes: `champsQonto`, `titreTropLong` (tâche 3) ; `ecartLignes` (tâche 2) ;
  `resteARepartir`, `pctFacture`, `pctDepart` (tâche 4) ;
  `<LignesFacture>` et `chargerLignes` (tâche 5).
- Produces: `<CopieQonto lignes ecart />`.

**Décisions :**

- **La copie se fait champ par champ, pas en bloc.** Qonto saisit une facture
  ligne par ligne dans son interface ; un bloc collé n'aurait nulle part où
  aller. Chaque champ porte son bouton de copie, et les champs sont rangés
  dans l'ordre de l'écran Qonto. C'est le seul format proposé, donc il n'y a
  pas de choix implicite à lever : si Hugo veut un second format, il devient
  un choix explicite et une tâche à part.
- **L'écart bloque la copie, sur la facture globale seulement.** Quand
  `exigeEgaliteDevis(facture.type)` est vrai et que `ecartLignes` n'est pas
  nul, les boutons de copie sont désactivés et le panneau dit pourquoi, en
  nommant le montant.
- **Un titre trop long bloque la copie de ce champ seulement**, et le compteur
  dit lequel.
- **Objet automatique** : `PROJET {project.ref_projet} : {project.title}`,
  proposé à la création d'une facture et modifiable. Vide la référence, on
  tombe sur `PROJET : {title}` : pas de « undefined » à l'écran.
- **Le reste à répartir est permanent dans la modale**, et le bouton
  d'enregistrement refuse quand `depasse` est vrai. En dessous de 100, il
  s'affiche sans bloquer.
- **`defaultPctForType` disparaît** au profit de `pctDepart` de la tâche 4 :
  deux sources pour le même chiffre finiraient par diverger.
- **Le numéro et le lien Qonto ne sont pas à construire.** `factures.numero`
  et `factures.qonto_url` sont déjà saisis dans la modale
  (`FacturesTab.jsx:691` et `:981`). Rien à y ajouter.
- **Les deux tirets cadratins de `FacturesTab.jsx` partent** (lignes 116 et
  1743, tous deux `'—'` comme valeur vide). La règle 1 de `CLAUDE.md` les
  interdit en interface, et le fichier est ouvert ici. Remplacés par une
  chaîne vide.

- [ ] **Step 1: Écrire le test de l'objet automatique**

Dans `packages/web/src/lib/planFacturation.test.js`, pour garder la fonction
avec le reste du plan de facturation :

```js
import { objetFacture } from './planFacturation'

describe('objetFacture', () => {
  it('nomme le projet par sa reference et son titre', () => {
    expect(objetFacture({ ref_projet: '2612NICO', title: 'NICOLLIN' }))
      .toBe('PROJET 2612NICO : NICOLLIN')
  })

  it('omet la reference quand le projet n en a pas', () => {
    expect(objetFacture({ title: 'NICOLLIN' })).toBe('PROJET : NICOLLIN')
  })

  it('rend une chaine vide sans projet', () => {
    expect(objetFacture(null)).toBe('')
  })
})
```

- [ ] **Step 2: Lancer le test pour le voir échouer**

Run: `npm test -w packages/web -- planFacturation.test.js`
Expected: ÉCHEC, `objetFacture is not a function`.

- [ ] **Step 3: Implémenter `objetFacture(project)` dans `planFacturation.js`**

- [ ] **Step 4: Lancer le test pour le voir passer**

Run: `npm test -w packages/web -- planFacturation.test.js`
Expected: PASS, 12 tests.

- [ ] **Step 5: Écrire `CopieQonto.jsx`**

Le panneau de copie, un bouton par champ, l'état désactivé quand l'écart n'est
pas nul. `navigator.clipboard.writeText`, avec un retour visuel bref sur le
bouton qui vient d'être cliqué.

- [ ] **Step 6: Brancher dans `FacturesTab.jsx`**

`<LignesFacture>` et `<CopieQonto>` dans la modale de facture, le reste à
répartir au-dessus du champ de pourcentage, l'objet automatique à la création,
la suppression de `defaultPctForType`, et les deux tirets cadratins.

- [ ] **Step 7: Vérifier dans l'app réelle**

Run: `npm run lint && npm test && npm run build`, puis le Desk local.
Expected: lint 0 erreur, tests verts, build vert. À l'écran : créer une
facture d'acompte sur le projet de test propose l'objet
`PROJET TEST-001 : Festival de test`, le reste à répartir descend quand on
saisit un pourcentage, une seconde facture qui ferait dépasser 100 refuse de
s'enregistrer, et la copie d'un champ met bien la valeur au format Qonto dans
le presse-papiers. Aucun tiret cadratin visible dans l'onglet.

- [ ] **Step 8: Commit**

```bash
git add packages/web/src/features/factures/CopieQonto.jsx packages/web/src/pages/tabs/FacturesTab.jsx packages/web/src/lib/planFacturation.js packages/web/src/lib/planFacturation.test.js
git commit -m "feat(factures) — la copie vers Qonto, et le reste a repartir"
```

---

## Ce que ce plan ne fait pas

- **Il ne pousse aucune migration en production.** `20261212100000_facture_lignes.sql`
  attend que Hugo la nomme dans son message.
- **Il ne touche pas aux factures hors projet** (étape 3), ni au budget réel
  (étape 4), ni à l'attribution des coûts (étape 5), ni à la page Compta
  globale (étape 6). `factures.project_id` reste `NOT NULL`.
- **Il n'émet rien et n'appelle pas Qonto.** Aucun appel réseau vers Qonto, ni
  jeton, ni fonction Edge : la liaison est un chantier séparé, après la refonte
  du budget réel.
- **Il ne génère aucun numéro de facture.** Qonto les génère, Hugo les recolle
  dans le champ existant.
- **Il ne pose pas la contrainte d'unicité sur `fournisseurs(org_id, nom)`** :
  il faut d'abord savoir quels doublons existent en production.
