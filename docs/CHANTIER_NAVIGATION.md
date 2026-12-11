# CHANTIER NAVIGATION

Dégraisser les deux menus du Desk, n'afficher sur un projet que les outils
qu'il utilise, et prérégler cette liste par type de projet.

---

## 0. Où on en est

**État : livré, code sur `main`.** Les huit tâches sont écrites et relues. La
migration `20261211180000_outils_par_projet` est appliquée en production
depuis le 11/12/2026. Vérifié dans l'app qui tourne : le masquage par projet,
accès par URL compris, le mode replié, le tiroir mobile, le rail qui s'ouvre
sans décaler la page, la grille des préréglages dans Paramètres (échec de
chargement forcé compris) et toute la chaîne de création d'un projet.

**Ce qui reste :**

- Les mineurs reportés :
  - le cycle d'imports `ProjetLayout → ProjectSideNav → OutilsProjet → ProjetLayout`
  - une passe de contraste sur `--txt-3` à 10 et 11 px
  - le rail qui reste ouvert après une entrée au clavier
  - le panneau de notifications ancré à `left: 72px`, qui recouvre les
    libellés du rail ouvert
  - dernier écrit gagnant entre deux admins sur la grille des préréglages
- **Fermé le 11/12/2026 :** le plancher de 44 px oublié dans
  `GlobalNavDrawer.jsx` est posé, et une regle eslint le tient desormais. Voir
  « Le plancher tactile a une regle » plus bas.
- **Tranche par Hugo le 11/12/2026 :** le panneau Outils perd lui aussi ses
  cinq intertitres en capitales. Les deux surfaces se lisent a l'espacement.

### Le plancher tactile a une regle

`PLANCHER_TACTILE` dans `packages/web/eslint.config.js` refuse un `<a>`,
`<Link>` ou `<NavLink>` qui a l'allure d'une ligne cliquable sans
`style={{ minHeight: 44 }}`. Elle laisse passer ce que le CSS plancher deja :
les classes `ui-btn` et `rail-item`, et les roles button, tab et menuitem.

Elle vaut sur **tout le Desk**. Les **66 cibles preexistantes** qu'elle levait
ont ete reprises le 11/12/2026, dans 38 fichiers.

La reprise ne passe pas par un `minHeight` en ligne mais par la classe
`cible-tactile`, posee dans la media query `(pointer: coarse) and
(max-width: 768px)` de `index.css`. **Le plancher ne vaut donc qu'au doigt et
sous 768 px** : sur un ecran de bureau a la souris, ces liens gardent leur
taille d'origine, 16 a 28 px. Verifie des deux cotes le 11/12/2026 : le
tableau de bord projet affiche 16/17/17/28/17/17 px au bureau et 44 px partout
sur un telephone, sans debordement horizontal.

Trois des 66 n'avaient aucun display et ont recu `inline-flex items-center`
en plus, sans quoi `min-height` n'aurait rien fait sur un `<a>` en ligne.

`<label>` est volontairement hors de la regle : il sert surtout d'etiquette de
champ, et l'inclure levait 300 cas dont la quasi-totalite n'etait pas tactile.

**Ce que Hugo a écarté**, à ne pas reproposer :

- **Déduire les outils du contenu** pour les projets existants. Ils gardent
  tout affiché.
- **Fusionner les deux panneaux** (direction A, un seul panneau) et **passer
  les outils en barre horizontale** (direction B), pour le moment. Raisons en
  fin de section.
- **Le rail de gauche dans son principe** : rouvert le 11/12 pour le
  dégraissage visuel seulement, pas pour sa structure.
- **Appeler ça « template de projet ».** Voir § 5.3.

(Direction A : n'a de sens qu'avec un `Cmd+K` réel, aujourd'hui un bouton sans
fonction dans `Layout.jsx`. Direction B : 18 onglets ne tiennent pas sur une
ligne, elle reste la suite possible maintenant que les projets se dégraissent.)

**Les pièges** (détail en § 7) :

- **Afficher n'est pas autoriser.** Les filtres de permission passent avant
  le masquage ; le masquage ne ferme jamais une route, et un onglet masqué
  qu'on a ouvert reste dans le menu tant qu'il est ouvert.
- **`outils_actifs` est nullable et `NULL` veut dire « tout afficher ».
  Le socle (`projet`, `access`) n'est jamais stocké.** Écrire une liste
  complète à la place de `NULL` gèle le catalogue : un outil ajouté plus tard
  est invisible sur ce projet, sans rien qui le dise, alors que les 18 cases
  paraissent cochées. Ce défaut est arrivé dans la branche et c'est la
  relecture finale qui l'a vu, parce que le seed n'était pas produit par la
  même règle que l'application. `estComplet()` dans `lib/outils.js` ignore le
  socle ; une liste stockée avec le socle revient donc aussi à `NULL`.
- **La clé d'affichage est `tab.key`, jamais `tab.outil`** : trois des 18
  entrées partagent `outil: 'budget'` et une n'a pas d'`outil`.
- **La migration omet volontairement `outils_actifs` de
  `projects_guard_admin_cols`**, parce que Hugo a décidé que quiconque peut
  modifier la fiche d'un projet peut régler ses outils. Ce garde est une liste
  noire qui réécrit `NEW := OLD` sans erreur : y ajouter la colonne ferait
  annoncer au panneau des enregistrements qui n'ont pas eu lieu.
- **Un onglet demande trois branchements** (route, `ALL_TABS`,
  `ProjectSideNav.GROUPS`) ; le masquage n'en ajoute pas un quatrième.

---

## 1. Pourquoi

Le Desk montre deux navigations côte à côte dès qu'on entre dans un projet :
un rail d'icônes de 64 px, puis un panneau de 240 px et 18 onglets. Soit
**304 px de chrome avant la première information**, et deux surfaces sombres
qui ne suivent pas les mêmes règles.

Hugo, le 11/12/2026, sur ce que ça lui fait : « le côté où le design ne fait
pas trop moderne, la succession d'icônes, la densité ». Trois choses, et la
première est la bande d'icônes sans libellé, qu'on ne peut pas parcourir des
yeux : il faut survoler pour savoir.

Le panneau du projet, lui, souffre d'autre chose. Il porte cinq intertitres en
capitales pour 18 entrées, et un seul de ces groupes, « Production », en
contient douze. Les quatre autres réunis font six lignes. Les intertitres
promettent une hiérarchie que le contenu ne tient pas.

Et surtout, **aucun projet n'utilise les 18 outils**. NICOLLIN x MTP x MARCHE
DE NOEL est un événement de deux jours : il n'a pas de musiques à déclarer, pas
de plans à dessiner, pas de moodboard. Ces onglets sont du bruit permanent.

---

## 2. Buts, non-buts, anti-buts

### Buts

- Les deux menus se parcourent des yeux, sans survol et sans compter les lignes.
- Un projet n'affiche que les outils dont il se sert.
- On ajoute et on retire un outil d'un projet, en deux clics, depuis le projet.
- Un projet neuf arrive déjà réglé, d'après son ou ses types.

### Non-buts

- **La structure ne change pas.** Deux panneaux restent deux panneaux, les
  routes restent les routes. C'est la direction C, choisie par Hugo.
- `Cmd+K` reste un placeholder. Ce chantier ne s'y adosse pas.
- Les permissions ne bougent pas. Aucune ligne de `permissions.js` n'est
  touchée, aucun droit n'est accordé ni retiré.
- Le rail global ne change pas d'entrées. On le dégraisse, on ne le
  réorganise pas.
- **L'app mobile ne fait pas partie du chantier.** Décidé par Hugo le
  11/12/2026. `packages/mobile` garde son menu en dur
  (`src/components/BurgerButton.js` : Logistique, Matériel, Équipe, Infos
  projet) et ne lit pas `outils_actifs`. Conséquence assumée : un projet qui
  masque Logistique continue de l'afficher sur le téléphone de son équipe
  terrain, c'est-à-dire là où le dégraissage compterait le plus. On y revient
  dans un second temps, quand le web aura fait ses preuves ; cela supposera de
  remonter la logique dans `packages/shared` et un build TestFlight. C'est
  aussi pourquoi `lib/outils.js` vit dans `packages/web/src` (§ 6.4) et non
  dans `shared` : le déplacer le jour venu est moins cher que de partager
  maintenant un code qu'un seul client utilise.

### Anti-buts

Ce qui ferait de ce chantier un échec même en marchant :

- **Un onglet qui disparaît sans explication.** C'est le piège déjà payé sur
  ce projet : il manque un des trois branchements, l'onglet n'est plus là, et
  rien ne le dit. Un outil masqué doit se retrouver.
- **Deux systèmes de visibilité qui se contredisent.** Si masquer un outil
  pouvait empêcher quelqu'un d'y accéder, on aurait fabriqué un deuxième
  contrôle d'accès, en parallèle de celui qui existe, sans RLS derrière.
- **Un menu qui change tout seul.** Un admin modifie un préréglage pendant un
  tournage, et le menu de douze projets bouge sous les doigts de leurs équipes.

---

## 3. Contraintes

Celles du projet, rappelées parce qu'elles cadrent le travail :

- `packages/web` est en **JS pur, en `.jsx`**. Pas de TypeScript.
- **Tout en français**, interface et commentaires.
- **Jamais de tiret cadratin** dans un texte d'interface.
- **Six tailles de texte**, pas une de plus. Une règle `no-restricted-syntax`
  dans `eslint.config.js` refuse toute valeur libre autre que 10 et 11 px.
- **44 px de haut** pour tout contrôle tactile sur téléphone. La règle CSS ne
  vise que `button` et `.ui-btn` : un `<a>` demande un `minHeight` explicite.
  Oubli commis deux fois sur l'accueil.
- **Un onglet de projet a trois branchements** : la route dans `App.jsx`,
  l'entrée dans `ProjetLayout.ALL_TABS`, et la clé dans
  `ProjectSideNav.GROUPS`. C'est la troisième qu'on oublie.
- **Toute fonction SQL créée est ouverte à `anon` par défaut.** `REVOKE
  EXECUTE ... FROM PUBLIC` explicite, puis `GRANT` à qui de droit.
  `npm run test:db` compte et refuse la dérive.
- **Claude ne pousse pas la migration sans que Hugo la nomme** dans son
  message. Accord explicite, migration par migration.

---

## 4. Les deux axes, et pourquoi ils ne se touchent pas

C'est la clé du chantier, et Hugo l'a posée deux fois : « un outil "affiché"
n'est pas égal à une permission de voir / modifier / commenter par un membre ».

| | **Afficher** | **Permettre** |
|---|---|---|
| La question | Ce projet s'en sert-il ? | Cette personne y a-t-elle droit ? |
| Porté par | le projet | la personne |
| Décidé par | qui édite le projet | un admin, via Accès |
| Vit dans | `projects.outils_actifs` (nouveau) | `project_access_permissions` (existe) |
| Protège | rien | l'accès, avec la RLS derrière |
| Si on se trompe | un menu encombré | une fuite |

**Le menu affiche un outil si le projet l'utilise ET que la personne y a
droit.** Jamais l'inverse. Masquer ne donne aucun droit, afficher n'en retire
aucun.

Et la conséquence qui compte : **masquer un outil ne ferme pas sa route.** Un
lien direct vers `/projets/:id/musiques` sur un projet qui a masqué Musiques
répond normalement, si la personne y a droit. Les données restent, les
permissions tranchent. Le masquage ne règle que le menu.

**Conséquence sur les règles de l'accueil.** `features/accueil/regles.js`
renvoie des liens profonds vers Déroulé, Embauches, Logistique et Livrables.
Elles **ne changent pas** et ne consultent pas `outils_actifs`. Un projet qui
masque Logistique recevra quand même « 5 personnes sans hébergement », et le
lien marchera : la route reste ouverte, et § 6.2 garantit que l'onglet ouvert
figure toujours dans le menu, fût-il masqué. On arrive donc sur une page
accessible, visible dans le menu, et marquée « masqué ». Il n'y a pas deux
écrans qui se contredisent, il y a une alerte qui reste vraie sur un outil
qu'on avait rangé. Faire taire les règles serait pire : le projet aurait un
problème que plus rien ne signale.

Si on faisait l'inverse, on aurait un contrôle d'accès de façade : quelque
chose qui a l'air de protéger, qui ne protège pas, et sur lequel quelqu'un
finira par compter. Le Desk a déjà payé cette erreur une fois, avec
`USING (public_token IS NOT NULL)`.

---

## 5. Les approches, et celles qu'on a écartées

### 5.1 La forme des menus

Trois directions ont été dessinées et montrées à Hugo le 11/12.

**A, un seul panneau contextuel.** Le rail global s'efface à l'entrée d'un
projet ; le panneau devient celui du projet, avec un retour en haut. Supprime
la bande d'icônes et un panneau entier, rend 80 px au contenu. *Écartée* : ne
tient que si `Cmd+K` existe, sinon aller du projet à Compta demande un détour.

**B, les outils en barre haute.** Le rail garde l'application, les outils du
projet passent en onglets horizontaux sous le titre. La plus moderne, celle
qui rend le plus de largeur. *Écartée pour maintenant* : suppose les projets
déjà dégraissés, sinon tout finit derrière un « ··· ». Reste la suite possible.

**C, les deux panneaux dégraissés.** On garde la structure, on retire ce qui
pèse. *Choisie par Hugo.* Sans risque de régression de navigation, et le
dégraissage porte surtout parce qu'il arrive avec les outils par projet.

### 5.2 Ce qu'affichent les projets le jour de la sortie

**Tout affiché.** *Choisi par Hugo.* Rien ne bouge sur les 13 projets en
cours. Il règle ce qu'il veut, quand il veut.

**Déduit du contenu** (un outil apparaît s'il contient déjà quelque chose).
*Écarté* : change le menu de 13 projets sans que personne l'ait demandé.

**Préréglé par type, rétroactivement.** *Écarté* avec le précédent, pour la
même raison.

Pour les **projets neufs**, en revanche, c'est le préréglage par type qui
s'applique (§ 6.3).

### 5.3 Où vivent les préréglages, et comment on les appelle

Dans **Paramètres → Outils**. L'emplacement existe déjà :
`pages/admin/Settings.jsx:38` déclare l'onglet, avec un placeholder
« Catalogue d'outils » et rien derrière.

**Pas « template ».** Le premier onglet du même écran s'appelle « Templates
métiers » et règle les permissions par métier (`metiers_template`,
`metier_template_permissions`). Deux réglages voisins nommés pareil, dont l'un
règle l'affichage et l'autre les droits, c'est l'erreur que tout ce document
cherche à éviter. Le nouveau s'appelle **« Préréglages par type »**.

---

## 6. Ce qui est décidé

### 6.1 Le dégraissage des deux menus

**Le rail global** (`components/Layout.jsx`).

- Il **s'ouvre au survol**, de 64 px à 200 px, en recouvrement du contenu et
  non en le poussant : aucun reflux, aucun saut de mise en page. Les libellés
  apparaissent à côté des icônes. C'est la réponse directe à « la succession
  d'icônes » : on peut lire le rail au lieu de le deviner.
- Les tooltips au survol de chaque icône **disparaissent**, devenus inutiles.
- **Un seul séparateur**, avant le bloc Paramètres, au lieu des quatre
  actuels. Celui du pied de page, sous l'avatar, ne compte pas et reste. Les groupes se lisent à l'espacement.
- L'espace entre icônes passe de 2 à 8 px. Le rail perd en compacité ce qu'il
  gagne en lisibilité ; il garde les mêmes entrées.
- Au clavier, le focus ouvre le rail comme le survol.
- **Là où il n'y a pas de survol, rien ne change.** Le rail est rendu
  `hidden sm:flex` : il s'affiche donc dès 640 px, tablette tactile comprise,
  où ni survol ni focus n'existent. L'ouverture au survol est gardée derrière
  `@media (hover: hover)`, et **les tooltips restent** sur les appareils
  tactiles. Les supprimer partout donnerait, sur une tablette, une bande
  d'icônes muettes : la plainte de départ, en pire. *Arbitrage de Claude.*

**Le panneau du projet** (`components/ProjectSideNav.jsx`).

- **Les cinq intertitres en capitales disparaissent.** Ils annonçaient une
  hiérarchie que la répartition ne tient pas (12 entrées sur 18 dans un seul
  groupe). Les groupes de `GROUPS` restent dans le code, pour l'ordre, et se
  lisent désormais à l'espacement : 16 px entre deux groupes, 2 px à
  l'intérieur.
- **Le titre « PROJET » en haut du panneau disparaît** : le fil d'Ariane et le
  titre de la page le disent déjà deux fois.
- Les lignes passent à 14 px (`text-sm`), contre 12 aujourd'hui, et gagnent de
  la hauteur. Moins d'entrées permet de les rendre plus lisibles.
- Chaque ligne fait **44 px de haut au minimum sur téléphone**, `minHeight`
  explicite puisque ce sont des `<a>`.
- **Le mode replié reste, intact.** `ProjectSideNav` sait déjà se replier à
  48 px, avec `⌘B` et une persistance en `localStorage`. On n'y touche pas :
  c'est l'utilisateur qui le demande, ce n'est pas la densité qu'on lui
  impose. Le bouton de repli vit dans le bandeau qui portait le titre
  « PROJET » : le bandeau reste, le mot part. Replié, le bouton « Outils »
  devient son icône seule. *Arbitrage de Claude ; supprimer un raccourci
  clavier ne se décide pas à la place de Hugo.*

### 6.2 Les outils affichés par projet

**Le modèle.** Une colonne `projects.outils_actifs text[]`, nullable.

- `null` veut dire **tout afficher**. C'est la valeur des 13 projets
  existants et de tout projet antérieur au chantier : aucune reprise de
  données, aucun script de remplissage, rien ne bouge chez Hugo.
- Non nulle, c'est la liste des clés d'onglet affichées.

**La clé est celle de l'onglet, pas celle de l'outil.** Voir § 7, premier
piège : trois onglets partagent `outil: 'budget'`.

**Le socle ne se masque pas** : `projet` et `access`. Le premier est la page
d'arrivée d'un projet, le second est la porte qui permet de réparer les
droits. Les masquer donnerait un projet sans entrée et un admin sans issue.

**Où ça se règle.** Un bouton « Outils » en bas du panneau du projet ouvre un
panneau de cases à cocher, les 18 onglets, le socle grisé et coché. Deux
clics : ouvrir, cocher. Les modifications s'appliquent à la fermeture.

**Décocher demande confirmation, sans compter.** « Masquer Musiques ne
supprime rien. L'outil et ses données restent, ils sortent du menu. » C'est le
garde-fou contre l'anti-but n° 1.

*Arbitrage de Claude, pas de Hugo.* La version précédente de ce document
promettait une pastille sur les outils non vides et un décompte dans la
confirmation (« contient 14 titres »). Abandonné : un outil n'est presque
jamais une table. Logistique en couvre six, Moodboard cinq, Déroulé quatre, et
Factures, Budget réel et Dashboard n'ont aucune donnée propre, ce sont des
lectures d'autre chose. Le compte aurait coûté 18 requêtes à chaque ouverture
du panneau, ou une fonction `SECURITY DEFINER` et la migration qui va avec,
pour un ornement. La confirmation sans chiffre protège aussi bien : ce qu'elle
doit dire, c'est que rien n'est supprimé. La pastille reste possible plus
tard, si l'usage la réclame.

**L'onglet ouvert est toujours dans le menu**, même masqué, avec une mention
« masqué » en gris à côté de son nom et une case à cocher pour le remettre.
Quelqu'un qui arrive par un lien direct voit où il est et comment y rester.

**Qui peut régler : tous ceux qui éditent la fiche projet.** Décidé par Hugo
le 11/12/2026, contre la recommandation de Claude. C'est une propriété du
projet, au même titre que ses dates, pas un réglage d'administration.

En clair, c'est `can_edit_outil(id, 'projet_info')` qui tranche, la condition
que la policy `projects_scoped_update` applique déjà. **`outils_actifs` ne
rejoint donc PAS la liste du trigger `projects_guard_admin_cols`**, qui fige
`org_id`, `client_id`, `status`, `archived_at`, `ref_projet`, `bon_commande`,
`date_devis` et `note_prod` pour les profils non administrateurs. C'est une
ligne à ne pas écrire, et elle se voit mal : la migration doit porter un
commentaire qui dit que l'omission est voulue.

Conséquence assumée : un prestataire externe à qui on a donné l'édition de la
fiche peut remodeler le menu que voit toute l'équipe du projet. Cela ne lui
donne aucun droit nouveau sur les données (§ 4), seulement sur la forme du
menu. Revenir là-dessus demanderait une seconde migration.

### 6.3 Les préréglages par type

**Le modèle.** Une table `org_outils_prereglages` : `org_id`, `type_projet`
(texte, l'une des huit valeurs), `outils text[]`, plus les horodatages.
Une ligne par type et par organisation. Un type sans ligne n'a pas de
préréglage.

Les huit types sont aujourd'hui **en dur** dans `ProjetTab.jsx:1197` :
Corporate, Fiction, Publicité, Clip, Documentaire, Événement, Captation,
Autre. L'écran de préréglages lit cette même liste ; elle est extraite dans
une constante partagée, et ne devient pas une table dans ce chantier.

**L'écran.** Paramètres → Outils. Les huit types en colonne, les 18 outils en
lignes, des cases. Admin seulement, comme tout l'écran Paramètres.

**L'application.** À la **création d'un projet seulement**.

- Plusieurs types, c'est l'**union** : un projet « Événement » et « Captation »
  reçoit les outils des deux listes. L'intersection appauvrirait le projet à
  mesure qu'on le décrit mieux.
- Aucun type, ou aucun type préréglé : `outils_actifs` reste `null`, donc tout
  s'affiche.
- **Tout décoché vaut pas de préréglage.** Décocher les 18 cases d'un type
  dans la grille supprime sa ligne ; cela ne crée pas un préréglage vide. Sans
  cette règle, un projet neuf de ce type arriverait avec deux onglets, Projet
  et Accès, et on ne le rattraperait qu'en le recréant. *Arbitrage de Claude.*
- **Le préréglage s'applique côté client**, dans la modale de création
  (`Projets.jsx`), par une écriture qui suit la création. Pas dans le RPC
  `create_project_safe` : il est `SECURITY DEFINER` et `GRANT`é à `anon` en
  production, donc le toucher engage la sécurité pour un gain nul aujourd'hui,
  le Desk n'ayant qu'un seul chemin de création. Si un deuxième apparaît
  (mobile, duplication), c'est là qu'il faudra le déplacer dans le RPC.
  *Arbitrage de Claude.*

**C'est une photo, pas un lien.** Le projet reçoit sa liste et la garde.
Modifier un préréglage plus tard ne touche aucun projet existant, et
**changer le type d'un projet ne retouche pas ses outils**. Hugo, le
11/12 : « on peut ajouter / modifier les tools d'un projet indépendamment de
son type ». Le préréglage sert une fois, au premier jour ; après quoi le
projet est seul maître de sa liste.

Conséquence assumée : un projet créé avant qu'un préréglage existe ne le
recevra jamais. C'est le prix de l'anti-but n° 3, et il est moins cher.

### 6.4 Ce que ça touche

| Fichier | Ce qui change |
|---|---|
| `components/Layout.jsx` | rail : survol, séparateurs, espacement |
| `components/ProjectSideNav.jsx` | intertitres, tailles, filtrage, bouton Outils |
| `pages/ProjetLayout.jsx` | `TABS` filtre aussi sur `outils_actifs` ; les routes, non |
| `pages/admin/Settings.jsx` | l'onglet Outils cesse d'être un placeholder |
| `pages/admin/OutilsTab.jsx` | nouveau : la grille types × outils |
| `features/projets/OutilsProjet.jsx` | nouveau : le panneau de cases du projet |
| `lib/outils.js` | nouveau : socle, union des préréglages, fonctions pures |
| une migration | `projects.outils_actifs`, `org_outils_prereglages`, RLS |

---

## 7. Les pièges, pour qui construit

**La clé d'onglet n'est pas la clé d'outil.** `ALL_TABS` compte 18 entrées
mais seulement 15 valeurs d'`outil` distinctes : **`budget`, `factures` et
`dashboard` portent tous les trois `outil: 'budget'`**, et `access` n'a pas
d'`outil` du tout. Si `outils_actifs` se calait sur `outil`, masquer le
budget masquerait les trois onglets d'un coup, sans que personne l'ait
demandé, et `access` serait immasquable par accident plutôt que par décision.
**La clé d'affichage est `tab.key`.**

**Un onglet a trois branchements, et le quatrième arrive.** Route dans
`App.jsx`, entrée dans `ALL_TABS`, clé dans `GROUPS`. Ce chantier en ajoute
un : la clé doit exister dans la liste du socle ou être masquable. Un onglet
neuf qu'on oublie d'y déclarer se comportera correctement par défaut (affiché
tant que `outils_actifs` est `null`), mais deviendra invisible sur tout projet
ayant une liste. À vérifier en ajoutant le prochain onglet.

**Le filtre va dans `TABS`, pas dans les routes.** `ProjetLayout.jsx:259`
construit `TABS` ; c'est là que le masquage s'applique, à côté des filtres
`admin`, `finance` et `isPrestataire`. **Les routes de `App.jsx` ne changent
pas.** Toucher aux routes transformerait un réglage d'affichage en contrôle
d'accès, ce que § 4 interdit.

**`isPrestataire` ne filtre que les prestataires.** Le filtre d'outil existant
ne s'applique qu'à eux (`isPrestataire && t.outil && !canSeeOutil(t.outil)`).
Le nouveau filtre d'affichage, lui, s'applique **à tout le monde**. Les deux
conditions se cumulent et ne se remplacent pas.

**Le `null` est signifiant.** `outils_actifs IS NULL` veut dire « tout », pas
« rien ». Un `coalesce(outils_actifs, '{}')` malheureux viderait le menu de
tous les projets existants. À tester explicitement.

**La RLS.** `projects` a déjà ses policies ; ajouter une colonne ne les change
pas. `org_outils_prereglages` est une table neuve et en a besoin : lecture par
les membres de l'organisation, écriture par les admins. Si une fonction
`SECURITY DEFINER` est écrite au passage, lui retirer `PUBLIC` explicitement
et mettre à jour le compte dans `supabase/tests/securite.sql`.

**PostgREST tronque à 1 000 lignes** sans le dire. Sans objet ici vu les
volumes, mais la grille des préréglages se lit d'un coup : garder un `count`
exact si elle devait grandir.

---

## 8. Ce qui est laissé au constructeur

- Le détail du rendu du rail ouvert : largeur exacte du recouvrement, courbe
  et durée de la transition, comportement sur écran étroit où le rail est déjà
  un drawer (`GlobalNavDrawer.jsx`).
- La forme exacte du panneau « Outils » du projet : popover ancré au bouton ou
  modale. Le critère de CLAUDE.md tranche : le moins de clics et de mouvements.
- L'ordre des 18 outils dans la grille de Paramètres : reprendre celui de
  `GROUPS` plutôt qu'inventer.
- Le libellé exact des confirmations, dans la limite de la copie sobre.
- Le découpage en commits.
- Si les tests de `lib/outils.js` couvrent aussi les combinaisons de types,
  ce qui serait souhaitable : union, type inconnu, aucun type, socle.
