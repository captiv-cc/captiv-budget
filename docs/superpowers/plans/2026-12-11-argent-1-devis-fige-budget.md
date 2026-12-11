# ARGENT 1 : le devis fige le budget

> **Pour les agents :** SOUS-COMPÉTENCE REQUISE : utiliser
> superpowers:subagent-driven-development ou superpowers:executing-plans pour
> dérouler ce plan tâche par tâche. Les étapes sont en cases à cocher.

**But :** donner un numéro stable à chaque lot de devis, et faire que
l'acceptation d'un devis fige le budget que le budget réel suivra.

**Architecture :** une migration ajoute `numero`, `budget_fige_devis_id` et
`budget_fige_at` sur `devis_lots`, plus une fonction de séquence et un trigger
sur `devis`. Le trigger est obligatoire : un devis passe à `accepte` par trois
chemins, dont deux fonctions Edge qui tournent avec la clé de service
(`devis-public/index.ts:152`, `universign-webhook/index.ts:143`), qu'un garde
écrit en React ne verrait jamais. Côté client, `lib/lots.js` apprend à lire le
figeage et à formater le numéro ; l'interface n'affiche et ne confirme.

**Pile :** Supabase (Postgres, plpgsql), React 18 en `.jsx`, vitest.

**Spec :** `docs/CHANTIER_ARGENT.md`, sections 5, 6 et 7.

## Contraintes globales

- JavaScript pur en `.jsx`. **Jamais de TypeScript** dans `packages/web`.
- Interface et commentaires en français. **Aucun tiret cadratin dans un texte
  d'interface** (libellés, messages, PDF). Libre dans le code.
- Six pas typographiques seulement ; `no-restricted-syntax` refuse toute autre
  valeur que 10 px et 11 px.
- Toute cible tactile `<a>`, `<Link>`, `<NavLink>` porte `cible-tactile` ou
  `style={{ minHeight: 44 }}`.
- **Toute migration qui crée une fonction lui retire `EXECUTE` à `PUBLIC`**,
  puis l'accorde explicitement. Mettre à jour `supabase/tests/securite.sql` si
  le compte `anon` bouge.
- Nommage des migrations : `AAAAMMJJHHMMSS_sujet.sql`, timestamp purement
  numérique. Le CLI **ignore en silence** tout suffixe lettre.
- `npm run lint`, `npm test` et `npm run build` doivent passer. CI verte.
- Les migrations ne sont **pas poussées** par le plan. Hugo les nomme.

## Points de vigilance

Cinq cas que la spec implique sans qu'aucune tâche ne les exerce par défaut.
Chacun reçoit son test dans la tâche qui porte le code.

1. **Deux lots créés dans la même seconde, même organisation.** Deux appels
   concurrents à `prochain_numero_lot` doivent rendre deux numéros différents,
   jamais le même. Test en tâche 1.
2. **Un lot dont le projet n'a pas d'organisation, ou un `lot_id` nul sur un
   devis accepté.** Le trigger ne doit pas lever, juste ne rien faire. Test en
   tâche 2.
3. **Changement de mois entre deux lots.** La séquence repart à 001 en
   janvier, et ne reprend pas la suite de décembre. Test en tâche 1.
4. **Un devis accepté puis refusé.** Le figeage ne bouge pas. Test en tâche 2.
5. **Un lot qui n'a jamais eu de devis accepté.** `pickRefDevis` garde son
   comportement actuel, sans quoi tous les lots d'avant changent de budget du
   jour au lendemain. Test en tâche 3.

---

### Tâche 1 : la séquence et le numéro de lot

**Fichiers :**
- Créer : `supabase/migrations/20261212090000_devis_lots_numero.sql`
- Créer : `supabase/tests/numero_lot.sql`
- Modifier : `packages/web/src/lib/lots.js`
- Créer : `packages/web/src/lib/lots.test.js`

**Interfaces :**
- Produit : `public.prochain_numero_lot(p_org_id uuid) RETURNS text`
- Produit : `formatNumeroDevis(lot, devis) -> string`, exporté de `lib/lots.js`

- [ ] **Étape 1 : écrire le test de format, qui échoue**

```js
// packages/web/src/lib/lots.test.js
import { describe, it, expect } from 'vitest'
import { formatNumeroDevis } from './lots'

describe('formatNumeroDevis', () => {
  it('suffixe le numéro du lot par la version du devis, sur deux chiffres', () => {
    expect(formatNumeroDevis({ numero: 'DE202612-001' }, { version_number: 2 }))
      .toBe('DE202612-001-V02')
  })
  it('rend une chaîne vide quand le lot n’a pas encore de numéro', () => {
    expect(formatNumeroDevis({ numero: null }, { version_number: 1 })).toBe('')
  })
  it('traite une version absente comme la version 1', () => {
    expect(formatNumeroDevis({ numero: 'DE202601-012' }, {})).toBe('DE202601-012-V01')
  })
})
```

- [ ] **Étape 2 : lancer le test et vérifier qu'il échoue**

Lancer : `npm test -w packages/web -- lots.test.js`
Attendu : ÉCHEC, `formatNumeroDevis is not a function`.

- [ ] **Étape 3 : implémenter `formatNumeroDevis(lot, devis)` dans `packages/web/src/lib/lots.js`**

Rend `''` si `lot?.numero` est absent. Sinon `${lot.numero}-V${String(devis?.version_number || 1).padStart(2, '0')}`.

- [ ] **Étape 4 : lancer le test et vérifier qu'il passe**

Lancer : `npm test -w packages/web -- lots.test.js`
Attendu : SUCCÈS, 3 tests.

- [ ] **Étape 5 : écrire la migration**

Dans `20261212090000_devis_lots_numero.sql` :

- `ALTER TABLE public.devis_lots ADD COLUMN IF NOT EXISTS numero text;`
- `CREATE UNIQUE INDEX IF NOT EXISTS devis_lots_numero_key ON public.devis_lots (numero) WHERE numero IS NOT NULL;`
- `public.prochain_numero_lot(p_org_id uuid) RETURNS text`, `SECURITY DEFINER`,
  `SET search_path = public, pg_temp`. Elle prend un verrou consultatif de
  transaction sur `hashtextextended(p_org_id::text || to_char(now(), 'YYYYMM'), 0)`,
  puis rend `'DE' || to_char(now(), 'YYYYMM') || '-' || lpad(suite::text, 3, '0')`
  où `suite` est le plus grand suffixe déjà pris pour ce préfixe dans cette
  organisation, plus un. Le périmètre d'une organisation se lit par
  `devis_lots` joint à `projects`, `devis_lots` n'ayant pas d'`org_id`.
- `REVOKE EXECUTE ON FUNCTION public.prochain_numero_lot(uuid) FROM PUBLIC;`
- `GRANT EXECUTE ON FUNCTION public.prochain_numero_lot(uuid) TO authenticated;`
- Numérotation rétroactive : chaque lot sans numéro en reçoit un, par
  `created_at` croissant puis `id`, sur le mois de sa création.

- [ ] **Étape 6 : écrire le test SQL, qui couvre les vigilances 1 et 3**

Dans `supabase/tests/numero_lot.sql` : deux appels successifs dans la même
transaction rendent deux numéros différents ; un appel après
`SET LOCAL timezone` et un lot de janvier repart à `-001` ; le format répond à
`^DE\d{6}-\d{3}$`.

- [ ] **Étape 7 : appliquer et lancer les tests sur la pile locale**

Lancer : `supabase db reset` puis
`docker exec -i supabase_db_captiv-budget psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f supabase/tests/numero_lot.sql`
Attendu : aucune erreur.

- [ ] **Étape 8 : vérifier que le compte anon n'a pas bougé**

Lancer : `npm run test:db`
Attendu : SUCCÈS. `prochain_numero_lot` est accordée à `authenticated` seul,
donc le compte de `securite.sql` ne change pas. S'il change, c'est que le
`REVOKE` manque.

- [ ] **Étape 9 : commit**

```bash
git add supabase/migrations/20261212090000_devis_lots_numero.sql supabase/tests/numero_lot.sql packages/web/src/lib/lots.js packages/web/src/lib/lots.test.js
git commit -m "feat(devis) — chaque lot porte un numéro"
```

---

### Tâche 2 : le figeage, posé par la base

**Fichiers :**
- Créer : `supabase/migrations/20261212091000_devis_lots_figeage.sql`
- Créer : `supabase/tests/figeage_budget.sql`

**Interfaces :**
- Produit : `devis_lots.budget_fige_devis_id uuid`, `devis_lots.budget_fige_at timestamptz`
- Produit : trigger `devis_fige_budget_lot` sur `public.devis`

- [ ] **Étape 1 : écrire le test SQL, qui échoue**

Dans `supabase/tests/figeage_budget.sql`, quatre cas, chacun levant une
exception s'il n'est pas vérifié :

1. Un devis V1 passé à `accepte` pose `budget_fige_devis_id = son id` et
   `budget_fige_at` non nul sur son lot.
2. Un devis V2 du même lot passé à `accepte` **ne déplace pas** le figeage :
   il reste sur la V1. (Le déplacement est une décision de Hugo dans
   l'interface, tâche 4.)
3. Le même devis repassé à `refuse` laisse le figeage intact. Vigilance 4.
4. Un devis dont `lot_id` est nul passé à `accepte` ne lève pas et ne touche
   rien. Vigilance 2.

- [ ] **Étape 2 : lancer le test et vérifier qu'il échoue**

Lancer : `docker exec -i supabase_db_captiv-budget psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f supabase/tests/figeage_budget.sql`
Attendu : ÉCHEC, colonne `budget_fige_devis_id` inconnue.

- [ ] **Étape 3 : écrire la migration**

- Les deux colonnes, `budget_fige_devis_id uuid REFERENCES public.devis(id) ON DELETE SET NULL`
  et `budget_fige_at timestamptz`.
- `public.devis_fige_budget_lot()` en `TRIGGER`, `SECURITY DEFINER`,
  `SET search_path = public, pg_temp`, avec son `REVOKE ... FROM PUBLIC`.
  Elle pose le figeage **seulement si `budget_fige_devis_id` est nul** et si
  `NEW.lot_id` ne l'est pas.
- `CREATE TRIGGER devis_fige_budget_lot AFTER UPDATE OF status ON public.devis
  FOR EACH ROW WHEN (NEW.status = 'accepte' AND OLD.status IS DISTINCT FROM 'accepte')
  EXECUTE FUNCTION public.devis_fige_budget_lot();`
- Reprise de l'existant : chaque lot qui a déjà un devis accepté reçoit son
  figeage sur le **dernier accepté**, c'est-à-dire la plus haute
  `version_number` parmi les `accepte`, ce qui reproduit `pickRefDevis`
  aujourd'hui et ne change donc aucun budget.

`SECURITY DEFINER` est nécessaire : les fonctions Edge écrivent avec la clé de
service, mais une acceptation faite depuis le Desk passe par la RLS de
`devis_lots`, que le trigger doit pouvoir franchir.

- [ ] **Étape 4 : lancer le test et vérifier qu'il passe**

Lancer : `supabase db reset` puis le même `psql -f supabase/tests/figeage_budget.sql`
Attendu : aucune erreur, les quatre cas passent.

- [ ] **Étape 5 : vérifier le compte anon**

Lancer : `npm run test:db`
Attendu : SUCCÈS, compte inchangé.

- [ ] **Étape 6 : commit**

```bash
git add supabase/migrations/20261212091000_devis_lots_figeage.sql supabase/tests/figeage_budget.sql
git commit -m "feat(devis) — l'acceptation fige le budget du lot, depuis la base"
```

---

### Tâche 3 : `pickRefDevis` respecte le figeage

**Fichiers :**
- Modifier : `packages/web/src/lib/lots.js:53-70`
- Modifier : `packages/web/src/lib/lots.test.js`

**Interfaces :**
- Consomme : `devis_lots.budget_fige_devis_id` (tâche 2)
- Produit : `pickRefDevis(lotDevis, lot)` ; `lot` est un nouveau second
  argument, facultatif
- Produit : `devisAccepteApresFigeage(lotDevis, lot) -> devis | null`
  (même ordre d'arguments que `pickRefDevis`, pour qu'on ne les inverse pas)

- [ ] **Étape 1 : écrire les tests, qui échouent**

```js
describe('pickRefDevis avec figeage', () => {
  const v1 = { id: 'a', version_number: 1, status: 'accepte' }
  const v2 = { id: 'b', version_number: 2, status: 'accepte' }

  it('rend le devis figé quand le lot en porte un', () => {
    expect(pickRefDevis([v1, v2], { budget_fige_devis_id: 'a' })).toBe(v1)
  })
  it('garde le comportement actuel quand le lot n’est pas figé', () => {
    expect(pickRefDevis([v1, v2], { budget_fige_devis_id: null })).toBe(v2)
  })
  it('garde le comportement actuel sans second argument', () => {
    expect(pickRefDevis([v1, v2])).toBe(v2)
  })
  it('retombe sur le comportement actuel si le devis figé a disparu', () => {
    expect(pickRefDevis([v1, v2], { budget_fige_devis_id: 'zzz' })).toBe(v2)
  })
})

describe('devisAccepteApresFigeage', () => {
  it('signale une version acceptée plus récente que celle figée', () => {
    expect(devisAccepteApresFigeage([v1, v2], { budget_fige_devis_id: 'a' })).toBe(v2)
  })
  it('rend null quand la version figée est la plus récente acceptée', () => {
    expect(devisAccepteApresFigeage([v1, v2], { budget_fige_devis_id: 'b' })).toBe(null)
  })
  it('rend null quand le lot n’est pas figé', () => {
    expect(devisAccepteApresFigeage([v1, v2], { budget_fige_devis_id: null })).toBe(null)
  })
})
```

Les trois derniers cas de `pickRefDevis` couvrent la vigilance 5.

- [ ] **Étape 2 : lancer et vérifier l'échec**

Lancer : `npm test -w packages/web -- lots.test.js`
Attendu : ÉCHEC.

- [ ] **Étape 3 : modifier `pickRefDevis` et ajouter `devisAccepteApresFigeage`**

`pickRefDevis` gagne un second paramètre `lot`. Si `lot?.budget_fige_devis_id`
désigne un devis présent dans la liste, elle le rend. Sinon, le corps actuel,
inchangé.

`devisAccepteApresFigeage` rend le devis accepté dont `version_number` dépasse
celle du devis figé, le plus élevé s'il y en a plusieurs ; `null` sinon.

- [ ] **Étape 4 : lancer et vérifier le succès**

Lancer : `npm test -w packages/web -- lots.test.js`
Attendu : SUCCÈS.

- [ ] **Étape 5 : passer le `lot` aux appels existants**

Lancer : `grep -rn "pickRefDevis(" packages/web/src --include='*.jsx'`
Chaque appel reçoit son `lot` en second argument.

- [ ] **Étape 6 : vérifier l'ensemble**

Lancer : `npm test -w packages/web && npm run lint -w packages/web`
Attendu : SUCCÈS, 0 erreur de lint.

- [ ] **Étape 7 : commit**

```bash
git add packages/web/src/lib/lots.js packages/web/src/lib/lots.test.js packages/web/src/pages packages/web/src/features
git commit -m "feat(budget) — le budget réel suit le devis figé, pas le dernier"
```

---

### Tâche 4 : l'interface affiche, confirme et avertit

**Fichiers :**
- Modifier : `packages/web/src/pages/tabs/DevisTab.jsx`
- Modifier : `packages/web/src/pages/DevisEditor.jsx:113-119`
- Modifier : `packages/web/src/lib/lots.test.js`

**Interfaces :**
- Consomme : `formatNumeroDevis` (tâche 1), `devisAccepteApresFigeage` (tâche 3)
- Produit : `messageDeplacementBudget(lot, devisFige, devisPlusRecent) -> string`

- [ ] **Étape 1 : écrire le test du message, qui échoue**

```js
it('nomme les deux versions et dit ce que le budget devient', () => {
  const m = messageDeplacementBudget(
    { numero: 'DE202612-001' },
    { version_number: 1 },
    { version_number: 3 },
  )
  expect(m).toContain('DE202612-001-V01')
  expect(m).toContain('DE202612-001-V03')
  expect(m).not.toContain('—')   // aucun tiret cadratin dans l'interface
})
```

- [ ] **Étape 2 : lancer et vérifier l'échec**

Lancer : `npm test -w packages/web -- lots.test.js`
Attendu : ÉCHEC.

- [ ] **Étape 3 : implémenter `messageDeplacementBudget(lot, devisFige, devisPlusRecent)` dans `lib/lots.js`**

Une phrase sobre, en français, sans tiret cadratin, nommant les deux versions
par `formatNumeroDevis` et disant que le budget réel suivra la nouvelle.

- [ ] **Étape 4 : lancer et vérifier le succès**

Lancer : `npm test -w packages/web -- lots.test.js`
Attendu : SUCCÈS.

- [ ] **Étape 5 : afficher le numéro dans `DevisTab.jsx`**

Le numéro du lot suffixé de la version, par `formatNumeroDevis`, à côté du
titre du lot et dans l'en-tête de chaque devis.

- [ ] **Étape 6 : poser la bannière de déplacement dans `DevisTab.jsx`**

Quand `devisAccepteApresFigeage` rend un devis, une bannière propose de
déplacer le budget, avec `messageDeplacementBudget` pour texte. Confirmer
écrit `budget_fige_devis_id` et `budget_fige_at` sur le lot. **Traiter une
liste vide en retour de `.select()` comme un échec**, la RLS refusant en
silence avec `error: null`.

- [ ] **Étape 7 : avertir au déverrouillage dans `DevisEditor.jsx`**

Quand `editLocked` est levé par l'utilisateur et que le lot porte des
`factures`, afficher un avertissement nommant les factures concernées. Il
n'empêche rien.

- [ ] **Étape 8 : vérifier à l'écran**

Lancer le serveur par `preview_start {name: "web"}`, ouvrir un projet du seed,
vérifier : le numéro s'affiche, la bannière apparaît après acceptation d'une
V2, l'avertissement apparaît au déverrouillage. Capture à l'appui.

- [ ] **Étape 9 : vérifier l'ensemble**

Lancer : `npm run lint -w packages/web && npm test && npm run build`
Attendu : 0 erreur de lint, tous les tests passent, build réussi.

- [ ] **Étape 10 : commit**

```bash
git add packages/web/src
git commit -m "feat(devis) — le numéro s'affiche, le déplacement de budget se confirme"
```
