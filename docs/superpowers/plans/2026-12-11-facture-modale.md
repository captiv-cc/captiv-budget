# La modale de facture refaite, plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remplacer la modale unique de facture par trois écrans courts, poser
une prévision, émettre, modifier, et rendre la suppression atteignable là où
Hugo la cherchait.

**Architecture:** Toute la logique de montant descend dans
`lib/planFacturation.js`, en fonctions pures testables, parce que le projet
n'a pas de `@testing-library` et qu'un composant ne se teste donc pas. Les
trois écrans partagent un seul bloc de montant et une seule confirmation de
suppression. Deux migrations : une colonne sur `factures`, et le bon de
commande qui sort du trigger qui verrouille les colonnes administratives
d'un projet.

**Tech Stack:** React 18 en JS pur (`.jsx`), Vite, vitest, Supabase.

**Spec:** `docs/superpowers/specs/2026-12-11-facture-modale-design.md`

## Global Constraints

- `packages/web` est en JS pur, en `.jsx`. **Ne pas introduire TypeScript.**
- Tout en français, interface et commentaires. **Jamais de tiret cadratin dans
  un texte d'interface**, libre dans le code et les commentaires.
- L'échelle typographique à six pas de `src/index.css` : 10, 11, 12, 14, 16,
  20 px. Une règle `no-restricted-syntax` refuse toute autre valeur libre.
- 44 px de haut minimum pour tout contrôle tactile.
- Migrations nommées `AAAAMMJJHHMMSS_sujet.sql`, timestamp purement numérique,
  **jamais de suffixe lettre** : le CLI les ignore en silence.
- **Aucun `db push` sans que Hugo nomme la migration dans son message.**
- Tout nouveau fichier `supabase/tests/*.sql` doit être ajouté à la liste
  codée en dur de `test:db` dans `package.json`, sinon il ne tourne jamais.
- `npm run lint` à zéro erreur et `npm run build` vert à chaque tâche.
- Le schéma de référence est la base locale ou les migrations de décembre.
  **`supabase/schema_prod.sql` est en retard sur `factures`.**

## Review Focus

1. **Un lot sans devis de référence, ou un devis à 0 €** : le pourcentage n'a
   pas de base. Les conversions doivent rendre `null` et l'écran afficher les
   euros seuls, jamais `NaN` ni `Infinity`. *Test en tâche 3.*
2. **Un montant négatif** : `clientNouveau.js` l'accepte déjà, « c'est un
   avoir ». Le reste à répartir et le solde doivent le traverser sans
   basculer en dépassement. *Test en tâche 3.*
3. **Une facture hors lot** (`lot_id` nul, cas commenté en base) : pas de
   devis, donc pas de pourcentage ni de blocage à 100 %. L'écran 1 doit
   rester utilisable, et les conversions rendre zéro, pas `NaN`. *Test en
   tâche 3.*
4. **Le BC refusé par la base** : PostgREST rend zéro ligne **sans erreur**.
   L'écran doit détecter l'absence de mise à jour et le dire, jamais laisser
   croire que c'est passé. *Test en tâche 2 (SQL) et vérification à l'écran
   en tâche 7.*
5. **Un délai de paiement à zéro ou vide** : `dateEcheance` rend `null` quand
   `delai` est falsy, donc un paiement comptant n'a pas d'échéance. Zéro doit
   donner une échéance au jour même, vide doit donner `null`. *Test en
   tâche 3.*

---

## Structure des fichiers

| Fichier | Responsabilité |
|---|---|
| `supabase/seed.sql` | gagne clients, un second lot, factures et lignes |
| `supabase/migrations/<ts>_factures_bon_commande.sql` | la colonne |
| `supabase/migrations/<ts>_projects_bon_commande_projet_info.sql` | le trigger |
| `supabase/tests/factures_bon_commande.sql` | les deux, et les sept colonnes qui restent verrouillées |
| `lib/planFacturation.js` | toute l'arithmétique du montant, pure |
| `lib/factureStatuts.js` | libellés raccourcis, `dateEcheance` corrigée |
| `features/factures/MontantFacture.jsx` | le bloc montant, partagé par les trois écrans |
| `features/factures/PrevisionModal.jsx` | écran 1 |
| `features/factures/FactureModal.jsx` | écrans 2 et 3, sorti de `FacturesTab.jsx` |
| `features/factures/ConfirmSuppression.jsx` | la confirmation, partagée |
| `pages/tabs/FacturesTab.jsx` | branche les trois écrans, perd la modale |
| `pages/Compta.jsx` | corbeille admin, contrôle de statut |

---

## Task 1: Le jeu de test

Sans factures en base, rien de ce plan ne se vérifie. Première tâche.

**Files:**
- Modify: `supabase/seed.sql`

**Interfaces:**
- Produces: un projet `33333333-…-333333333333` avec **deux** lots, un client,
  et quatre factures couvrant les quatre statuts, dont une hors projet et une
  hors lot.

- [ ] **Step 1: Lire la règle du code avant d'écrire une ligne de seed**

Lire `lib/factureLignes.js` (`lignesDepuisDevis`, `ligneAcompte`) et
`lib/planFacturation.js`. Les montants et les lignes du seed doivent être ceux
que ces fonctions produiraient. Un seed écrit à la main valide un chemin que
personne n'emprunte.

- [ ] **Step 2: Ajouter au seed, après le bloc `devis`**

Un `clients` (raison sociale, SIRET, numéro de TVA, adresse de facturation,
`org_id` du seed). Un second `devis_lots` sur le même projet, avec son devis,
pour que le sélecteur de lot ait de quoi choisir. Puis quatre `factures` :
une `planifiee` avec `date_emission` dans le futur, une `emise` échue (donc
en retard par dérivation), une `reglee`, une `annulee`. Une cinquième sans
`project_id`, avec `org_id` et `client_id`. Une sixième avec `lot_id` nul sur
le projet. Les `facture_lignes` de la globale sont celles que
`lignesDepuisDevis` rendrait.

- [ ] **Step 3: Rejouer et compter**

Run: `supabase db reset && docker exec supabase_db_captiv-budget psql -U postgres -d postgres -tAc "SELECT statut, count(*) FROM factures GROUP BY statut ORDER BY 1;"`
Expected: quatre statuts présents, six factures au total.

- [ ] **Step 4: Vérifier à l'écran**

Ouvrir `/projets/33333333-3333-3333-3333-333333333333/factures` et `/compta`.
Expected: les deux écrans affichent des factures, le compteur « en retard »
de `/compta` est non nul.

- [ ] **Step 5: Commit**

```bash
git add supabase/seed.sql
git commit -m "test(seed) — des factures, un client et un second lot"
```

---

## Task 2: Les deux migrations

**Files:**
- Create: `supabase/migrations/<ts>_factures_bon_commande.sql`
- Create: `supabase/migrations/<ts>_projects_bon_commande_projet_info.sql`
- Create: `supabase/tests/factures_bon_commande.sql`
- Modify: `package.json` (liste `test:db`)

**Interfaces:**
- Produces: `factures.bon_commande text`, et
  `projects.bon_commande` écrivable par `can_edit_outil(id,'projet_info')`.

- [ ] **Step 1: Écrire le test SQL, qui doit échouer**

Cinq cas dans `supabase/tests/factures_bon_commande.sql`, sur le modèle de
`supabase/tests/budget_reel_tiers.sql` :

1. `factures.bon_commande` existe, texte, nullable.
2. La reprise a recopié `projects.bon_commande` sur les factures
   **planifiées seulement** : une facture émise du même projet garde le sien.
3. `projects.bon_commande` n'est plus remis par le trigger pour un compte qui
   a `projet_info` en écriture. **Écrit au niveau supérieur du script, pas
   dans un bloc `DO`** : dans un `DO` appartenant au superutilisateur, le
   refus ne se produit pas et le cas passe à tort.
4. Les **sept** autres colonnes administratives restent verrouillées pour ce
   même compte : `org_id`, `client_id`, `status`, `archived_at`, `ref_projet`,
   `date_devis`, `note_prod`.
5. Le commentaire du trigger a été mis à jour et ne dit plus « jamais
   l'administratif » sans nuance.

- [ ] **Step 2: Ajouter `factures_bon_commande` à la liste de `test:db`**

Dans `package.json` ligne 20, dans la boucle `for f in …`.

- [ ] **Step 3: Lancer, vérifier l'échec**

Run: `npm run test:db`
Expected: ÉCHEC sur le cas 1, « factures.bon_commande n'existe pas ».

- [ ] **Step 4: Écrire `<ts>_factures_bon_commande.sql`**

`ALTER TABLE public.factures ADD COLUMN IF NOT EXISTS bon_commande text;`
puis l'`UPDATE` de reprise depuis `projects.bon_commande`, restreint à
`statut = 'planifiee'`. Aucune fonction créée, donc aucun `REVOKE`.

- [ ] **Step 5: Écrire `<ts>_projects_bon_commande_projet_info.sql`**

`CREATE OR REPLACE FUNCTION public.projects_guard_admin_cols()` à l'identique,
**moins la ligne `NEW.bon_commande := OLD.bon_commande`**, plus un
`RAISE EXCEPTION` avec `ERRCODE = '42501'` quand `bon_commande` change et que
`can_edit_outil(NEW.id,'projet_info')` est faux. Garder l'early return sur
`auth.uid() IS NULL`. Remplacer le commentaire interne qui énonce la règle.
La fonction existe déjà : `CREATE OR REPLACE` ne change pas ses droits, donc
pas de `REVOKE` à rajouter, mais le vérifier avec le cas 6 de
`supabase/tests/securite.sql`, qui compte les fonctions ouvertes à `anon`.

- [ ] **Step 6: Rejouer et vérifier**

Run: `supabase db reset && npm run test:db`
Expected: tous les cas OK, et `securite` annonce toujours **56** fonctions
exécutables par `anon`.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations supabase/tests/factures_bon_commande.sql package.json
git commit -m "feat(factures) — le bon de commande, et qui a le droit d y toucher"
```

---

## Task 3: L'arithmétique du montant

**Files:**
- Modify: `packages/web/src/lib/planFacturation.js`
- Modify: `packages/web/src/lib/planFacturation.test.js`
- Modify: `packages/web/src/lib/factureStatuts.js`
- Modify: `packages/web/src/lib/factureStatuts.test.js`

**Interfaces:**
- Consumes: `resteARepartir`, `pctFacture`, `pctDepart`, déjà là.
- Produces:
  - `montantDepuisPct(pct, totalHT) -> number|null`
  - `pctDepuisMontant(montantHT, totalHT) -> number|null`
  - `resteEnEuros(factures, totalHT, idCourante) -> number`
  - `montantSolde(factures, totalHT, idCourante) -> number`
  - `TYPES` aux libellés raccourcis
  - `dateEcheance(dateDepart, delai)` qui distingue zéro et vide

- [ ] **Step 1: Écrire les tests qui échouent**

Dans `planFacturation.test.js` :

```js
it('rend null quand il n y a pas de base de calcul', () => {
  expect(pctDepuisMontant(10000, 0)).toBeNull()
  expect(pctDepuisMontant(10000, null)).toBeNull()
  expect(montantDepuisPct(50, 0)).toBeNull()
})

it('convertit dans les deux sens, sur l exemple de Hugo', () => {
  expect(pctDepuisMontant(10000, 17783)).toBeCloseTo(56.2, 1)
  expect(montantDepuisPct(30, 17783)).toBeCloseTo(5334.9, 2)
})

it('ne plafonne pas le pourcentage a 100', () => {
  expect(pctDepuisMontant(20000, 17783)).toBeCloseTo(112.5, 1)
})

it('calcule le reste en euros, jamais par le pourcentage arrondi', () => {
  // 10 000 € sur 17 783 € : le solde est 7 783 €, pas 7 788,95 € que
  // donnerait 43,8 % arrondi au dixieme.
  const factures = [{ id: 'a', montant_ht: 10000, statut: 'emise' }]
  expect(resteEnEuros(factures, 17783)).toBe(7783)
  expect(montantSolde(factures, 17783)).toBe(7783)
})

it('exclut les annulees et la facture en cours d edition', () => {
  const factures = [
    { id: 'a', montant_ht: 10000, statut: 'emise' },
    { id: 'b', montant_ht: 5000, statut: 'annulee' },
    { id: 'c', montant_ht: 2000, statut: 'planifiee' },
  ]
  expect(resteEnEuros(factures, 17783, 'c')).toBe(7783)
})

it('traverse un avoir sans basculer en depassement', () => {
  const factures = [
    { id: 'a', montant_ht: 10000, statut: 'emise' },
    { id: 'b', montant_ht: -2000, statut: 'emise' },
  ]
  expect(resteEnEuros(factures, 17783)).toBe(9783)
})

it('rend le total quand il n y a aucune facture', () => {
  expect(montantSolde([], 17783)).toBe(17783)
})

it('survit a une facture hors lot, sans devis de reference', () => {
  // lot_id nul : pas de devis, donc pas de base. Zero, pas NaN.
  expect(resteEnEuros([], 0)).toBe(0)
  expect(montantSolde([], null)).toBe(0)
})
```

Dans `factureStatuts.test.js` :

```js
it('un delai de zero donne une echeance au jour meme', () => {
  expect(dateEcheance('2027-01-15', 0)).toBe('2027-01-15')
})

it('un delai absent ne donne pas d echeance', () => {
  expect(dateEcheance('2027-01-15', null)).toBeNull()
  expect(dateEcheance('2027-01-15', '')).toBeNull()
})

it('les libelles des types sont raccourcis', () => {
  expect(TYPES.find((t) => t.key === 'acompte').label).toBe('Acompte')
  expect(TYPES.find((t) => t.key === 'solde').label).toBe('Solde')
})
```

- [ ] **Step 2: Lancer, vérifier l'échec**

Run: `npx vitest run src/lib/planFacturation.test.js src/lib/factureStatuts.test.js`
Expected: ÉCHEC, « montantDepuisPct is not a function ».

- [ ] **Step 3: Implémenter les quatre fonctions dans `planFacturation.js`**

`montantDepuisPct` et `pctDepuisMontant` rendent `null` quand le total n'est
pas un nombre strictement positif. `resteEnEuros` somme `montant_ht` des
factures vivantes, l'id courant exclu, et soustrait du total ; il n'appelle
**pas** `pctFacture`, dont l'arrondi au dixième est la cause du défaut.
`montantSolde` est `Math.max(0, resteEnEuros(...))` arrondi au centime.

Ne pas toucher à `pctDepart`, dont un test épingle `pctDepart('solde', 30) === 70`.

- [ ] **Step 4: Raccourcir les libellés et corriger `dateEcheance`**

Dans `factureStatuts.js` : « Acompte initial » devient « Acompte », « Solde
final » devient « Solde ». Les **clés ne bougent pas**, le CHECK de la base
ne les accepte que telles quelles. Dans `dateEcheance`, remplacer le test de
véracité sur `delai` par un test sur `null`/`''`/`undefined`.

- [ ] **Step 5: Lancer la suite entière**

Run: `npm test`
Expected: tous verts. Si un test épingle un ancien libellé, le corriger : la
liste de Hugo fait foi.

- [ ] **Step 6: Commit**

```bash
git add packages/web/src/lib
git commit -m "feat(factures) — le montant dans les deux unites, et le solde en euros exacts"
```

---

## Task 4: Le bloc montant partagé

**Files:**
- Create: `packages/web/src/features/factures/MontantFacture.jsx`

**Interfaces:**
- Consumes: les quatre fonctions de la tâche 3.
- Produces: `<MontantFacture montantHT devisHT factures idCourante type onChange lectureSeule />`,
  qui rend `onChange(montantHT)` et rien d'autre. Composant contrôlé, comme
  `ChampsFacture`.

- [ ] **Step 1: Écrire le composant**

Deux champs liés, euros et pourcentage, aucun maître : éditer l'un recalcule
l'autre. Pastilles de pourcentages courants. Sous les champs, le reste à
répartir en euros **et** en pourcentage. Aucun plafond sur le champ
pourcentage. Quand `devisHT` n'est pas un nombre positif, le champ
pourcentage et le reste disparaissent : il n'y a pas de base, et un champ qui
ne peut rien calculer est pire qu'absent. `lectureSeule` rend les montants
sans champ de saisie, pour l'écran 2 quand il vient d'une prévision.

Respecter l'échelle à six pas et le plancher de 44 px.

- [ ] **Step 2: Lint et build**

Run: `cd packages/web && npx eslint src && npm run build`
Expected: 0 erreur, build vert.

- [ ] **Step 3: Commit**

```bash
git add packages/web/src/features/factures/MontantFacture.jsx
git commit -m "feat(factures) — un seul bloc montant pour les trois ecrans"
```

---

## Task 5: Écran 1, poser une prévision

**Files:**
- Create: `packages/web/src/features/factures/PrevisionModal.jsx`
- Modify: `packages/web/src/pages/tabs/FacturesTab.jsx`

**Interfaces:**
- Consumes: `MontantFacture`, `montantSolde`, `objetFacture`, `pctDepart`.
- Produces: `<PrevisionModal projet lots factures facture onClose onSaved />`.

- [ ] **Step 1: Écrire l'écran**

Cinq champs dans l'ordre : Lot (**toujours visible**, avec l'option « Hors
lot »), Type, Montant (le composant de la tâche 4), Prévue le, Bon de
commande. Choisir « Solde » préremplit le montant avec `montantSolde`.
Le statut n'est pas un champ : l'insertion porte `statut: 'planifiee'`.

L'insertion porte aussi, **sans les montrer** : `objet` via `objetFacture`,
et `tva_pct` repris de `devis.tva_rate`. Sans le premier, le tableau de bord
du projet imprime la clé brute du type ; sans le second, `montant_ttc`, qui
est une colonne générée, est faux dès qu'un devis n'est pas à 20 %.

« Prévue le » va dans `date_emission`.

Au-delà de 100 %, afficher le dépassement sans bloquer. C'est l'émission qui
refuse, pas la prévision.

- [ ] **Step 2: Brancher le bouton « Poser une prévision » dans l'en-tête**

À côté de « Nouvelle facture ». Le crayon sur une facture `planifiee` ouvre
cet écran.

- [ ] **Step 3: Vérifier à l'écran**

Lancer l'app, ouvrir l'onglet Factures du projet de test.
Expected: poser une prévision à 10 000 € affiche 56,2 % ; choisir « Solde »
préremplit 7 783 € ; le sélecteur de lot propose « Hors lot » ; la ligne
apparaît dans la liste en « Planifiée ».

- [ ] **Step 4: Vérifier en base ce que personne n'a saisi**

Run: `docker exec supabase_db_captiv-budget psql -U postgres -d postgres -tAc "SELECT objet, tva_pct, montant_ttc, date_emission FROM factures ORDER BY created_at DESC LIMIT 1;"`
Expected: objet non vide, `tva_pct` celui du devis, `montant_ttc` cohérent.

- [ ] **Step 5: Lint, build, suite**

Run: `cd packages/web && npx eslint src && npm run build && npm test`
Expected: 0 erreur, build vert, suite verte.

- [ ] **Step 6: Commit**

```bash
git add packages/web/src
git commit -m "feat(factures) — poser une prevision en cinq champs"
```

---

## Task 6: Écrans 2 et 3, émettre et modifier

**Files:**
- Create: `packages/web/src/features/factures/FactureModal.jsx`
- Modify: `packages/web/src/pages/tabs/FacturesTab.jsx`
- Modify: `packages/web/src/features/factures/ChampsFacture.jsx`
- Modify: `packages/web/src/features/factures/FactureHorsProjetModal.jsx`

**Interfaces:**
- Consumes: `MontantFacture`, `LignesFacture`, `CopieQonto`,
  `blocageDepassement`, `emissionBloquee`, `dateEcheance`.
- Produces: `<FactureModal mode="emission"|"edition" … />`. **Sans contexte
  projet** : `Compta.jsx` n'a pas de `useProjet()`, donc tout arrive en props.

- [ ] **Step 1: Sortir la modale de `FacturesTab.jsx`**

Les 530 lignes de `FactureModal` quittent le fichier de 1 940 lignes pour
`features/factures/FactureModal.jsx`, sans changement de comportement.
Vérifier que l'écran se comporte comme avant **avant** de le modifier.

- [ ] **Step 2: Réduire à ce que l'écran 2 demande**

De haut en bas : contexte en une ligne, objet modifiable, montant (complet si
on arrive sans prévision, en lecture seule si on vient d'une prévision), TVA
et total, **lignes repliées** résumées en « N lignes reprises du devis »,
délai de paiement avec l'échéance calculée à côté, bon de commande, bouton.

Disparaissent du formulaire d'émission : numéro, lien Qonto, date d'envoi,
statut, date d'émission.

Les lignes se dérivent du devis à l'ouverture **seulement si la facture n'en
a aucune**. Le bouton « Reprendre le devis » et sa confirmation restent.

Hors projet, le bloc de lignes s'ouvre déplié et le montant se saisit en
euros, sans pourcentage ni reste à répartir.

- [ ] **Step 3: Les deux gardes, avec deux messages distincts**

`blocageDepassement` refuse au-delà de 100 % du devis, en disant le chiffre.
`emissionBloquee` refuse quand la somme des lignes ne tombe pas sur sa base.
Deux problèmes, deux phrases : ne pas les confondre.

- [ ] **Step 4: Le mode édition, qui porte le bloc « chez Qonto »**

Le crayon sur une facture `emise`, `reglee` ou `annulee` ouvre le même écran
plus un bloc qui porte le numéro, le lien Qonto, le statut et la date de
règlement. C'est le seul endroit du Desk où ces champs s'écrivent : les
retirer sans ça rendrait le suivi Qonto impossible. Le lot reste figé en
édition, comme aujourd'hui.

- [ ] **Step 5: Vérifier à l'écran, les trois chemins**

Expected: émettre depuis une prévision reprend son montant ; « Nouvelle
facture » donne le bloc montant complet ; le crayon sur une émise montre le
numéro Qonto et permet de le changer ; une facture à 110 % du devis refuse de
passer en émise avec le chiffre dans le message.

- [ ] **Step 6: Lint, build, suite**

Run: `cd packages/web && npx eslint src && npm run build && npm test`
Expected: 0 erreur, build vert, suite verte.

- [ ] **Step 7: Commit**

```bash
git add packages/web/src
git commit -m "feat(factures) — emettre sur un ecran qui montre ce qui part"
```

---

## Task 7: Le bon de commande, et le refus qui se dit

**Files:**
- Modify: `packages/web/src/features/factures/PrevisionModal.jsx`
- Modify: `packages/web/src/features/factures/FactureModal.jsx`

**Interfaces:**
- Consumes: `factures.bon_commande` et le trigger de la tâche 2.

- [ ] **Step 1: Écrire les deux côtés**

La facture est **toujours** écrite. Le projet n'est mis à jour que si
l'enregistrement rend une ligne. PostgREST rend zéro ligne **sans erreur**
quand la policy refuse : tester `data?.length`, jamais seulement `error`.

- [ ] **Step 2: Dire lequel des deux a été touché**

Quand le projet n'a pas été mis à jour, une phrase sobre le dit et dit
pourquoi : le bon de commande demande le droit d'écriture sur les infos du
projet. Pas de tiret cadratin.

- [ ] **Step 3: Vérifier à l'écran avec un compte qui n'a pas le droit**

Se connecter avec un compte du seed qui a `budget` en écriture mais pas
`projet_info`.
Expected: le BC s'enregistre sur la facture, le projet garde le sien, et la
phrase apparaît. Vérifier les deux valeurs en base.

- [ ] **Step 4: Lint, build, suite**

Run: `cd packages/web && npx eslint src && npm run build && npm test`
Expected: 0 erreur, build vert, suite verte.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src
git commit -m "feat(factures) — le bon de commande, et le refus qui ne se tait plus"
```

---

## Task 8: La corbeille, et la page Comptabilité

**Files:**
- Create: `packages/web/src/features/factures/ConfirmSuppression.jsx`
- Modify: `packages/web/src/pages/Compta.jsx`
- Modify: `packages/web/src/pages/tabs/FacturesTab.jsx`

**Interfaces:**
- Consumes: `peutCreerHorsProjet(role)` pour la réserve aux admins.
- Produces: `<ConfirmSuppression facture onConfirm onCancel />`.

- [ ] **Step 1: La confirmation qui dit la vérité**

Quand la facture porte un numéro ou un lien Qonto, la phrase le nomme et dit
que supprimer retire le suivi dans le Desk, la facture continuant d'exister
chez Qonto et chez le client. Sans numéro, la phrase reste celle
d'aujourd'hui. `facture_lignes` est en `ON DELETE CASCADE` : rien à nettoyer.

- [ ] **Step 2: La corbeille dans `Compta.jsx`, réservée aux admins**

Sur toutes les lignes, projet compris. `peutCreerHorsProjet(role)` est déjà
la fonction qui ne rend vrai que pour `admin`.

- [ ] **Step 3: Le contrôle de statut dans `Compta.jsx`**

`StatutBadge` en lecture seule devient le `StatutDropdown` de
`FacturesTab.jsx`. Sans ça, la refonte fait perdre le règlement d'une facture
hors projet, qui ne se changeait que dans la modale.

- [ ] **Step 4: Vérifier à l'écran**

Expected: la corbeille apparaît sur `/compta` pour un admin et pas pour un
chargé de production ; supprimer une facture qui porte un numéro affiche la
phrase qui le nomme ; passer une facture hors projet en « Réglée » depuis
`/compta` fonctionne.

- [ ] **Step 5: Lint, build, suite**

Run: `cd packages/web && npx eslint src && npm run build && npm test`
Expected: 0 erreur, build vert, suite verte.

- [ ] **Step 6: Commit**

```bash
git add packages/web/src
git commit -m "feat(factures) — la corbeille la ou Hugo la cherchait"
```

---

## Task 9: Les textes qui disent le contraire

**Files:**
- Modify: `docs/CHANTIER_ARGENT.md`
- Modify: `packages/web/src/lib/planFacturation.js` (en-tête)

- [ ] **Step 1: Corriger la règle du montant aux deux endroits**

`docs/CHANTIER_ARGENT.md` écrit « se définissent par un pourcentage saisi, pas
par un montant. Décision de Hugo du 11/12/2026 ». Hugo a tranché l'inverse le
même jour, plus tard : les deux unités, aucune maîtresse. L'en-tête de
`lib/planFacturation.js` porte la même phrase. Corriger les deux en datant la
nouvelle décision, sinon le prochain lecteur appliquera l'ancienne.

- [ ] **Step 2: Donner sa ligne à cette refonte dans la section 0**

Elle ne figure pas dans la liste « ce qui reste à faire » du chantier, qui
s'arrête à l'étape 6. Dire ce qui est fait, ce qui attend le chantier Qonto,
et les deux risques connus : une facture modifiée dans Qonto ne remonte pas,
et `factures.tva_pct` coexiste avec `facture_lignes.tva_pct`.

- [ ] **Step 3: Commit**

```bash
git add docs packages/web/src/lib/planFacturation.js
git commit -m "docs(factures) — la regle du montant a change, les textes aussi"
```
