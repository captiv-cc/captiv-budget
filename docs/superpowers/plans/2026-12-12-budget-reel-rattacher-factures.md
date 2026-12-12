# Rattacher les coûts aux factures client, plan d'implémentation

> **Pour les agents :** SOUS-SKILL REQUISE : `superpowers:executing-plans`
> (exécution en direct, choisie par Hugo). Les étapes sont des cases à cocher.

**But :** savoir, pour chaque facture client, ce qu'elle a coûté et ce qui
reste, en rattachant chaque coût du budget réel à une facture.

**Architecture :** une colonne `budget_reel.facture_id`, une règle de
rattachement en module pur partagé par les deux écrans, un menu par ligne et
un bouton groupé dans le budget réel, et une vue SQL agrégée pour que la page
Factures obtienne ses trois nombres par facture sans lire toutes les lignes.

**Pile :** React 18 en JS pur (`.jsx`), Supabase (Postgres 17 + RLS),
vitest, eslint.

**Spec :** `docs/superpowers/specs/2026-12-12-budget-reel-allege-attribution-design.md`
section 6. Le chantier est `docs/CHANTIER_ARGENT.md`.

## Contraintes globales

- **Jamais de tiret cadratin (—) dans un texte d'interface**, PDF compris.
  Libre dans le code et les commentaires.
- **Tout en français**, interface comme commentaires.
- **Pas de TypeScript.** `packages/web` est en `.jsx`.
- **Six tailles de texte seulement** (10, 11, 12, 14, 16, 20 px). `eslint`
  refuse toute autre valeur libre. 44 px de haut minimum pour un contrôle
  tactile sur téléphone.
- **La migration ne se pousse pas** sans que Hugo la nomme dans son message.
  L'écrire, l'appliquer en local, s'arrêter là.
- **Toute fonction créée est exécutable par `anon` par défaut**, et un
  `REVOKE ... FROM PUBLIC` ne retire pas les droits nominatifs posés par
  `ALTER DEFAULT PRIVILEGES`. **Les vues sont dans le même cas** : vérifié le
  12/12/2026, `v_compta_factures` porte `anon=arwdDxtm`. Toute vue créée ici
  révoque explicitement à `PUBLIC` **et** à `anon`.
- **PostgREST tronque à 1 000 lignes sans le dire.** Paginer avec
  `lireToutesLesPages` de `lib/pagination.js`, trier sur une clé unique.
- **Les agrégats PostgREST sont désactivés** sur cette instance (`PGRST123`,
  vérifié le 12/12/2026) : un `montant_ht.sum()` dans un `select` est refusé.
  D'où la vue.
- `estCoutExterne(regime)` de `lib/cotisations` dit si un régime est un coût
  qui sort de la société. **L'interne est un bénéfice, pas un coût.**
- Statuts de `factures` : `planifiee`, `emise`, `reglee`, `annulee`.

## Points de vigilance pour la relecture

Cinq cas que la spec implique et qu'aucune tâche n'exerce spontanément :

1. **Une facture annulée après rattachement.** Les coûts gardent son
   `facture_id` ; la page Factures ne l'affiche plus, donc ils disparaissent
   du total sans redevenir « non rattachés ». Test en tâche 2.
2. **Une facture supprimée.** `ON DELETE SET NULL` les détache, mais l'écran
   ouvert garde l'ancien état en mémoire. Test en tâche 2.
3. **Un lot à facture unique qui en gagne une seconde.** Les lignes
   implicitement rattachées cessent de l'être d'un coup, sans écriture. Test
   en tâche 2.
4. **Un coût sur une ligne de devis orpheline** (budget déplacé depuis un
   devis sans filiation, cf. section 10 de la spec) : il porte un
   `facture_id`, compte dans les coûts de la facture, et ne s'affiche nulle
   part dans le budget réel. Test en tâche 6, sur la vue.
5. **Un lot archivé.** `activeLots` le filtre dans le budget réel, `lotById`
   le garde dans Factures. Ses coûts doivent rester comptés côté facture.
   Test en tâche 6.

---

## Les fichiers

| Fichier | Rôle |
|---|---|
| `supabase/migrations/20261213090000_budget_reel_facture_id.sql` | la colonne, son index |
| `supabase/migrations/20261213091000_v_facture_couts.sql` | la vue agrégée, verrouillée |
| `packages/web/src/lib/rattachementFacture.js` | la règle, pure, partagée par les deux écrans |
| `packages/web/src/lib/rattachementFacture.test.js` | ses tests |
| `packages/web/src/features/budget-reel/components/FactureSelect.jsx` | le menu d'une ligne |
| `packages/web/src/pages/tabs/BudgetReelTab.jsx` | colonne, écritures, compteur |
| `packages/web/src/features/budget-reel/components/LineRow.jsx` | la cellule |
| `packages/web/src/features/budget-reel/components/KpiBar.jsx` | « Non rattaché » |
| `packages/web/src/features/budget-reel/components/VueParTiers.jsx` | renommage « Facture reçue » |
| `packages/web/src/pages/tabs/FacturesTab.jsx` | les trois nombres par facture, pagination |
| `supabase/seed.sql` | les cas de test |
| `supabase/tests/securite.sql` | un cas de plus : les vues lisibles par anon |

---

## Tâche 1 : la donnée

**Fichiers :**
- Créer : `supabase/migrations/20261213090000_budget_reel_facture_id.sql`

**Interfaces :**
- Produit : la colonne `budget_reel.facture_id uuid NULL`, index partiel
  `budget_reel_facture_id_idx`.

- [ ] **Étape 1 : écrire la migration**

Le contenu exact est fixé par la spec 6.1 :

```sql
ALTER TABLE public.budget_reel
  ADD COLUMN IF NOT EXISTS facture_id uuid
    REFERENCES public.factures(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS budget_reel_facture_id_idx
  ON public.budget_reel (facture_id) WHERE facture_id IS NOT NULL;
```

Un en-tête de commentaire dit pourquoi `SET NULL` et non `CASCADE` :
supprimer une facture ne doit pas effacer la dépense, seulement son
rattachement. Aucune fonction créée, donc aucun `REVOKE` ici.

- [ ] **Étape 2 : l'appliquer en local, et seulement en local**

Run : `docker exec -i supabase_db_captiv-budget psql -U postgres -d postgres < supabase/migrations/20261213090000_budget_reel_facture_id.sql`
Attendu : `ALTER TABLE` puis `CREATE INDEX`.

- [ ] **Étape 3 : vérifier la colonne et sa contrainte**

Run : `docker exec supabase_db_captiv-budget psql -U postgres -d postgres -c "\d public.budget_reel" | grep -i facture_id`
Attendu : la colonne, l'index partiel, et la contrainte `ON DELETE SET NULL`.

- [ ] **Étape 4 : commit**

```bash
git add supabase/migrations/20261213090000_budget_reel_facture_id.sql
git commit -m "feat(budget-reel) — une colonne pour rattacher un cout a sa facture"
```

---

## Tâche 2 : la règle de rattachement

Le cœur du chantier, et la seule façon d'éviter que les deux écrans
divergent (spec 6.4).

**Fichiers :**
- Créer : `packages/web/src/lib/rattachementFacture.js`
- Test : `packages/web/src/lib/rattachementFacture.test.js`

**Interfaces :**
- Produit :
  - `facturesRattachables(factures, lotId)` → `Array<facture>` : les factures
    non annulées du lot, ou, si `lotId` est `null`, celles du projet sans lot.
  - `rattachementDeLaLigne(saisie, facturesDuLot)` →
    `{ factureId: string|null, implicite: boolean }`. `implicite: true` quand
    rien n'est écrit et que le lot n'a **qu'une** facture rattachable.
  - `lignesARattacher(lignes, reelByLine, factures)` → `Array<saisie>` : les
    lignes saisies, non encore rattachées **explicitement**, du lot donné.
  - `LIBELLE_STATUT_FACTURE` : `{ planifiee: 'Prévue', emise: 'Émise', reglee: 'Réglée' }`.

- [ ] **Étape 1 : écrire les tests qui échouent**

```js
describe('facturesRattachables', () => {
  it('rend les factures du lot, sans les annulées')
  it("rend les factures sans lot quand la ligne n'a pas de lot")
  it('rend une liste vide pour un lot sans facture')
})

describe('rattachementDeLaLigne', () => {
  it('rend le facture_id écrit, sans implicite', () => {
    expect(rattachementDeLaLigne({ facture_id: 'f1' }, [f1, f2]))
      .toEqual({ factureId: 'f1', implicite: false })
  })
  it('rattache implicitement quand le lot n’a qu’une facture', () => {
    expect(rattachementDeLaLigne({ facture_id: null }, [f1]))
      .toEqual({ factureId: 'f1', implicite: true })
  })
  it('ne rattache rien quand le lot en a deux', () => {
    expect(rattachementDeLaLigne({ facture_id: null }, [f1, f2]))
      .toEqual({ factureId: null, implicite: false })
  })
  it('ne rattache rien quand le lot n’en a aucune')
  // Vigilance nº3 : la seconde facture retire le rattachement implicite.
  it('cesse de rattacher implicitement dès qu’une seconde facture apparaît')
  // Vigilance nº1 : une facture annulée n'est pas rattachable, donc un lot
  // qui n'a qu'elle plus une autre retombe à une seule rattachable.
  it('ignore une facture annulée dans le compte de l’implicite')
  // Vigilance nº2 : le facture_id écrit ne figure plus dans la liste.
  it('garde le facture_id écrit même si la facture n’est plus dans la liste', () => {
    expect(rattachementDeLaLigne({ facture_id: 'disparue' }, [f1]))
      .toEqual({ factureId: 'disparue', implicite: false })
  })
})

describe('lignesARattacher', () => {
  it('ne compte que les lignes saisies')
  it('ne compte pas une ligne déjà rattachée explicitement')
  it('compte une ligne rattachée seulement implicitement')
})
```

- [ ] **Étape 2 : les voir échouer**

Run : `npx vitest run packages/web/src/lib/rattachementFacture.test.js`
Attendu : FAIL, « Failed to load url ./rattachementFacture ».

- [ ] **Étape 3 : écrire le module**

Les trois signatures sont ci-dessus. L'implicite est **une règle de calcul,
jamais une écriture** (spec 6.4) : aucune de ces fonctions ne touche la base.

- [ ] **Étape 4 : les voir passer**

Run : `npx vitest run packages/web/src/lib/rattachementFacture.test.js`
Attendu : PASS, tous.

- [ ] **Étape 5 : commit**

```bash
git add packages/web/src/lib/rattachementFacture.js packages/web/src/lib/rattachementFacture.test.js
git commit -m "feat(budget-reel) — la regle de rattachement, pure et partagee"
```

---

## Tâche 3 : le menu d'une ligne

**Fichiers :**
- Créer : `packages/web/src/features/budget-reel/components/FactureSelect.jsx`
- Modifier : `packages/web/src/features/budget-reel/components/LineRow.jsx`,
  `packages/web/src/features/budget-reel/components/atoms.jsx`,
  `packages/web/src/pages/tabs/BudgetReelTab.jsx`

**Interfaces :**
- Consomme : `facturesRattachables`, `rattachementDeLaLigne`,
  `LIBELLE_STATUT_FACTURE` (tâche 2) ; `COLONNES_BLOC`, `STYLE_TABLE_BLOC`
  (`atoms.jsx`).
- Produit : `<FactureSelect facture, factures, canEdit, onSelect />`, où
  `onSelect(factureId|null)`.

- [ ] **Étape 1 : la colonne**

Ajouter `{ cle: 'facture', label: 'Facture client', align: 'left', width: 150 }`
à `COLONNES_BLOC`, **entre `tiers` et `vendu`**, et porter le `minWidth` de
`STYLE_TABLE_BLOC` à la nouvelle somme. Tout `colSpan={5}` du fichier passe
à 6.

- [ ] **Étape 2 : vérifier qu'aucun colSpan n'a été oublié**

Run : `grep -c "colSpan={5}" packages/web/src/pages/tabs/BudgetReelTab.jsx`
Attendu : `0`.

- [ ] **Étape 3 : écrire `FactureSelect`**

Même forme que `TiersSelect` : bouton, menu en `position: fixed` calculé à
l'ouverture (la carte du bloc porte `overflow-hidden`, un menu en `absolute`
y est coupé), fermeture au défilement. Il propose « Aucune » puis les
factures rattachables, chacune avec son numéro ou son objet et son état
tiré de `LIBELLE_STATUT_FACTURE`.

Les trois mentions grises, exactement :
- rattachement implicite : `seule facture du lot`
- facture d'un autre lot que la ligne : `hors lot`
- facture que la RLS ne rend pas : `facture non visible`
- lot sans aucune facture : pas de menu, le texte `aucune facture sur ce lot`

- [ ] **Étape 4 : brancher l'écriture**

Dans `BudgetReelTab`, `setFactureLigne(ligne, factureId)` écrit
`{ facture_id: factureId }` par `saveLineReel` pour une ligne de devis et par
`updateAdditif` pour un additif, comme `setMontantLigne` le fait déjà.

- [ ] **Étape 5 : vérifier à l'écran**

Lancer l'app, ouvrir `/projets/33333333-3333-3333-3333-333333333333/budget`,
poser une facture sur une ligne, recharger.
Attendu : le choix a tenu ; les colonnes de tous les blocs restent alignées
au pixel (même vérification qu'au 12/12 : les `left` des `th` identiques).

- [ ] **Étape 6 : commit**

---

## Tâche 4 : le rattachement groupé

**Fichiers :**
- Modifier : `packages/web/src/pages/tabs/BudgetReelTab.jsx`

**Interfaces :**
- Consomme : `lignesARattacher` (tâche 2), `setFactureLigne` (tâche 3).

- [ ] **Étape 1 : le bouton**

Sur l'en-tête de bloc et sur l'en-tête de lot : `Rattacher les N à ▾`, où N
vient de `lignesARattacher`. Le bouton disparaît quand N vaut 0.

- [ ] **Étape 2 : l'écriture**

`rattacherLeGroupe(lignes, factureId)` boucle sur `setFactureLigne`. Elle
**ne crée jamais de ligne, ne modifie jamais un montant, ne confirme jamais
une ligne** (spec 6.3) : son chemin ne passe pas par `setGroupe`.
Au-delà de 3 lignes, une confirmation, comme `setGroupe`.

- [ ] **Étape 3 : vérifier à l'écran**

Rattacher un bloc entier, puis compter en base.
Run : `docker exec supabase_db_captiv-budget psql -U postgres -d postgres -c "SELECT count(*) FROM budget_reel WHERE facture_id IS NOT NULL;"`
Attendu : le nombre annoncé par le bouton, et aucun `montant_ht` changé.

- [ ] **Étape 4 : commit**

---

## Tâche 5 : le compteur et les renommages

**Fichiers :**
- Modifier : `packages/web/src/pages/tabs/BudgetReelTab.jsx` (`computeKpis`),
  `packages/web/src/features/budget-reel/components/KpiBar.jsx`,
  `packages/web/src/features/budget-reel/components/VueParTiers.jsx`

- [ ] **Étape 1 : le nombre**

Dans `computeKpis`, accumuler `nonRattache` sur le même modèle que
`resteRegler` : une ligne saisie dont `rattachementDeLaLigne` rend
`factureId: null`. Il suit donc le scope de lot, comme ses voisins.

- [ ] **Étape 2 : l'affichage**

Dans `KpiBar`, après « Reste à régler » : `Non rattaché <montant>`.
**En neutre (`--txt-3`), pas en ambre** (spec 6.5) : des coûts non rattachés
sur un projet en cours sont un état sain. Masqué quand le montant est nul.

- [ ] **Étape 3 : les renommages (spec 6.6)**

Dans `VueParTiers`, l'en-tête de la colonne du cycle attendue → reçue →
payée passe de `Facture` à `Facture reçue`. La colonne `Facturé` ne bouge
pas.

**Et rien d'autre dans cette vue** (spec 6.7) : `grouperParTiers` réunit un
tiers tous lots confondus, donc un groupe chevauche plusieurs lots et donc
plusieurs jeux de factures. La vue par tiers n'affiche ni ne modifie le
rattachement. C'est un non-faire explicite, pas un oubli.

- [ ] **Étape 4 : vérifier à l'écran et au scope**

Attendu : le nombre change avec le scope de lot ; il tombe à mesure qu'on
rattache ; il disparaît quand tout est rattaché.

- [ ] **Étape 5 : commit**

---

## Tâche 6 : la vue agrégée et le verrou

**Fichiers :**
- Créer : `supabase/migrations/20261213091000_v_facture_couts.sql`
- Modifier : `supabase/tests/securite.sql`

**Interfaces :**
- Produit : la vue `public.v_facture_couts`, colonnes
  `facture_id`, `couts_externes numeric`, `couts_internes numeric`,
  `nb_lignes integer`.

- [ ] **Étape 1 : écrire la vue**

Elle agrège `budget_reel` par `facture_id`, en séparant l'interne du reste
par le même test que `estCoutExterne` dans `lib/budgetReelTotaux.js`, qui est
exactement `regime !== 'Interne'`. **Seul `Interne` sort du compte des
coûts** : le régime nommé `Externe` est bien un coût qui sort de la société,
et le confondre avec l'interne fausserait chaque facture. En SQL :
`sum(montant_ht) FILTER (WHERE regime IS DISTINCT FROM 'Interne')` et son
complément.
**`security_invoker = on`** : la RLS de l'appelant s'applique aux tables
sous-jacentes, donc chacun ne voit que ses projets.

Et le verrou, qui n'est pas facultatif :

```sql
REVOKE ALL ON public.v_facture_couts FROM PUBLIC;
REVOKE ALL ON public.v_facture_couts FROM anon;
GRANT SELECT ON public.v_facture_couts TO authenticated;
```

- [ ] **Étape 2 : l'appliquer en local, et vérifier les droits**

Run : `docker exec supabase_db_captiv-budget psql -U postgres -d postgres -c "SELECT relacl FROM pg_class WHERE relname='v_facture_couts';"`
Attendu : `authenticated=r/postgres` et **aucune mention de `anon`**.

- [ ] **Étape 3 : le cas de sécurité**

Ajouter à `supabase/tests/securite.sql` un cas qui compte les vues de
`public` lisibles par `anon` et refuse que le total dérive, sur le modèle du
cas des fonctions. Le compte de départ est celui d'aujourd'hui :
`v_compta_factures` est dans ce cas, et c'est un problème antérieur que ce
cas fige au lieu de le laisser grandir.

- [ ] **Étape 4 : vérifier**

Run : `npm run test:db`
Attendu : exit 0, et un cas de plus qu'avant (33).

- [ ] **Étape 5 : vérifier les deux cas de vigilance 4 et 5**

Run : une requête qui pose un `facture_id` sur un coût de lot archivé et sur
un coût dont la ligne de devis appartient à un autre devis que celui affiché,
puis lit la vue.
Attendu : les deux sont comptés. Le second est le trou connu de la spec
section 10, et la vue le compte **volontairement** : la vérité est le
rattachement.

- [ ] **Étape 6 : commit**

---

## Tâche 7 : côté factures

**Fichiers :**
- Modifier : `packages/web/src/pages/tabs/FacturesTab.jsx`

**Interfaces :**
- Consomme : `v_facture_couts` (tâche 6), `lireToutesLesPages`
  (`lib/pagination.js`).

- [ ] **Étape 1 : paginer la lecture des factures**

`FacturesTab` lit `factures` sans pagination (ligne 683) : au-delà de
1 000 factures, PostgREST tronque sans le dire. Passer par
`lireToutesLesPages`, trié sur une clé unique.

- [ ] **Étape 2 : lire les agrégats**

Une seule requête sur `v_facture_couts`, filtrée sur les factures du projet.
Pas de lecture de `budget_reel` dans cet écran.

- [ ] **Étape 3 : afficher**

Par facture, à la suite du montant :
`Coûts rattachés <externes>` puis `Reste <montant_ht - externes>`, et
`dont X interne` à côté quand l'interne n'est pas nul.
**Les coûts rattachés excluent l'interne** (spec 6.8, appel de Claude).
Le reste **négatif s'affiche en rouge et ne bloque rien**.

- [ ] **Étape 4 : vérifier à l'écran**

Attendu : la somme des « coûts rattachés » de toutes les factures d'un lot
égale le total rattaché de ce lot dans le budget réel, à l'interne près.

- [ ] **Étape 5 : commit**

---

## Tâche 8 : le jeu de test

**Fichiers :**
- Modifier : `supabase/seed.sql`

- [ ] **Étape 1 : étendre le seed**

Il doit couvrir, selon la spec 7 : un lot à plusieurs factures, un lot à
facture unique (pour l'implicite), un lot sans facture, une ligne sans lot,
une facture annulée, et des coûts rattachés dans les trois statuts.
**Produit par la règle du code, pas écrit à la main en face d'elle** :
les rattachements se posent en SQL dérivé, comme les coûts l'ont été au
12/12.

- [ ] **Étape 2 : rejouer**

Run : `/opt/homebrew/bin/supabase db reset`
Attendu : toutes les migrations passent, le seed s'applique.

- [ ] **Étape 3 : compter les cas**

Run : une requête qui compte, par lot, les factures rattachables et les coûts
rattachés.
Attendu : les six cas de l'étape 1 sont présents.

- [ ] **Étape 4 : la suite complète**

Run : `npm test && cd packages/web && npx eslint src && npm run build`
Attendu : tout vert, 0 erreur de lint, build OK.

- [ ] **Étape 5 : commit**

---

## La suite, demandée par Hugo le 12/12/2026

**Cocher des lignes dans la vue par poste, puis leur appliquer d'un coup un
statut, une facture ou un tiers.** Hors périmètre de cette livraison, mais
elle doit l'accueillir sans réécriture.

Ce qui existe déjà : `applyTiersToBloc` pose un tiers sur les lignes vides
d'un bloc, `setGroupe` écrit des champs sur les lignes d'un tiers.

Ce qui manque : la sélection elle-même, et une barre d'actions qui paraît
quand des lignes sont cochées.

**Donc, dans la tâche 4 :** `rattacherLeGroupe(lignes, factureId)` prend une
**liste de lignes quelconque**, jamais un identifiant de bloc ou de lot. Les
boutons de bloc et de lot ne sont que deux façons de constituer cette liste ;
une sélection manuelle en sera une troisième, sans toucher au chemin
d'écriture.

---

## Pour finir

- [ ] Mettre à jour `docs/CHANTIER_ARGENT.md` section 0 : l'étape 5 est
      livrée, avec ce qui reste ouvert (le format de la colonne « reste »,
      figé à l'étape 6 ; le « payé déductible », reporté à l'étape 6 ; la vue
      par tiers qui n'est pas un lieu de rattachement).
- [ ] Vérifier qu'aucun tiret cadratin n'est entré en interface.
      Run : `grep -rn "—" packages/web/src --include=*.jsx | grep -v "^.*://" | grep -iE "'[^']*—|\"[^\"]*—|>[^<]*—"`
      Attendu : rien de neuf.
- [ ] **Ne pas pousser les deux migrations.** Les nommer à Hugo et attendre.
