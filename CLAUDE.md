# CAPTIV DESK

Outil tout-en-un pour les sociétés de production audiovisuelle : projets, devis,
budgets, budget réel, plannings, déroulés, logistique, matériel, embauches,
contenus, facturation.

Monorepo npm workspaces. `packages/web` (le Desk, Vite + React), `packages/mobile`
(Expo), `packages/shared`. Base Supabase (Postgres + RLS), déploiement Vercel
automatique sur `main`.

---

## Les règles qui ne se négocient pas

1. **Jamais de tiret cadratin (—) dans un texte d'interface.** Ni dans les libellés,
   ni dans les messages, ni dans les PDF. Dans le code et les commentaires, c'est
   libre.
2. **Tout s'écrit en français**, interface comme commentaires de code.
3. **Pas de JavaScript inventé en TypeScript.** `packages/web` est en JS pur, en
   `.jsx`. Ne pas introduire TypeScript.
4. **Le moins de clics et de mouvements possible.** C'est le critère qui tranche
   quand deux dessins se valent.
5. **Jamais de choix implicite pour un export.** Si un PDF ou un XLSX peut sortir
   sous deux formes, on demande.
6. **La liste de Hugo fait foi.** Quand il donne une liste de champs ou d'écrans,
   elle est exhaustive. On n'ajoute rien « au cas où ».
7. **Copie sobre.** Pas de superlatif, pas de ton commercial, pas de phrase qui
   sonne comme une IA.

## Qui fait quoi

- **Claude écrit les migrations, Hugo les applique.** Jamais l'inverse sans son
  accord explicite, migration par migration. Voir « Base de données » plus bas.
- Claude lint, teste, build, commit et pousse sur `origin/main`.
- Les messages de commit se terminent par la ligne `Co-Authored-By`.

## Commandes

```bash
npm run dev          # le Desk sur localhost:3000
npm test             # vitest, depuis la racine ou packages/web
npm run lint         # eslint, depuis packages/web
npm run build        # ce que la CI vérifie
```

La CI (`.github/workflows/ci.yml`) fait lint → tests → build sur chaque push et
chaque PR vers `main`. Elle doit rester verte.

---

## Base de données

**L'historique des migrations de la production est vide.** 106 migrations dans
`supabase/migrations/`, une seule tracée côté distant : tout a été appliqué à la
main dans l'éditeur SQL. Conséquence : `supabase db push` rejouerait tout et
casserait la base. **Ne jamais lancer `db push` avant que l'historique soit
réparé** (`supabase migration repair --status applied <version>`).

**Le schéma réel n'est écrit nulle part.** `supabase/schema.sql` date du commit
initial. Des colonnes existent en production sans aucune migration qui les crée
(`contacts.siret`, `contacts.tva_intracommunautaire`). **Avant d'ajouter une
colonne ou une table, vérifier qu'elle n'existe pas déjà**, en lisant le code qui
touche la table plutôt qu'en se fiant aux migrations.

Il y a aussi 34 fichiers `.sql` à la racine de `supabase/`, hors du dossier
`migrations/`, dont on ne sait pas s'ils sont passés.

### Les migrations ne reconstruisent pas la base

Vérifié le 10/12/2026 en montant une pile Supabase locale : **elle échoue à la
première migration.** `20260412_clients_enrich.sql` fait un
`ALTER TABLE clients RENAME COLUMN` sur une table qui n'existe pas encore, parce
que la base d'origine vient de `supabase/schema.sql`, collé à la main dans
l'éditeur SQL en avril et jamais entré dans la chaîne des migrations.

Donc `supabase/migrations/` n'est pas un historique rejouable, c'est une pile de
correctifs posés sur une base créée ailleurs. Tant que le schéma de production
n'est pas extrait et posé en migration de base, **on ne peut pas monter de base
locale**, et `supabase db push` reste interdit.

### Nommage : pas de suffixe lettre

Le CLI Supabase n'accepte que `<timestamp>_nom.sql` avec un timestamp purement
numérique. **Il ignore silencieusement tout fichier dont le nombre est suivi
d'une lettre** (`20261210a_...`), en affichant juste `Skipping migration`.

**57 des 163 migrations du dossier sont dans ce cas**, donc invisibles pour
l'outillage. L'ancienne convention `AAAAMMJJ<lettre>_sujet.sql` était une erreur.

Pour les nouvelles : `AAAAMMJJHHMMSS_sujet.sql`, exemple
`20261210143000_embauche_pieces_anon.sql`.

---

## Les pièges déjà payés

### RLS et anon

**Une policy ouverte à `anon` ne doit jamais interroger une table dont la RLS
exclut `anon`.** La sous-requête renvoie zéro ligne, la condition est toujours
fausse, et le refus est silencieux. Passer par une fonction `SECURITY DEFINER`
qui ne renvoie qu'un booléen.

Dans une policy, un cast `::uuid` sur une valeur mal formée **lève une erreur** au
lieu de refuser. Protéger par une regex avant le cast.

`contacts` est lisible par tous les utilisateurs de l'organisation, prestataires
compris (`contacts_scoped_read`). En tenir compte avant d'y mettre une donnée
sensible.

### Toute nouvelle fonction est ouverte à anon par défaut

PostgreSQL accorde nativement `EXECUTE` à `PUBLIC` sur chaque fonction créée, et
`PUBLIC` inclut `anon`. La clé anon étant publique, cela veut dire : appelable
depuis Internet. `ALTER DEFAULT PRIVILEGES ... REVOKE ... FROM PUBLIC` ne
neutralise pas ce défaut, essayé le 10/12/2026, sans effet.

**Donc toute migration qui crée une fonction lui retire PUBLIC explicitement**,
puis accorde à qui de droit :

```sql
REVOKE EXECUTE ON FUNCTION public.ma_fonction(uuid) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.ma_fonction(uuid) TO authenticated;
```

`npm run test:db` compte les fonctions exécutables par `anon` et refuse de
passer si le total dérive. Quand on ouvre volontairement une fonction, on met le
compte à jour dans `supabase/tests/securite.sql`, jamais l'inverse.

### PostgREST tronque à 1 000 lignes

Sans le dire. Paginer, et trier sur une clé unique sous peine de doublons et de
trous.

### Un onglet de projet a trois branchements

Il en manque un et l'onglet est invisible, sans erreur :

1. la route dans `src/App.jsx`
2. l'entrée dans `ProjetLayout.ALL_TABS`
3. **la clé dans `ProjectSideNav.GROUPS`** (c'est celle qu'on oublie)

### jsPDF

`autoTable` répète le `foot` sur chaque page. Mettre `showFoot: 'lastPage'`.

### Logos

`pickOrgLogo(org, mode)` dans `src/lib/branding.js` :
`'dark'` pour un fond sombre, `'light'` pour un fond clair, `'banner'` pour les
PDF blancs. Se tromper donne un logo noir sur fond noir.

### Calcul des embauches

`assiette = brut + majorations + fraisSoumis`
`facture = assiette × (1 + coef) + fraisNonSoumis + fraisDossierFacture`
Ne pas confondre `brut` (une ligne) et `brutTotal` (le dossier).

---

## Accessibilité

Les jetons sont dans `src/index.css`. `--txt-3` est le gris discret ; il est utilisé
près de 2 600 fois. Tout contrôle tactile doit faire 44 px de haut sur téléphone.
Vérifier le contraste avant d'introduire une nouvelle couleur de texte.

---

## Méthode de travail

- **Vérifier avant d'affirmer.** Une commande coûte moins cher qu'une erreur.
- **Lancer l'app avant de dire que ça marche.** Les bugs qui comptent (logo
  invisible, bouton illisible, upload refusé) ne sortent jamais des tests
  unitaires.
- **Dire ce qu'on n'a pas pu vérifier**, en fin de réponse.
- **Les chantiers se documentent dans `docs/CHANTIER_*.md`**, avec une section 0
  qui dit l'état, ce qui reste, ce que Hugo a écarté et les pièges. C'est ce qui
  permet de reprendre six mois plus tard.
