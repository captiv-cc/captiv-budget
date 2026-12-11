# Plan — dégraissage des menus et outils par projet

> **Pour les agents :** SOUS-COMPÉTENCE REQUISE : `superpowers:subagent-driven-development`
> (recommandée) ou `superpowers:executing-plans` pour dérouler ce plan tâche
> par tâche. Les étapes sont des cases à cocher (`- [ ]`).

**But :** n'afficher sur un projet que les outils qu'il utilise, prérégler cette
liste par type, et dégraisser les deux menus du Desk.

**Architecture :** une colonne `projects.outils_actifs text[]` nullable, où
`null` veut dire « tout afficher » ; une table `org_outils_prereglages` lue à
la création d'un projet seulement ; un module pur `lib/outils.js` qui porte
toute la logique et concentre les tests ; un filtre ajouté à la construction de
`TABS` dans `ProjetLayout`, et nulle part ailleurs.

**Pile :** React 18 en `.jsx` (JS pur, jamais TypeScript), Vite, Supabase
(Postgres + RLS), vitest, eslint, Tailwind avec jetons CSS maison.

**Conception :** `docs/CHANTIER_NAVIGATION.md`. Le plan argumente depuis elle ;
les deux se lisent ensemble.

## Contraintes globales

- `packages/web` est en **JS pur, en `.jsx`**. Ne pas introduire TypeScript.
- **Tout en français**, interface et commentaires de code.
- **Jamais de tiret cadratin (—) dans un texte d'interface.** Libre dans le code.
- **Six tailles de texte** : `text-[10px]`, `text-[11px]`, `text-xs`, `text-sm`,
  `text-base`, `text-xl`. Une règle `no-restricted-syntax` dans
  `eslint.config.js` refuse toute autre valeur libre.
- **44 px de haut minimum** pour tout contrôle tactile. La règle CSS ne vise que
  `button` et `.ui-btn` : un `<a>` demande un `minHeight: 44` explicite.
- **Copie sobre.** Pas de superlatif, pas de ton commercial.
- **Un onglet de projet a trois branchements** : route dans `App.jsx`, entrée
  dans `ProjetLayout.ALL_TABS`, clé dans `ProjectSideNav.GROUPS`.
- **Claude ne pousse aucune migration sans que Hugo la nomme** dans son message.
  Accord explicite, migration par migration.
- La CI (`lint` → `test` → `build`) doit rester verte à chaque commit.

## Points de vigilance

Cinq comportements que la conception implique, qu'aucune tâche n'exercerait
spontanément, et dont chacun casse quelque chose de visible. Le test qui
épingle chacun est rattaché à la tâche qui possède le code.

1. **`outils_actifs IS NULL` veut dire « tout », pas « rien ».** Un
   `coalesce(outils_actifs, '{}')` malheureux viderait le menu des 13 projets
   existants. → Tâche 1, `estAffiche` avec `null`.
2. **`outils_actifs = []` veut dire « le socle seul »**, soit Projet et Accès,
   et pas un menu vide ni un menu complet. → Tâche 1.
3. **Une clé inconnue dans `outils_actifs` est ignorée sans erreur.** Un onglet
   retiré du code laisse sa clé dans les listes déjà enregistrées. → Tâche 1.
4. **Un outil affiché mais non permis reste caché.** Le filtre d'affichage
   s'ajoute au filtre `isPrestataire`, il ne le remplace pas. → Tâche 3.
5. **L'onglet ouvert figure toujours dans le menu, même masqué.** Sans quoi on
   arrive par un lien profond sur une page sans entrée de menu : le piège déjà
   payé. → Tâche 3.

---

### Task 1 : le module pur `lib/outils.js`

**Fichiers :**
- Créer : `packages/web/src/lib/outils.js`
- Créer : `packages/web/src/lib/outils.test.js`

**Interfaces :**
- Consomme : rien.
- Produit :
  - `SOCLE` → `['projet', 'access']`
  - `estAffiche(cle: string, outilsActifs: string[] | null) -> boolean`
  - `filtrerOnglets(tabs: Array<{key}>, outilsActifs: string[] | null, cleActive: string | null) -> Array`
  - `unionPrereglages(typesProjet: string[] | null, prereglages: Array<{type_projet, outils}>) -> string[] | null`
  - `basculer(cle: string, outilsActifs: string[] | null, toutesLesCles: string[]) -> string[]`

- [ ] **Étape 1 : écrire les tests qui échouent**

```js
describe('estAffiche', () => {
  it('null affiche tout', () => {
    expect(estAffiche('musiques', null)).toBe(true)
  })
  it('une liste vide n’affiche que le socle', () => {
    expect(estAffiche('projet', [])).toBe(true)
    expect(estAffiche('access', [])).toBe(true)
    expect(estAffiche('musiques', [])).toBe(false)
  })
  it('le socle s’affiche même absent de la liste', () => {
    expect(estAffiche('projet', ['devis'])).toBe(true)
  })
  it('une clé inconnue dans la liste n’empêche rien', () => {
    expect(estAffiche('devis', ['devis', 'onglet_supprime'])).toBe(true)
  })
})

describe('filtrerOnglets', () => {
  const tabs = [{ key: 'projet' }, { key: 'devis' }, { key: 'musiques' }]
  it('garde l’onglet ouvert même masqué, à sa place, et le marque', () => {
    const r = filtrerOnglets(tabs, ['projet', 'musiques'], 'devis')
    expect(r.map((t) => t.key)).toEqual(['projet', 'devis', 'musiques'])
    expect(r.find((t) => t.key === 'devis').masque).toBe(true)
  })
  it('ne marque pas un onglet affiché', () => {
    expect(filtrerOnglets(tabs, null, 'devis').every((t) => !t.masque)).toBe(true)
  })
  it('sans onglet actif, masqué veut dire absent', () => {
    expect(filtrerOnglets(tabs, ['projet'], null).map((t) => t.key)).toEqual(['projet'])
  })
})

describe('unionPrereglages', () => {
  const pre = [
    { type_projet: 'Événement', outils: ['projet', 'deroule'] },
    { type_projet: 'Captation', outils: ['projet', 'musiques'] },
  ]
  it('réunit les listes de plusieurs types, sans doublon', () => {
    expect(unionPrereglages(['Événement', 'Captation'], pre).sort())
      .toEqual(['deroule', 'musiques', 'projet'])
  })
  it('sans type, pas de préréglage', () => {
    expect(unionPrereglages(null, pre)).toBeNull()
    expect(unionPrereglages([], pre)).toBeNull()
  })
  it('un type sans préréglage ne donne pas de liste', () => {
    expect(unionPrereglages(['Fiction'], pre)).toBeNull()
  })
  it('un type connu et un type sans réglage donnent la liste du premier', () => {
    expect(unionPrereglages(['Événement', 'Fiction'], pre).sort())
      .toEqual(['deroule', 'projet'])
  })
})

describe('basculer', () => {
  const toutes = ['projet', 'devis', 'musiques', 'access']
  it('décocher depuis null matérialise la liste complète moins la clé', () => {
    expect(basculer('musiques', null, toutes).sort()).toEqual(['access', 'devis', 'projet'])
  })
  it('le socle ne se décoche pas : la liste revient inchangée', () => {
    expect(basculer('projet', null, toutes)).toBeNull()
    expect(basculer('access', ['devis'], toutes)).toEqual(['devis'])
  })
  it('décocher une clé présente la retire', () => {
    expect(basculer('musiques', ['projet', 'musiques'], toutes)).toEqual(['projet'])
  })
  it('cocher une clé absente l’ajoute, sans doublon', () => {
    expect(basculer('musiques', ['projet'], toutes).sort())
      .toEqual(['musiques', 'projet'])
  })
})
```

- [ ] **Étape 2 : lancer les tests pour vérifier qu'ils échouent**

Lancer : `npx vitest run packages/web/src/lib/outils.test.js`
Attendu : ÉCHEC, « Failed to resolve import ».

- [ ] **Étape 3 : écrire `packages/web/src/lib/outils.js`**

Les quatre fonctions ci-dessus, plus `SOCLE`. Un en-tête de fichier qui dit
pourquoi `null` n'est pas `[]`, et que ce module ne règle que le menu : les
droits sont dans `lib/permissions.js`.

`basculer` renvoie `outilsActifs` **inchangé** quand la clé est dans `SOCLE`.
Surtout pas `null` : `null` veut déjà dire « tout afficher », donc un clic sur
Projet viderait la liste du projet au lieu de ne rien faire.
Quand `outilsActifs` vaut `null`, décocher matérialise `toutesLesCles` moins la
clé.

- [ ] **Étape 4 : lancer les tests pour vérifier qu'ils passent**

Lancer : `npx vitest run packages/web/src/lib/outils.test.js`
Attendu : SUCCÈS, 15 tests.

- [ ] **Étape 5 : commiter**

```bash
git add packages/web/src/lib/outils.js packages/web/src/lib/outils.test.js
git commit -m "feat(outils) — le module pur qui dit ce qu'un projet affiche"
```

---

### Task 2 : la migration

**Fichiers :**
- Créer : `supabase/migrations/<AAAAMMJJHHMMSS>_outils_par_projet.sql`
- Modifier : `supabase/seed.sql`

**Interfaces :**
- Produit : `projects.outils_actifs text[]` nullable, sans défaut ;
  `org_outils_prereglages(id, org_id, type_projet text, outils text[], created_at, updated_at)`,
  unique sur `(org_id, type_projet)`.

- [ ] **Étape 1 : écrire la migration**

Nom : `AAAAMMJJHHMMSS_outils_par_projet.sql`, timestamp **purement numérique**,
jamais de suffixe lettre (le CLI ignore silencieusement `20261210a_…`).

Elle contient, dans cet ordre :

1. `ALTER TABLE projects ADD COLUMN outils_actifs text[]` — **nullable, sans
   `DEFAULT`**. Un commentaire SQL dit que `NULL` veut dire « tout afficher »
   et que c'est ce qui dispense de reprendre les projets existants.
2. Un **commentaire qui dit que l'omission est voulue** : `outils_actifs`
   n'est volontairement pas ajoutée à `projects_guard_admin_cols`, parce que
   Hugo a décidé le 11/12/2026 que tous ceux qui éditent la fiche projet
   peuvent la régler. Sans ce commentaire, quelqu'un l'ajoutera plus tard en
   croyant réparer un oubli.
3. `CREATE TABLE org_outils_prereglages`, avec `UNIQUE (org_id, type_projet)`.
4. `ALTER TABLE org_outils_prereglages ENABLE ROW LEVEL SECURITY`, puis deux
   policies : lecture par les membres de l'organisation, écriture réservée aux
   admins. **Aucune policy ouverte à `anon`.**
5. Si une fonction est créée au passage :
   `REVOKE EXECUTE ON FUNCTION … FROM PUBLIC;` puis `GRANT … TO authenticated;`
   et mise à jour du compte dans `supabase/tests/securite.sql`.

- [ ] **Étape 2 : compléter le seed**

Ajouter au projet de test une ligne de préréglage pour « Événement », et
laisser `outils_actifs` à `NULL` sur le projet existant, pour que la base
locale montre les deux cas. Le seed n'est pas rejouable : il se joue par
`db reset`.

- [ ] **Étape 3 : vérifier en local**

Lancer : `supabase db reset`
Attendu : « Finished », sans erreur.

Puis vérifier la forme :
`docker exec -i supabase_db_captiv-budget psql -U postgres -d postgres -tAc "select column_name, is_nullable, column_default from information_schema.columns where table_name='projects' and column_name='outils_actifs';"`
Attendu : `outils_actifs|YES|` — nullable, **sans défaut**.

- [ ] **Étape 4 : vérifier la sécurité**

Lancer : `npm run test:db`
Attendu : SUCCÈS. Si le compte de fonctions ouvertes à `anon` a bougé, c'est
qu'une fonction a été créée sans `REVOKE` : le corriger, jamais mettre le
compte à jour pour faire passer le test.

- [ ] **Étape 5 : commiter, et s'arrêter là**

```bash
git add supabase/migrations supabase/seed.sql
git commit -m "feat(outils) — la colonne outils_actifs et les préréglages par type"
```

**Ne pas lancer `supabase db push`.** Demander à Hugo de nommer la migration
dans son message. Accord explicite, migration par migration.

---

### Task 3 : le filtre dans ProjetLayout

**Fichiers :**
- Modifier : `packages/web/src/pages/ProjetLayout.jsx` (le `useEffect` de
  chargement du projet, et la construction de `TABS` à la ligne 259)

**Interfaces :**
- Consomme : `filtrerOnglets` de la tâche 1 ; `projects.outils_actifs` de la tâche 2.
- Produit : les entrées de `TABS` portent désormais un booléen `masque`, que
  `ProjectSideNav` lira en tâche 5.

- [ ] **Étape 1 : étendre le select du projet**

Ajouter `outils_actifs` au `select` qui charge le projet. Sans lui, le filtre
lit `undefined`, ce qui vaudrait `null`, donc tout afficher : l'oubli ne
casserait rien et passerait inaperçu.

- [ ] **Étape 2 : brancher le filtre**

Appliquer `filtrerOnglets` **après** les trois filtres existants :

```js
const TABS = filtrerOnglets(
  ALL_TABS.filter((t) => {
    if (t.admin && !canManageAccess) return false
    if (t.finance && !canSeeFinance) return false
    if (isPrestataire && t.outil && !canSeeOutil(t.outil)) return false
    return true
  }),
  project?.outils_actifs ?? null,
  activeTab,
)
```

L'ordre importe : un outil masqué qu'on remet par l'onglet actif ne doit pas
réapparaître pour quelqu'un qui n'y a pas droit. Le filtre de permission passe
avant, et ce qu'il a retiré ne revient jamais.

**La clé est `t.key`, jamais `t.outil`.** `ALL_TABS` compte 18 entrées pour 15
valeurs d'`outil` : `budget`, `factures` et `dashboard` portent tous les trois
`outil: 'budget'`, et `access` n'en a aucune. Se caler sur `outil` masquerait
Budget réel, Factures et Dashboard d'un seul geste, et rendrait Accès
immasquable par accident plutôt que par décision.

**Les routes de `App.jsx` ne changent pas.** Le masquage s'arrête à `TABS`.
Toucher aux routes transformerait un réglage d'affichage en contrôle d'accès,
ce que la conception interdit en § 4 : masquer ne protège rien, et quelqu'un
finirait par compter dessus.

- [ ] **Étape 3 : vérifier dans l'application**

Lancer le serveur par `preview_start {name: "web"}`, jamais par Bash.

Sur le projet de test, poser `outils_actifs` à `['projet','devis','access']` en
SQL, puis recharger : le panneau doit tomber à trois entrées. Ouvrir ensuite
`/projets/:id/musiques` par l'URL : **la page doit s'afficher**, et Musiques
doit réapparaître dans le menu. Remettre `NULL` : les 18 onglets reviennent.

Puis le cumul des deux filtres, qui n'a pas de test unitaire parce qu'il vit
dans le composant. Se connecter avec le compte prestataire du seed, sur un
projet dont `outils_actifs` contient `devis` mais dont le prestataire n'a pas
la permission `devis` : **l'onglet doit rester absent**. Afficher n'accorde
rien. Et l'ouvrir par l'URL doit être refusé par la permission, pas par le
menu.

- [ ] **Étape 4 : commiter**

```bash
git add packages/web/src/pages/ProjetLayout.jsx
git commit -m "feat(outils) — le menu du projet ne montre que ses outils"
```

---

### Task 4 : le panneau « Outils » du projet

**Fichiers :**
- Créer : `packages/web/src/features/projets/OutilsProjet.jsx`
- Modifier : `packages/web/src/components/ProjectSideNav.jsx` (le bouton)

**Interfaces :**
- Consomme : `SOCLE` et `basculer` de la tâche 1 ; `ALL_TABS` de `ProjetLayout`,
  qu'il faut **exporter** pour que le panneau connaisse les 18 clés et leurs
  libellés.
- Produit : `<OutilsProjet projectId outilsActifs onChange />`.

- [ ] **Étape 1 : exporter `ALL_TABS`**

Passer `const ALL_TABS` en `export const ALL_TABS` dans `ProjetLayout.jsx`.
C'est la seule source des 18 clés et de leurs libellés ; la dupliquer créerait
un quatrième branchement à oublier.

- [ ] **Étape 2 : écrire le panneau**

Une liste de cases à cocher, une par entrée de `ALL_TABS`, dans l'ordre de
`GROUPS`. Les clés du `SOCLE` sont cochées et désactivées. Chaque ligne fait
44 px de haut.

Décocher un outil ouvre une confirmation, dont le texte est fixé par la
conception : « Masquer {libellé} ne supprime rien. L'outil et ses données
restent, ils sortent du menu. » Pas de décompte : voir § 6.2 de la conception
pour pourquoi il a été abandonné.

L'écriture se fait à la fermeture du panneau, en un seul `update` sur
`projects.outils_actifs`, puis `onChange` pour que `ProjetLayout` rafraîchisse.

- [ ] **Étape 3 : poser le bouton**

En bas du panneau de `ProjectSideNav`, sous le dernier groupe, séparé par un
filet. Replié (48 px), le bouton n'est plus que son icône.

- [ ] **Étape 4 : vérifier dans l'application**

Décocher Musiques, fermer, recharger : l'onglet a disparu et la base porte la
liste. Le recocher : il revient. Vérifier que Projet et Accès ne se décochent
pas. Vérifier à 375 px que les lignes font bien 44 px et que rien ne déborde.

- [ ] **Étape 5 : commiter**

```bash
git add packages/web/src/features/projets/OutilsProjet.jsx packages/web/src/components/ProjectSideNav.jsx packages/web/src/pages/ProjetLayout.jsx
git commit -m "feat(outils) — ajouter et retirer les outils d'un projet"
```

---

### Task 5 : le dégraissage du panneau du projet

**Fichiers :**
- Modifier : `packages/web/src/components/ProjectSideNav.jsx`
  (`GroupLabel` l. 195, `SideNavContent` l. 217, `NavItem` l. 118)

**Interfaces :**
- Consomme : le booléen `masque` posé par la tâche 3.

- [ ] **Étape 1 : retirer les intertitres des groupes du projet**

`GroupLabel` **reste** : il sert aussi aux sections de navigation globale du
drawer mobile (`globalNavSections`). Ce sont les **groupes du projet** qui
cessent de l'appeler ; ils se lisent à l'espacement, 16 px entre groupes et
2 px à l'intérieur. En mode replié, le filet de séparation actuel est conservé.

- [ ] **Étape 2 : reprendre la typographie et les hauteurs**

Les lignes passent de `text-xs` à `text-sm`. `minHeight: 44` explicite sur les
lignes, qui sont des `<a>` et que la règle CSS ne couvre donc pas. Retirer le
mot « PROJET » du bandeau de tête ; **le bandeau et son bouton de repli
restent**, ainsi que `⌘B` et la persistance `localStorage`.

- [ ] **Étape 3 : rendre la mention « masqué »**

Dans `NavItem`, quand `tab.masque` est vrai, un `masqué` en `text-[11px]`
couleur `--txt-3` à droite du libellé.

- [ ] **Étape 4 : vérifier dans l'application**

Les 18 onglets restent tous atteignables, les groupes se distinguent sans
capitales. Replier par `⌘B` : le mode replié fonctionne comme avant. À 375 px,
le drawer garde ses intertitres de navigation globale.

- [ ] **Étape 5 : lint et commit**

Lancer : `npm run lint --workspace=packages/web`
Attendu : 0 erreur. La règle de l'échelle typographique attrape toute taille
libre introduite par mégarde.

```bash
git add packages/web/src/components/ProjectSideNav.jsx
git commit -m "feat(nav) — le panneau du projet se lit à l'espacement, pas aux capitales"
```

---

### Task 6 : le dégraissage du rail global

**Fichiers :**
- Modifier : `packages/web/src/components/Layout.jsx`
  (`SidebarLink` l. 76, le `<nav>` l. 206-295, `SidebarDivider` l. 69)
- Modifier : `packages/web/src/index.css` (la classe du rail)

- [ ] **Étape 1 : l'ouverture au survol**

Le rail passe de `w-16` (64 px) à 200 px au survol, **en recouvrement** :
`position: absolute` sur la partie qui dépasse, pour qu'aucun contenu ne se
décale. Les libellés apparaissent à côté des icônes. Le focus clavier ouvre
comme le survol.

L'ouverture vit **derrière `@media (hover: hover)`**, en CSS dans `index.css`,
pas en JS. Sur une tablette tactile, qui affiche le rail dès 640 px
(`hidden sm:flex`), il n'y a ni survol ni focus : **les tooltips y restent**.
Les retirer partout donnerait une bande d'icônes muettes, soit la plainte de
départ en pire.

- [ ] **Étape 2 : les séparateurs et l'espacement**

Quatre `SidebarDivider` deviennent un seul, avant le bloc Paramètres. Celui du
pied de page, sous l'avatar, n'en fait pas partie et reste. L'espace entre
icônes passe de `space-y-0.5` à 8 px.

- [ ] **Étape 3 : vérifier dans l'application**

Survoler : le rail s'ouvre, les libellés se lisent, **le contenu ne bouge
pas**. Tabuler : il s'ouvre aussi. Émuler une tablette (`resize_window` à
768 px) et recharger : les tooltips répondent. Remettre `desktop` après.

- [ ] **Étape 4 : commiter**

```bash
git add packages/web/src/components/Layout.jsx packages/web/src/index.css
git commit -m "feat(nav) — le rail s'ouvre au survol, et garde ses tooltips au doigt"
```

---

### Task 7 : l'écran de préréglages

**Fichiers :**
- Créer : `packages/web/src/pages/admin/OutilsTab.jsx`
- Modifier : `packages/web/src/pages/admin/Settings.jsx:36-42` (le placeholder)
- Créer : `packages/web/src/lib/typesProjet.js`

**Interfaces :**
- Consomme : `ALL_TABS` (tâche 4), `org_outils_prereglages` (tâche 2).
- Produit : `TYPES_PROJET`, les huit valeurs extraites de
  `ProjetTab.jsx:1197` : `['Corporate','Fiction','Publicité','Clip','Documentaire','Événement','Captation','Autre']`.

- [ ] **Étape 1 : extraire les types dans une constante partagée**

Créer `lib/typesProjet.js` avec `TYPES_PROJET`, et faire que
`ProjetTab.jsx:1197` l'importe au lieu de porter la liste en dur. Les types ne
deviennent pas une table dans ce chantier.

- [ ] **Étape 2 : écrire la grille**

Les huit types en colonnes, les 18 outils en lignes, des cases. Lecture et
écriture sur `org_outils_prereglages`. Titre de section : « Préréglages par
type ». **Jamais « template »** : l'onglet voisin « Templates métiers » règle
les permissions, et les deux ne doivent pas se confondre.

**Décocher les 18 cases d'un type supprime sa ligne** au lieu d'enregistrer une
liste vide. Sans cette règle, un projet neuf de ce type arriverait avec deux
onglets, et cela ne se rattrape qu'en le recréant.

- [ ] **Étape 3 : brancher l'onglet**

Remplacer le `component: () => <Placeholder title="Catalogue d'outils" />` par
le vrai composant.

- [ ] **Étape 4 : vérifier dans l'application**

Cocher trois outils sur « Événement », recharger : la grille se souvient.
Tout décocher : la ligne disparaît de la base. L'écran reste admin seulement.

- [ ] **Étape 5 : commiter**

```bash
git add packages/web/src/pages/admin/OutilsTab.jsx packages/web/src/pages/admin/Settings.jsx packages/web/src/lib/typesProjet.js packages/web/src/pages/tabs/ProjetTab.jsx
git commit -m "feat(outils) — les préréglages par type, dans Paramètres"
```

---

### Task 8 : appliquer le préréglage à la création

**Fichiers :**
- Modifier : `packages/web/src/pages/Projets.jsx:143-162` (après le RPC)

**Interfaces :**
- Consomme : `unionPrereglages` (tâche 1), `org_outils_prereglages` (tâche 2).

- [ ] **Étape 1 : écrire après la création**

Après le retour de `create_project_safe`, qui renvoie `data.id`, lire les
préréglages de l'organisation, calculer `unionPrereglages(form.types_projet, …)`
et, **si le résultat n'est pas `null`**, écrire `outils_actifs` par un `update`
sur le projet neuf. Un `null` laisse la colonne nulle, donc tout affiché.

Côté client et non dans le RPC : `create_project_safe` est `SECURITY DEFINER`
et `GRANT`é à `anon` en production, donc le toucher engage la sécurité pour un
gain nul tant que le Desk n'a qu'un seul chemin de création.

Un échec de cette écriture **ne doit pas empêcher la navigation** vers le
projet : il est créé, c'est l'essentiel. Journaliser et continuer.

- [ ] **Étape 2 : vérifier dans l'application**

Créer un projet de type « Événement » après avoir préréglé ce type : le menu
arrive déjà dégraissé. En créer un sans type : les 18 onglets. Changer ensuite
le type d'un projet existant : **ses outils ne bougent pas**, le préréglage ne
sert qu'une fois.

- [ ] **Étape 3 : commiter**

```bash
git add packages/web/src/pages/Projets.jsx
git commit -m "feat(outils) — un projet neuf arrive réglé d'après son type"
```

---

## Clôture

- [ ] `npm test` depuis la racine. Attendu : tout passe, et le total a monté
      d'au moins 13 (tâche 1).
- [ ] `npm run lint --workspace=packages/web`. Attendu : 0 erreur, et pas plus
      de 49 avertissements, le niveau d'avant le chantier.
- [ ] `npm run build --workspace=packages/web`. Attendu : succès.
- [ ] Reprendre la section 0 de `docs/CHANTIER_NAVIGATION.md` : passer l'état
      de « conception validée, rien n'est codé » à ce qui est réellement livré,
      et noter ce qui reste, à commencer par le mobile, laissé hors chantier.
- [ ] Demander à Hugo de nommer la migration avant tout `supabase db push`.
