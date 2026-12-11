# Analyse du Desk

Décembre 2026. Analyse demandée par Hugo : forces, faiblesses, failles et
pistes, dans le contexte de l'audiovisuel, avec en ligne de mire un agent IA
et des interconnexions.

---

## 0. L'état de ce document

**Ce qu'il est.** Une lecture du Desk à un instant donné, menée en traversant
l'application sur une base locale garnie, en lisant le modèle de données, en
testant l'étanchéité entre deux organisations, et en comparant à ce qui existe
sur le marché.

**Ce qui relève du constat.** Tout ce qui est chiffré a été mesuré : comptages
de lignes, requêtes SQL sur le schéma, appels HTTP réels. Les chiffres sont
datés de décembre 2026 et bougeront.

**Ce qui relève du raisonnement.** Les priorités, le positionnement, l'ordre
des chantiers. C'est une opinion argumentée, pas un résultat.

**Ce que je n'ai pas.** Aucune donnée d'usage réel : je ne sais pas quels
écrans servent tous les jours et lesquels n'ont jamais servi. Je n'ai pas
d'entretien avec un utilisateur autre que Hugo. Les prix et les positions des
concurrents viennent de pages commerciales et d'agrégateurs, pas de tests.

**Trouvé en chemin, déjà corrigé.** Une faille ouvrait tous les devis de
toutes les organisations à Internet. Elle est fermée en production depuis le
11/12/2026, migration `20261211170000_devis_public_token_fuite.sql`. Le détail
est en partie 2.

**Ce qui reste à faire après ce document.** Trois correctifs courts sont
identifiés et chiffrés en partie 5. Aucun n'est engagé.

---

## 1. Métier et produit

### 1.1 Ce que le Desk fait, et que presque personne ne fait

**La chaîne est continue.** Du devis au budget réel, sans rupture de saisie :
un poste chiffré dans le devis devient une ligne d'équipe, qui devient une
embauche, qui alimente le budget réel. Les concurrents que j'ai regardés
coupent cette chaîne en deux : les uns font le budget (Movie Magic, Peplum),
les autres font la production (StudioBinder, Yamdu). Les ponts se font à la
main ou pas du tout.

**Le partage par lien est la vraie signature.** Treize systèmes de jetons
coexistent : devis, lot de devis, déroulé, équipe, logistique, matériel,
check matériel, plans, canvas de plans, livrables, contenus, autorisations
musique, flux iCal. Un prestataire, un client, un loueur ou un cadreur reçoit
une URL et travaille. Pas de compte, pas d'invitation, pas d'installation.

C'est un choix de produit fort et il est cohérent avec la règle du moins de
clics possible. C'est aussi, je crois, ce qui rend le Desk utilisable dans un
métier où l'équipe change à chaque projet et où personne ne va créer un compte
pour trois jours de tournage.

**La densité est assumée.** L'écran de devis affiche vingt-six lignes avec la
marge recalculée en direct, le coût réel et le total, sans quitter la page. La
plupart des outils concurrents présentent un formulaire par ligne. Pour
quelqu'un qui chiffre, la différence est considérable.

**Le paramétrage par organisation existe là où il compte.** Les taux de
cotisations sont chargés par organisation depuis `cotisation_config` et passés
au moteur de calcul, qui les accepte en argument. La personnalisation des PDF
est réelle : logo clair, logo sombre, logo bandeau, signature, couleur de
marque, textes d'annulation, de règlement et de CGV, et un contrôle de
visibilité des champs. C'est ce qui rend le prêt de l'outil envisageable.

**Le mobile existe et il est à jour.** Environ 11 000 lignes, douze des
dix-sept onglets couverts, avec une expérience distincte selon le rôle.

### 1.2 Là où la chaîne s'arrête

C'est le constat le plus net de cette analyse, et il se lit dans le modèle de
données avant même d'ouvrir un écran.

| Domaine | Tables dédiées |
|---|---|
| Projet et ses outils | 40 |
| Matériel | 12 |
| Devis | 9 |
| Embauches | 8 |
| **Facturation** | **1** |
| **Budget réel** | **1** |

Quarante tables pour organiser le tournage, une seule pour facturer.

**La facturation est un suivi, pas une facturation.** `factures.statut` vaut
planifiee, emise, reglee ou annulee. `factures.type` vaut acompte, acompte
intermédiaire, solde ou globale. Il n'y a **pas d'avoir**. Pas de relance. Pas
de numérotation garantie continue. Pas de ventilation de TVA exportable.
Autrement dit, le Desk sait que tu dois facturer, et il ne facture pas.

**Les déclarations sociales sont absentes du schéma.** J'y ai cherché dpae,
urssaf, guso, audiens, sacem, declaration, timesheet : aucune occurrence. Ce
qui existe, ce sont des cases à cocher qui constatent un travail fait ailleurs :
`embauches.contrat_fait`, `embauches.contrat_signe`, et surtout
`projet_membres.movinmotion_contrat_ok`.

Ce dernier champ dit tout. Movinmotion fait la paie, le Desk coche une case.

Ce n'est pas un défaut en soi, c'est un choix défendable : la paie des
intermittents est un métier réglementé, lourd, et Movinmotion le fait avec
Audiens. Mais il faut le nommer, parce qu'il détermine où le Desk s'arrête et
où il devra un jour parler à d'autres.

**Il n'y a pas de notion de temps passé.** Donc pas de rentabilité par
personne, ni d'écart entre le temps vendu et le temps consommé. Pour une
société de prestation, c'est une donnée centrale qui manque.

**Il n'y a pas de pipeline commercial.** Ni prospect, ni opportunité. Le Desk
commence au devis, c'est-à-dire après la vente.

### 1.3 Les promesses affichées mais pas tenues

Trente-six marqueurs « bientôt », « en développement » ou « à venir » sont
présents dans l'interface, répartis sur quatorze fichiers. L'onglet Production
est entièrement une page d'intention : il annonce un brief, un lien Google
Drive avec les derniers fichiers modifiés, et une clôture de projet dont le
bilan alimenterait les futurs devis.

C'est tolérable pour un outil interne. Ça ne l'est plus le jour où on le
prête : un utilisateur qui clique sur Production et trouve une liste de
fonctions à venir en déduit que le reste est au même stade, ce qui est faux.

**Recommandation.** Soit les construire, soit retirer l'onglet du groupe
`ProjectSideNav.GROUPS`. Un onglet absent ne promet rien.

---

## 2. Technique et dette

### 2.1 Les ordres de grandeur

226 266 lignes dans `packages/web`, 10 863 dans `packages/mobile`. 130 tables,
141 fonctions, 336 policies. 1 174 tests. CI verte.

Les modules les plus lourds : matériel 20 699 lignes, livrables 15 596,
déroulé 15 315, musiques 13 274, plans 12 764, équipe 10 463. Les plus légers,
et ce n'est pas un hasard : devis 4 031, budget réel 2 254.

Quatre fichiers dépassent 1 800 lignes, dont `DerouleShareSession.jsx` à
2 546 et `EquipeTab.jsx` à 2 469.

### 2.2 La faille trouvée, et ce qu'elle dit

La policy `devis_public_token` autorisait la lecture de tout devis dont
`public_token` n'est pas nul. Or la colonne a pour valeur par défaut
`uuid_generate_v4()` : tout devis en possède un dès sa création. La policy
visait le rôle `public`, qui inclut `anon`, et la clé anon est livrée dans le
bundle.

Résultat, démontré par un appel HTTP sans authentification : le titre, la
marge, l'acompte, les remises et le message client de tous les devis de toutes
les organisations étaient lisibles depuis Internet.

Corrigé le 11/12/2026. La policy ne servait à rien : la page publique passe
par la fonction Edge `devis-public`, qui compare réellement le jeton avec la
clé de service.

**Ce que ça dit, au-delà du cas.** Une policy ne peut pas comparer un secret
que le client détient. Toute tentative de contrôler un partage depuis une
policy aboutit à constater l'existence du jeton, ce qui ne contrôle rien. Le
bon patron existe déjà dans le Desk et il est utilisé partout ailleurs :
fonction Edge avec clé de service, ou fonction `SECURITY DEFINER` qui prend le
jeton en argument.

Un garde-fou est désormais dans `npm run test:db`.

### 2.3 Treize fois le même partage

Les treize tables de jetons partagent presque toutes les mêmes colonnes : id,
project_id, token, label, created_by, created_at, revoked_at, expires_at,
last_accessed_at, plus une configuration propre au module.

Treize tables, donc treize jeux de policies, treize fenêtres de partage,
treize pages publiques, treize surfaces à auditer. La faille ci-dessus est
apparue sur la quatorzième porte, celle du devis, qui n'était même pas un
système de jetons mais une policy isolée.

**Il existe déjà une tentative de convergence** : `project_share_tokens`, avec
`enabled_pages` et `page_configs`, est la version généralisée, visiblement
écrite plus tard. Elle n'a pas remplacé les autres.

**Recommandation.** Ne pas tout refondre, ce serait un chantier énorme pour un
gain invisible. Mais écrire une fois la vérification d'un jeton, dans une
fonction partagée, et faire passer les treize chemins par elle. L'audit
redevient faisable.

### 2.4 Le plafond à mille lignes

939 appels à `.from()` dans `packages/web`, dont 34 seulement avec `.range()`
ou `.limit()`.

PostgREST tronque à mille lignes sans rien dire. Sur les volumes de test, rien
ne se voit. Sur un gros festival, avec des milliers de lignes de matériel ou
de créneaux, des données disparaîtront silencieusement d'un écran ou d'un PDF,
sans erreur.

C'est le risque de montée en charge le plus concret du Desk, et c'est aussi le
plus sournois, parce qu'il ne produit jamais de message.

**Recommandation.** Identifier les dix écrans qui peuvent dépasser mille
lignes (matériel, déroulé, planning global, contacts, créneaux) et les
paginer. Pas les 939.

### 2.5 Ce qui est figé à la façon de travailler de Captiv

C'est l'axe que tu as ajouté, et il est moins grave que je ne le craignais.

**Les taux de cotisations sont bien paramétrables** par organisation. Le
moteur accepte `taux` en argument. C'était le risque principal, il n'existe
pas.

Mais quatre choses restent figées :

1. **`TAUX_INTERM = 0.67`** dans `features/budget-reel/utils.js`. Le budget
   réel applique un taux fixe là où le devis charge le taux de l'organisation.
   Deux vérités pour la même notion, dans le même outil.

2. **`coef_vente_defaut: 0.8`** dans `lib/embauches.js`. Les 80 % sont le
   tarif de vente de Captiv. C'est un défaut, pas un verrou, mais il n'est
   pas exposé dans les réglages.

3. **`default_tva: 20`** dans `pages/BDD.jsx`.

4. **Le nom « Captiv » fuit dans des documents vus par les clients.** Quatre
   emplacements : la vue client des plans (deux fois), le PDF de partage des
   livrables, et le pied de page du PDF de tech list.

Le quatrième cas est un vrai bug, pas seulement un défaut. Dans
`equipeTechlistPdfExport.js`, le pied de page lit `org?.name || 'Captiv'`. Or
la table `organisations` n'a pas de colonne `name`, elle a `legal_name` et
`display_name`. La condition est donc **toujours fausse** : le pied de page de
chaque page de chaque tech list affiche « Captiv », quelle que soit
l'organisation. Vérifié sur le schéma.

Correction : une ligne.

### 2.6 Le reste de la dette

**Trente-quatre fichiers `.sql`** traînent à la racine de `supabase/`, hors du
dossier `migrations/`, dont on ne sait pas s'ils sont passés. L'historique est
réparé depuis le 11/12/2026, mais ces fichiers restent une zone d'ombre.

**`contacts` est lisible par tous les utilisateurs de l'organisation**,
prestataires compris. C'est documenté dans `CLAUDE.md`, c'est assumé, mais
c'est à revoir si la base contient des données sensibles d'intermittents.

**Aucun test ne couvre l'étanchéité entre organisations.** Les cinq contrôles
de `npm run test:db` portent sur anon et sur les fonctions. C'est en écrivant
ce test à la main que j'ai trouvé la faille. Il devrait être permanent.

---

## 3. Marché et positionnement

### 3.1 Qui occupe le terrain

**Xotis**, éditeur français, est l'acteur installé : Peplum pour le budget
audiovisuel avec les budgets types CNC, Studio pour la paie des intermittents,
permanents, auteurs et pigistes. C'est le couple de référence des sociétés de
production françaises.

**Movie Magic Budgeting** est le standard international du budget, souvent
complété par Excel pour le suivi et par Sage ou Ciel pour la comptabilité.
**Showbiz Budgeting** en est l'alternative.

**StudioBinder** et **Yamdu** sont les SaaS modernes anglo-saxons. Yamdu
couvre davantage la production et inclut du budget ; StudioBinder est plus
orienté préproduction et n'a pas de module de budget. Aucun des deux ne traite
l'intermittence française.

**Bijout'N'Go** est le plus proche du Desk dans l'esprit : français, tout en
un, devis, financements, équipe, décors, plan de travail, convocations.

**Movinmotion**, avec Audiens, occupe la gestion sociale et la paie. Un
agrégateur mentionne une API ouverte, information non vérifiée auprès de
l'éditeur. **Spaiectacle** est cité comme référence sur la paie du spectacle.

### 3.2 Où le Desk se situe réellement

Le Desk n'est pas un logiciel de production audiovisuelle au sens de Peplum ou
de Movie Magic. Ceux-là servent le long métrage, la fiction, le documentaire,
avec les grilles CNC et les crédits d'impôt. Le Desk n'a ni l'un ni l'autre et
ne les aura pas.

Le Desk est **le dos de la production événementielle filmée** : festivals,
captations, prestations. C'est ce que disent ses modules les plus lourds, et
ce sont précisément ceux qui n'ont pas d'équivalent ailleurs.

- Un **déroulé multi-colonnes** avec des lanes par cadreur, partageable en
  lecture au régisseur et en écriture au chef op.
- Une **logistique** avec rooming dérivé des nuits et trajets.
- Un **matériel** en N listes par projet avec versions, check de départ et de
  retour, et documents loueur.
- Une **carte** avec plan géoréférencé sur satellite et POIs liés au déroulé.
- Des **autorisations musique** par média et par statut.
- Un **canvas de plans** collaboratif.

Aucun des concurrents cités ne fait ça. Ils font de la préproduction de
fiction. Le Desk fait du terrain multi-caméras.

**Conséquence sur le positionnement.** Si le Desk se présente comme un
logiciel de production audiovisuelle, il se compare à Peplum et perd sur le
CNC et la paie. S'il se présente comme l'outil des captations et des
festivals, il n'a pas de concurrent direct et ses manques, la paie et la
comptabilité, deviennent des choix assumés plutôt que des trous.

### 3.3 Ce qu'il faut avant de prêter l'outil

Dans l'hypothèse « Captiv plus quelques sociétés proches », par ordre de
blocage :

1. **Le nom « Captiv » dans les documents clients.** Rédhibitoire et trivial à
   corriger.
2. **Un test permanent d'étanchéité multi-organisation.** Sans lui, chaque
   nouvelle policy est un pari.
3. **Les trente-six « bientôt ».** Ils décrédibilisent le reste.
4. **`TAUX_INTERM` et `coef_vente_defaut`**, à sortir dans les réglages.
5. **La pagination des dix écrans denses.**

Rien dans cette liste n'est un chantier lourd. C'est ce qui rend l'hypothèse
crédible.

---

## 4. Horizon : agent IA et interconnexions

### 4.1 Le point de départ est meilleur que prévu

**Claude est déjà dans le Desk.** Deux fonctions Edge appellent
`api.anthropic.com` : `import-programmation` et `import-deroule`. Elles lisent
une image ou un PDF de programmation de festival et en extraient les shows en
JSON structuré, via un outil, avec un prompt strict qui gère le passage de
minuit, l'ordre visuel des scènes, et qui interdit explicitement d'inventer un
show.

C'est du bon travail, et c'est surtout **le bon patron** : fonction Edge, clé
de service côté serveur, sortie structurée par tool use, consigne de refus
plutôt que de devinette.

Deux réserves. Le modèle est `claude-sonnet-4-6`, dépassé : la génération
actuelle est Claude 5. Et `max_tokens` est à 4 096, ce qui plafonne une grosse
timetable.

**Les crochets d'interconnexion existent aussi déjà** : `factures.qonto_url`,
`budget_reel.qonto_ok`, `projet_membres.movinmotion_contrat_ok`. Tous
alimentés à la main aujourd'hui. Quelqu'un a déjà pensé le chemin.

### 4.2 Trois choses différentes qu'on appelle « intégrer l'IA »

Il faut les séparer, parce qu'elles n'ont ni le même coût ni le même risque.

**Niveau 1, l'IA dans le Desk.** Une fonction lit un document et remplit un
écran. C'est ce qui existe. C'est extensible tout de suite, sans rien changer
à l'architecture :

- lire une facture fournisseur PDF et proposer des lignes de budget réel ;
- lire un devis de loueur et le confronter à la liste de matériel ;
- lire une feuille de service reçue par mail et en faire des créneaux ;
- rédiger le bilan de clôture annoncé dans l'onglet Production, à partir de
  l'écart entre le devis et le budget réel.

Coût faible, risque faible, bénéfice immédiat. Chaque cas est une fonction
Edge sur le modèle des deux qui existent.

**Niveau 2, le Desk comme serveur MCP.** C'est l'inverse : au lieu que le Desk
appelle Claude, Claude appelle le Desk. Tu demandes « où en est la marge du
festival ? », « quels intermittents n'ont pas leur contrat signé ? », « fais
le point sur les factures en retard », et Claude lit, croise et répond. Puis,
avec ton accord, écrit.

**C'est le pas que je recommande en premier**, avant toute interconnexion
externe, pour trois raisons :

- Il n'exige aucune donnée nouvelle. Le Desk a déjà tout.
- Il est utile dès le premier outil exposé, et il se teste seul.
- Il n'engage aucun tiers, donc aucun OAuth, aucun stockage de jeton, aucun
  consentement à gérer.

**Niveau 3, le Desk comme client d'outils externes.** Le Desk va chercher chez
Qonto, Gmail, Drive. C'est le plus visible et le plus coûteux : il faut de
l'OAuth par organisation, du stockage de jetons chiffrés, de la révocation, et
du traitement d'erreur sur des services qu'on ne maîtrise pas.

### 4.3 Le piège central, et il est sérieux

**Un agent qui agit pour toi doit agir avec tes droits, pas avec la clé de
service.**

Tout le modèle de sécurité du Desk repose sur les RLS. Un serveur MCP qui se
connecterait avec `SUPABASE_SERVICE_ROLE_KEY` pour « simplifier » contournerait
336 policies d'un coup. On recréerait exactement la faille qu'on vient de
fermer, en plus large et en permanent.

Donc : un serveur MCP du Desk s'authentifie comme un utilisateur, avec un JWT,
et laisse les RLS faire leur travail. C'est plus lent à écrire et c'est la
seule version défendable.

**Second piège, lié.** La base contient des numéros de sécurité sociale et des
coordonnées bancaires d'intermittents. Or `contacts` est lisible par tous les
membres de l'organisation. Un serveur MCP qui exposerait `contacts` exposerait
ça à l'agent, donc potentiellement à un modèle, donc potentiellement dans un
journal. Avant tout MCP, ces colonnes doivent être soit sorties de `contacts`,
soit explicitement exclues des outils exposés.

**Troisième piège.** Un agent qui lit des documents reçus de l'extérieur, une
facture fournisseur, un mail, un PDF de loueur, lit du texte que quelqu'un
d'autre a écrit. Ce texte peut contenir des instructions. La règle est simple
et elle doit être écrite dans chaque prompt : ce qui vient d'un document est
une donnée, jamais une consigne.

### 4.4 Les interconnexions, dans l'ordre où je les ferais

**Qonto, en premier.** C'est le plus mûr et le plus rentable.

L'API Business est documentée, en OAuth 2.0 avec des portées explicites, et
Qonto publie son propre serveur MCP avec des outils pour les transactions et
les pièces jointes. Les crochets existent déjà dans le schéma.

Le cas d'usage évident est le **rapprochement** : lister les transactions,
les apparier aux factures émises, basculer `factures.statut` de `emise` à
`reglee`, et renseigner `qonto_url`. Aujourd'hui c'est manuel. C'est
exactement le travail qu'un agent fait bien : fastidieux, mécanique,
vérifiable.

Deux précautions issues de la documentation : les URL de pièces jointes sont
des accès signés de courte durée, à ne pas stocker, et seules les transactions
abouties, refusées ou annulées sont renvoyées.

Et une règle que je me fixe : **un agent ne déclenche pas de paiement.** Il
lit, il rapproche, il propose. Le virement reste à toi.

**Drive, en deuxième.** Google publie ses propres serveurs MCP Workspace pour
Drive, Gmail, Agenda et Chat. L'onglet Production l'annonce déjà : lien vers
le dossier du projet, derniers fichiers modifiés, accès rapide aux rushs et
aux exports. C'est une intégration de confort, peu risquée, et elle tient une
promesse déjà affichée.

**Gmail, en troisième.** Le connecteur Claude existe. Pour le Desk lui-même,
il faudrait l'API Gmail directe. L'usage juste est étroit : retrouver le fil
de discussion d'un devis, classer une facture fournisseur reçue. Pas d'envoi
automatique.

**WhatsApp, je ne le ferais pas.** Il n'existe pas de serveur MCP officiel ;
les implémentations communautaires passent par des voies non supportées, avec
un risque de blocage de compte. Et surtout, le Desk a déjà sa réponse au
besoin : les pages de partage par lien. Un cadreur reçoit une URL, pas un bot.

### 4.5 Ce que ça donnerait, concrètement

Le jour où les niveaux 1 et 2 existent, et Qonto avec :

> « Le festival est terminé. Fais le point. »

Claude lit le devis et le budget réel, calcule l'écart par poste, va chercher
chez Qonto les factures réglées et celles qui ne le sont pas, liste les
intermittents dont le contrat n'est pas signé, et rédige le bilan de clôture
que l'onglet Production annonce depuis des mois. Tu relis, tu corriges, tu
valides.

Rien là-dedans n'est spéculatif : chaque brique est soit déjà dans le Desk,
soit documentée par son éditeur.

---

## 5. Ce que je ferais, dans l'ordre

**Court, et ça débloque le prêt de l'outil.**

1. Corriger `org?.name` dans le PDF de tech list, et les trois autres replis
   « Captiv ». Une heure.
2. Ajouter un test permanent d'étanchéité multi-organisation à
   `npm run test:db`. Une demi-journée.
3. Sortir `TAUX_INTERM` et `coef_vente_defaut` dans les réglages
   d'organisation. Une journée. C'est aussi la phase 4 du chantier Embauches.

**Moyen, et ça consolide.**

4. Paginer les dix écrans qui peuvent dépasser mille lignes.
5. Trancher les trente-six « bientôt » : construire ou retirer.
6. Unifier la vérification des jetons de partage en une fonction, sans
   refondre les treize tables.

**Le pas suivant, et c'est le plus intéressant.**

7. Moderniser les deux fonctions Claude existantes : modèle courant, budget de
   jetons relevé.
8. Écrire un serveur MCP du Desk, authentifié comme un utilisateur, en lecture
   seule d'abord, sur un périmètre étroit : projets, devis, budget réel,
   factures. Sans `contacts` tant que les données sensibles y sont.
9. Qonto en lecture : rapprochement proposé, jamais appliqué sans accord.

**Ce que je ne ferais pas.** Concurrencer Peplum sur le CNC, concurrencer
Movinmotion sur la paie, brancher WhatsApp, et donner à un agent le droit de
déclencher un paiement.
