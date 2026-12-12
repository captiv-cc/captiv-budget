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

- **Claude écrit les migrations et peut les pousser**, depuis la réparation de
  l'historique le 11/12/2026, mais jamais sans que Hugo nomme la migration dans
  son message. Accord explicite, migration par migration, pas d'autorisation
  permanente. Voir « Base de données » plus bas.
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

**L'historique est réparé depuis le 11/12/2026.** Local et distant sont
alignés sur les quatre mêmes versions, et `supabase db push --dry-run` répond
« Remote database is up to date ». `db push` est donc redevenu sûr.

Avant, c'était le contraire : 163 migrations dans le dossier, seize lignes
dans l'historique distant, aucune correspondance, et tout appliqué à la main
dans l'éditeur SQL. La réparation a consisté à poser `schema_prod.sql` comme
migration de base, à archiver les 163 anciennes dans `migrations_archive/`, à
marquer les quatre versions courantes comme appliquées, puis à vider
l'historique des entrées à l'ancienne convention, que le CLI refuse de lire.

### Ce que ça change

`supabase/migrations/` redevient la vérité : ce qui y est écrit est ce qui
tourne. Une nouvelle migration part par `db push`, plus par copier-coller.

**Claude ne pousse jamais en production sans que Hugo nomme la migration dans
son message.** Pas d'autorisation permanente. C'est une règle de prudence, pas
une limite technique.

Une pile locale complète tourne avec `supabase start`, sur le port **54331**
et non 54321, déjà pris par CleanMyMac sur cette machine. `supabase db reset`
rejoue le baseline, les migrations et `seed.sql`, qui monte une organisation,
trois comptes de test et un projet garni de quoi remplir les écrans denses.

### Le schéma réel vit dans schema_prod.sql

`supabase/schema.sql` date du commit initial et ne vaut plus rien.
`schema_prod.sql` est le dump de la production, 130 tables, 141 fonctions,
336 policies. **Avant d'ajouter une colonne ou une table, l'y chercher.**
Des colonnes existent sans migration qui les crée (`contacts.siret`,
`contacts.tva_intracommunautaire`).

Il reste 34 fichiers `.sql` à la racine de `supabase/`, hors du dossier
`migrations/`, dont on ne sait pas s'ils sont passés.

### Nommage : pas de suffixe lettre

Le CLI Supabase n'accepte que `<timestamp>_nom.sql` avec un timestamp purement
numérique. **Il ignore silencieusement tout fichier dont le nombre est suivi
d'une lettre** (`20261210a_...`), en affichant juste `Skipping migration`. Et
`migration repair` refuse ces versions-là, alors que c'est lui qui les
suggère : il a fallu les retirer de l'historique en SQL direct.

**57 des 163 migrations archivées sont dans ce cas.** L'ancienne convention
`AAAAMMJJ<lettre>_sujet.sql` était une erreur.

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

### Une policy doit comparer le secret, pas constater qu'il existe

`USING (public_token IS NOT NULL)` n'est pas un contrôle d'accès. La colonne
ayant un `DEFAULT uuid_generate_v4()`, tout devis en possédait un, donc la
condition était vraie pour tous : n'importe qui pouvait lire le titre, la
marge et le message client de **tous les devis de toutes les organisations**
avec la seule clé anon, qui est publique. Trouvé et corrigé le 11/12/2026
(`20261211170000_devis_public_token_fuite.sql`).

Le jeton doit être **comparé** à celui que présente le demandeur, et comme il
ne peut pas l'être depuis une policy, cela passe par une fonction Edge avec la
clé de service, ou par une fonction `SECURITY DEFINER` qui prend le jeton en
argument. C'est d'ailleurs ce que faisait déjà `devis-public` : la policy
n'ouvrait qu'une seconde porte, sans serrure.

`npm run test:db` refuse désormais toute policy de cette forme.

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

**Et le `REVOKE` à `PUBLIC` ne ferme pas `authenticated`.** La base porte un
`ALTER DEFAULT PRIVILEGES` du propriétaire `postgres` qui accorde `EXECUTE`
**nominativement** à `authenticated` et `service_role` sur chaque fonction
créée. Un droit nominatif ne se retire pas en retirant `PUBLIC`, et enlever la
ligne `GRANT` ci-dessus n'y change rien non plus : `pg_proc.proacl` portait
toujours `authenticated=X/postgres`. Trouvé le 11/12/2026 sur
`prochain_numero_lot`, en lisant `pg_default_acl`.

Donc pour une fonction qui ne doit pas être appelable par un compte
utilisateur, par exemple parce qu'elle est là pour un trigger et ne vérifie
aucune appartenance :

```sql
REVOKE EXECUTE ON FUNCTION public.ma_fonction(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.ma_fonction(uuid) FROM anon, authenticated;
```

Un trigger `SECURITY DEFINER` dont le propriétaire est le même n'a alors besoin
d'aucun `GRANT` : il s'exécute avec les droits du propriétaire, pas avec ceux de
l'appelant. Vérifié en créant un lot depuis l'app avec un compte `authenticated`.

`npm run test:db` compte les fonctions exécutables par `anon` et refuse de
passer si le total dérive. Quand on ouvre volontairement une fonction, on met le
compte à jour dans `supabase/tests/securite.sql`, jamais l'inverse.

### Les jours de tournage sont dans metadata, pas dans date_debut

`projects.date_debut` est vide sur la plupart des projets en production. Les
jours de tournage vivent dans **`projects.metadata.periodes.tournage.ranges`**,
que la fiche projet possède et propage ensuite au planning sous forme d'events
en lecture seule (`projectPeriodSync.js`). Passer par `extractPeriodes()` et
`expandDays()` de `lib/projectPeriodes.js`, qui savent aussi relire les
anciennes chaînes libres.

`jours_tournage` existe en base mais **aucun écran ne la lit** : ce n'est pas
la source.

Une règle de l'accueil adossée à `date_debut` ne voyait aucun projet de Hugo :
NICOLLIN affichait « TOURNAGE · 2 jours · 09/12 16/12 » sur sa fiche pendant
que l'accueil annonçait « aucune date posée ».

### Les présences ont une source et un miroir

La vérité des présences est dans **`projet_session_membres.presence_days`**,
celle que lit la page Logistique, qui exige donc une session. La colonne
`projet_membres.presence_days` n'en est qu'un **miroir**, resynchronisé après
coup, et il arrive qu'il reste en arrière : sur TEST CAPTIV, l'accueil
annonçait « 5 personnes sans hébergement » quand la Logistique affichait
« Aucune présence planifiée ».

De même, l'hébergement attribué se lit dans
`projet_logistique_hebergement_membres`, pas dans le champ texte
`projet_membres.hebergement`, qui précède la logistique V1 et n'est plus
édité que dans la fiche membre.

### Le suivi des contrats vit dans Embauches, pas dans projet_membres

`embauches` porte `infos_recues`, `contrat_fait` et `contrat_signe`, et c'est
la seule table où l'information est réellement tenue. Les conditions sont
définies une fois dans `features/embauches/ATraiter.jsx` :

```
contrat à faire   = !contrat_fait
à faire signer    = contrat_fait && !contrat_signe
```

Tout écran qui parle de contrats doit les reprendre telles quelles, sous peine
d'annoncer un autre chiffre que celui de l'écran vers lequel il renvoie. Même
chose pour `infosManquantes()`, qui **a besoin de `contact_id`, `nom` et
`prenom`** dans le select : sans eux, `estAPourvoir()` tient chaque ligne pour
un poste à pourvoir et ne signale jamais rien.

**Partir du dossier, pas du projet.** `embauche_dossiers` porte `statut`,
`date_debut`, `date_fin` et `project_id` ; les projets, eux, n'ont souvent
aucune date en production, les dates de tournage vivant dans le dossier et
dans `embauche_jours`. Une règle de l'accueil partant des projets « dont la
`date_debut` approche » ne voyait aucun des dossiers de Hugo. La vue
d'ensemble `/embauches` est réservée aux admins ; un dossier sans projet ne se
signale donc qu'à eux.

**Ne pas se servir de `projet_membres`** pour ça. `movinmotion_contrat_ok` est
un booléen hérité, `movinmotion_statut` n'est presque jamais renseigné, et
`regime` est **nullable sans défaut**, donc vide sur la plupart des lignes en
production. Une règle de l'accueil adossée à ces colonnes annonçait « 1
intermittent sans contrat » pendant que l'écran Embauches affichait
« 0/7 signés ».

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

## Échelle typographique

Six pas, et rien entre eux, définis dans `src/index.css` :

```
10 px  micro      étiquettes capitales, pastilles, mentions
11 px  petit      métadonnées sous une ligne, légendes
12 px  courant    le corps du Desk              (text-xs)
14 px  confort    lecture posée, texte suivi     (text-sm)
16 px  section    titre de section               (text-base)
20 px  page       titre de page                  (text-xl)
```

Le Desk comptait seize tailles pour 3 787 usages, dont 10, 10.5, 11, 12 et
13 px : des écarts trop faibles pour se lire comme une hiérarchie, assez
nombreux pour se lire comme du désordre. Les six tailles hors échelle ont
été repliées le 11/12/2026, et une règle `no-restricted-syntax` dans
`eslint.config.js` refuse toute nouvelle valeur libre autre que 10 et 11 px.

`text-lg` (18 px) et les tailles d'affichage (24, 30, 36) survivent sur des
écrans non repris. Elles se replieront quand on y touchera : ce ne sont pas
des pas supplémentaires.

## Jamais de dialogue du navigateur

**Pas de `window.confirm`, pas de `window.alert`, pas de `window.prompt`.**
Le navigateur les rend à sa façon, avec « localhost:3000 indique » en en-tête
et des boutons qui ne ressemblent à rien du Desk.

`lib/confirm.js` les remplace tous les trois : `confirm({ title, message,
confirmLabel, danger })` et `prompt({ ... })`, deux promesses, un
`<ConfirmHost />` monté une fois dans `App.jsx`. Le dialogue gère le clic sur
le fond, Échap, Entrée et le focus. Une erreur, elle, passe par
`notify.error`, jamais par un `alert`.

**Un écouteur `keydown` global doit laisser Échap au dialogue ouvert**, en
sortant sur `document.querySelector('[role="dialog"]')`. Sans ça, se raviser
devant une confirmation annulait l'action et vidait la sélection du budget
réel en même temps.

## Une seule case à cocher

**Au repos, un contour de `--brd` sur fond transparent. Jamais une case
native :** le navigateur la rend en carré blanc plein sur fond sombre, et
vingt-neuf d'entre elles passent avant les montants qu'elles accompagnent.
Cochée, fond `--blue-solid` bordé de `--blue`, coche blanche ; à moitié, un
trait. Le fond n'est pas `--blue` : une coche blanche dessus tombe sous
2,5:1.

Le dessin est dans `.case-selection` (`src/index.css`). Sur un
`<input type="checkbox">`, une classe suffit, et le label cliquable, le
clavier et les formulaires continuent de marcher.

Deux composants font le même dessin en `<button role="checkbox">`, écrits
avant, sur les mêmes couleurs (la taille, elle, se règle par contexte) : `features/livrables/components/Checkbox.jsx`,
qui a en plus un mode `subtle` (opacité 0.4 au repos), et
`features/materiel/components/SelectCheckbox.jsx`. Les reprendre n'apporterait
rien ; en écrire un troisième, si.

Il reste **46 cases natives dans 31 fichiers**, à reprendre écran par écran
quand on y touche, comme les vides et les tailles de texte.

## Les vides ne pèsent pas plus que ce qu'ils disent

`components/ui/EtatVide.jsx` : une phrase, alignée à gauche. Le motif
précédent, une icône de 40 px centrée entre deux marges de 24, faisait
occuper six lignes à « Aucune deadline dans les 14 jours ».

Ça ne vaut **pas** pour l'écran vide d'un module entier (Embauches à la
première ouverture) : là, le vide est le contenu principal, il doit
expliquer et offrir d'agir.

Il reste 43 fichiers au motif ancien, à reprendre écran par écran.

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
