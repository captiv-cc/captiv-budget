# CHANTIER EMBAUCHES — Suivi des contrats d'intermittence

> Cadrage du 2026-11-23, arbitrages Hugo intégrés. Module de suivi des
> contrats d'intermittence, en portage auprès d'autres sociétés de
> production comme sur les projets Captiv.
>
> **Ce document mélange deux choses** : le cadrage d'origine (sections 1 à
> 10), qui dit le pourquoi et reste valable, et les arbitrages (section 11),
> qui disent ce qui a été décidé en route et priment sur le cadrage quand
> les deux divergent. Avant de coder quoi que ce soit ici, lire la section
> 0 puis la fin de la section 11.

---

## 0. Où on en est — chantier mis de côté le 2026-12-10

Les phases 1, 2 et 3 sont **livrées et en production**. Le module est
utilisé. Le chantier est en pause, pas abandonné : la phase 4 n'est pas
commencée.

### Ce qui tourne

| Bout | Où |
|---|---|
| Calculs purs (brut, majorations, assiette, facturé, marge) | `lib/embauches.js` + `embauches.test.js` |
| Accès données dossiers / embauches / jours | `lib/embauchesData.js` |
| Tableur, dossiers, configurateur d'heures, vue argent | `features/embauches/` |
| Vue d'ensemble admin | `pages/Embauches.jsx`, route `/embauches` (admin seul) |
| Onglet projet | `pages/tabs/EmbauchesTab.jsx`, route `projets/:id/embauches` |
| Récap client PDF (paysage A4) | `features/embauches/embauchesPdfExport.js` |
| Fiche intermittent, formulaire public | `pages/FicheIntermittent.jsx`, route `/fiche/:token` |
| Liens, relecture, application des fiches | `features/embauches/FichesRecues.jsx`, `lib/embauchesFiches.js` |

Migrations appliquées, dans l'ordre : `20261123a` à `20261123e`,
`20261203a`, `20261204a`, `20261209a`, `20261210a`. Toutes passées en
production au 2026-12-10.

### Ce qui reste à faire

**Phase 4 — bouclage**, par ordre de valeur telle qu'estimée le 10/12 :

1. **Remontée vers le budget réel.** Le Budget Réel estime aujourd'hui un
   intermittent à `budget_convenu × 1,67` (`TAUX_INTERM` dans
   `features/budget-reel/utils.js`), un forfait. Le dossier d'embauches
   connaît le montant réellement facturé, à l'euro. Brancher l'un sur
   l'autre remplace une estimation par un fait, sur le chiffre qui dit si
   un projet tient. Le plus gros des trois, et la raison d'être du module.
2. **Les alertes** : sous-minimum conventionnel (la grille est en base),
   contrat non signé, infos manquantes. À la ligne et en tête de dossier.
   Presque tout est de l'affichage sur des données déjà présentes. Se
   glisse naturellement dans le chantier 1, mêmes écrans.
3. **Cohérence avec le devis** : comparer ce qui a été vendu en
   `Ext. Intermittent` avec ce qui est réellement embauché.

**Reliquat de phase 3** : le **lien client en lecture filtrée**. Déclassé
une fois le récap PDF livré, qui couvre le besoin. À ne reprendre que si
un client demande à consulter en ligne.

**Côté Hugo, pas côté code** : les **taux de majoration de la 3252** dans
« Règles de calcul » sont toujours vides. Il les a mis de côté
volontairement le 04/12. Ne pas les réclamer à chaque fois.

### Ce qu'Hugo a explicitement écarté — ne pas reproposer

- Retirer les postes à pourvoir du PDF client (04/12).
- Un champ « Facture n° » (04/12).
- Nom de naissance, prénoms d'état civil, pays de naissance, nationalité
  dans la fiche intermittent (09/12) : sa liste de champs fait foi.

### Les pièges, pour ne pas les repayer

- **Un onglet projet a trois branchements**, pas deux : route dans
  `App.jsx`, entrée dans `ProjetLayout.ALL_TABS`, **et** une clé dans
  `ProjectSideNav.GROUPS`. Sans la troisième, l'onglet est invisible, sans
  erreur. Coûté deux fois.
- **Une policy RLS ouverte à `anon` ne doit jamais interroger une table
  dont la RLS exclut `anon`** : la sous-requête renvoie zéro ligne et la
  condition est toujours fausse. Passer par une fonction `SECURITY
  DEFINER`. Coûté un dépôt de pièces muet (cf. arbitrage 47).
- **PostgREST tronque à 1000 lignes sans le dire.** Paginer, et trier sur
  une clé unique.
- **`contacts` est lisible par tout user de l'organisation**, prestataires
  compris. Le numéro de sécu et l'IBAN y sont, choix assumé (arbitrage
  35). Si ça doit changer, c'est la policy `contacts_scoped_read` qu'on
  reprend, pour toutes les colonnes sensibles d'un coup.
- **autoTable répète la ligne `foot` sur chaque page** par défaut :
  `showFoot: 'lastPage'`.

---

## 1. Objectif

Remplacer l'Excel « SUIVI INTERMITTENCE » par un module du Desk qui :

1. prépare la saisie Movinmotion (mêmes notions, mêmes unités, même
   configurateur d'heures) ;
2. produit le récap à envoyer au client (jours, montants, coût global
   détaillé) ;
3. révèle la marge réelle de chaque contrat, aujourd'hui invisible ;
4. collecte les infos légales manquantes des intermittents via un lien.

**Ce que le module n'est pas** : un logiciel de paie. Le chiffre qui fait
foi reste celui de Movinmotion. L'outil estime, prépare et compare.

**Hors périmètre (décidé)** : aucune génération de facture. Le module
s'arrête au récap chiffré ; la facturation reste dans l'onglet Factures.

**Nom retenu** : « Embauches ». Il couvre le portage comme les embauches
Captiv, ce que « Portage » aurait exclu.

---

## 2. Le modèle de calcul

### 2.1 Formule actuelle de l'Excel (reconstituée et vérifiée)

```
Facturé client = (brut + heures majorées) × (1 + coef_vente)
                 + défraiements + frais de dossier
```

Avec `coef_vente = 80 %`. Vérifications :

| Personne | Brut | Maj. | Défr. | Frais | Calcul | Excel |
|---|---|---|---|---|---|---|
| Amaya (Check In) | 1 080 | 25,35 | 54 | 25 | 2 068,63 | 2 068,63 ✓ |
| Benoit (Check In) | 500 | 23,44 | 18 | 25 | 985,19 | 985,19 ✓ |
| Amaya (Leroy M.) | 1 350 | 67,50 | 90 | — | 2 641,50 | 2 641,50 ✓ |

Les défraiements et frais de dossier ne sont **pas** chargés : ils
s'ajoutent après application du coefficient.

### 2.2 Le coefficient de 80 % est un tarif, pas un taux de charges

C'est le point structurant. En rapprochant les captures Movinmotion du
projet Leroy Merlin :

| Poste | Brut | Facturé ×1,8 | Coût réel MM | Taux réel | Marge |
|---|---|---|---|---|---|
| Décorateur (tech. cadre) | 1 417,50 | 2 641,50 | 2 425,85 | ~65 % | 215,65 € · 8,2 % |
| Ass. rippeur (non cadre) | 637,50 | 1 219,50 | 1 039,24 | ~52 % | 180,26 € · 14,8 % |

> Chiffres reconstitués depuis les captures, à confirmer sur les données
> réelles. L'écart de taux s'explique (statut catégoriel, abattement pour
> frais professionnels, plafonds), mais sa conséquence est nette : la
> marge varie du simple au double sans que rien ne l'affiche.

### 2.3 Deux modes de facturation par dossier

**Décision Hugo** : le coefficient ne doit pas s'appliquer partout. Les
projets internes Captiv se suivent aux frais réels.

Le mode est donc une propriété du dossier, **choisie à la création, sans
valeur implicite** :

| Mode | Facturé | Marge |
|---|---|---|
| **Portage (coefficient)** | `(brut + maj) × (1 + coef_vente) + défraiements + frais de dossier facturés` | calculée |
| **Frais réels** | `coût réel + défraiements + frais de dossier au coût` | nulle par construction |

En mode frais réels, le montant « facturé » suit le coût réel : tant que
Movinmotion n'a pas rendu son chiffre, il reste une estimation.
**L'interface doit le dire explicitement**, sinon on facture une
estimation en croyant facturer le réel.

Un dossier **sans client** est un suivi interne : pas de récap client,
pas de lien de partage.

### 2.4 Les trois montants

| Montant | Calcul | Visibilité |
|---|---|---|
| **Facturé** | selon le mode (§ 2.3) | interne + client |
| **Coût réel** | relevé Movinmotion, sinon estimé `brut × (1 + taux_charges)` + frais de dossier dus | **admin** en mode portage |
| **Marge** | `facturé − coût réel` | **admin uniquement** |

Le coût réel affiche sa provenance (`estimé` ou `relevé Movinmotion`) et,
quand les deux existent, l'écart. Le `taux_charges` d'estimation est
paramétrable par organisation, surchargeable par statut catégoriel.

Les défraiements s'annulent entre facturé et coût réel : **pas de marge
sur les défraiements** (décision Hugo, conforme à la formule actuelle).

### 2.5 Frais de dossier Movinmotion

Deux montants distincts, tous deux paramétrables et surchargeables par
embauche, avec un interrupteur d'activation par ligne :

- `frais_dossier_facture` : 25 € par défaut, refacturé au client ;
- `frais_dossier_cout` : 20 € par défaut, dû à Movinmotion.

L'écart entre les deux fait partie de la marge.

### 2.6 Coefficient de vente

Unique par dossier, **surchargeable ligne par ligne** quand un contrat
sort de la règle.

---

## 3. Permissions

**Pas de nouveau rôle.** Le système existant couvre déjà le besoin :
`metier_template_permissions` + overrides par projet, avec un CRUD admin
complet dans `TemplatesMetiersTab`. Un gestionnaire social externe est
un `prestataire` porteur d'un template métier « Gestion sociale » qui
n'ouvre que la clé `embauches`.

| Surface | Accès |
|---|---|
| Onglet global « Embauches » (accueil Desk) | `admin` uniquement, garde de route |
| Onglet « Embauches » du projet | clé outil `embauches` (read / edit), attribuable à un externe via template métier ou override projet |
| Coût réel et marge | `admin` uniquement, **check explicite** |

⚠️ **Piège** : `can()` accorde un bypass total aux rôles internes
(`admin`, `charge_prod`, `coordinateur`). Un `coordinateur` verrait donc
la marge si on se contentait d'une clé outil. Le gating des colonnes
confidentielles doit donc passer par un contrôle de rôle explicite, et
être appliqué **côté serveur** (RLS ou colonnes filtrées dans le RPC),
jamais seulement masqué en front.

En mode frais réels, le coût réel **est** le montant facturé : il n'y a
rien à cacher et la colonne marge disparaît.

Nouveau template métier livré avec le chantier : **« Gestion sociale »**
(`embauches` en edit, rien d'autre).

---

## 4. Ce qui existe déjà et qu'on réutilise

| Existant | Usage dans le module |
|---|---|
| `minimas_convention` | Grille CCNTA par poste × type d'œuvre (Fiction / Flux / Hors fiction & flux) × unité (jour 7h, jour 8h, sem. 35h, sem. 39h). Alimente le sélecteur de poste et l'alerte sous-minimum, comme les 3 radios de Movinmotion. |
| `contacts` | Nom, prénom, date de naissance, adresse, CP, ville, pays, email, téléphone, IBAN, SIRET, régime, tarif jour. |
| `projet_membres.movinmotion_statut` | Déjà en base (`non_applicable` → `paie_terminee`), jamais branché. Devient le statut contrat. |
| `cotisations.js` | Régime `Ext. Intermittent` (« vendu en Externe, recruté en intermittent ») = le portage côté devis. Les deux mondes doivent afficher le même chiffre. |
| `metier_template_permissions` | Template « Gestion sociale » (§ 3). |
| Pattern de partage | Token par module + RPC `SECURITY DEFINER` + filtrage serveur. Rien de neuf à inventer pour les vues client et intermittent. |
| `outils_catalogue` | Nouvelle clé `embauches`. |

### Ce qui manque dans `contacts` pour un contrat

Numéro de sécurité sociale, lieu de naissance, nationalité, numéro
Congés Spectacles. C'est précisément l'objet du formulaire de collecte.
Ces colonnes s'ajoutent sur `contacts` (données de la personne, pas du
contrat), avec accès restreint.

---

## 5. Modèle de données

```
embauche_dossiers
  org_id, nom, client_id?, project_id?            ← lien Desk optionnel
  mode (portage | frais_reels), coef_vente
  convention (IDCC : 2642 | 3252), type_projet, resume, lieu
  numero_objet (France Travail), bon_commande (client)
  statut, date_debut, date_fin

embauches
  dossier_id, contact_id?                          ← + snapshot identité
  poste_france_travail, libelle_poste, statut_categoriel, type_oeuvre
  taux, unite_taux (jour_7h | jour_8h | semaine_35h | semaine_39h | heure)
  coef_vente?                                      ← surcharge du dossier
  infos_recues, contrat_fait, contrat_signe        ← jalons de l'Excel
  frais_dossier_actif, frais_dossier_facture, frais_dossier_cout
  cout_reel_mm, cout_reel_source, remarques

embauche_jours
  embauche_id, date, heures, heure_debut?, heure_fin?
  nature (normal | dimanche | ferie), heures_nuit

embauche_majorations
  embauche_id, semaine, taux (125 | 150 | 175 | 200), heures
  + autres heures majorées (125 | 130 | 150 | 200)

embauche_frais
  embauche_id, type (repas | defraiement | ik | transport | prime | …)
  montant, nombre

embauche_collecte_tokens
  embauche_id, token, statut, expire_at, used_at

embauche_params        (par org)
  seuil_hs_hebdo, maj_hs, maj_dimanche, maj_ferie, maj_nuit
  taux_charges_estime, coef_vente_defaut
  frais_dossier_facture_defaut, frais_dossier_cout_defaut
```

Catégories multi-tenant (cf. `MT_RULES.md`) : `embauche_dossiers` et
`embauche_params` en **A** (`org_id` direct), tout le reste en **B**
(héritage via `dossier_id`).

### Jours fériés

Calculés, pas saisis (Pâques + règle française). Une saisie manuelle
reste possible pour les cas particuliers (Alsace-Moselle, outre-mer).

### Règles de majoration

Paramétrables, **jamais codées en dur**. Pré-remplies avec tes valeurs
(seuil 35 h, HS 25 %, dimanche 100 %, férié 100 %, nuit 25 % de minuit à 6 h),
surchargeables par convention et par poste. Je n'invente pas les règles
conventionnelles par filière : si elles diffèrent selon les postes, tu
les renseignes et l'outil les applique.

### Convention Movinmotion à respecter

> « Les heures supplémentaires sont incluses dans le total des heures
> indiquées. »

Même règle ici, sinon double comptage. Idem pour les autres heures
majorées.

---

## 6. Le configurateur d'heures

Calqué sur Movinmotion, avec une sortie supplémentaire.

1. **Calendrier multi-sélection** des jours d'embauche (dimanches grisés,
   fériés signalés).
2. **Une ligne par jour** avec un nombre d'heures, 8 par défaut.
3. **Mode horaires** (optionnel, par jour) : saisir 9 h → 19 h, l'outil
   en déduit 10 h dont la part de nuit. Le total reste affiché au format
   Movinmotion pour le report.
4. **Blocs heures sup** par semaine (125 / 150 / 175 / 200 %) et autres
   heures majorées (125 / 130 / 150 / 200 %), pré-remplis par les règles,
   toujours corrigeables à la main. **La saisie manuelle prime.**
5. **Frais professionnels** : repas (montant × nombre), défraiements
   journaliers, IK, transport, primes.

---

## 7. Les vues

### 7.1 Interne — le tableur

Reproduit l'Excel, éditable au clavier (sinon retour à Excel sous huit
jours). Colonnes : identité, poste, taux, jalons contrat, calendrier
jour par jour, total heures, brut, majorations, défraiements, frais de
dossier, **facturé**, **coût réel**, **marge**, remarques. Totaux en tête.

Les colonnes sont redimensionnables et mémorisées (`useColumnWidths`,
clé `embauches.tableur`).

### 7.2 Globale — onglet d'accueil

Entrée dans la barre latérale à côté de Crew et Clients, **admin
uniquement**. Ouvre sur les embauches du **mois courant tous dossiers
confondus** : masse salariale, facturé, marge, contrats non signés,
infos manquantes.

### 7.3 Client — lien partagé

Récap jours et montants, coût global détaillé (brut, heures sup,
défraiements, frais de dossier). **Sans marge ni coût réel**, filtrés
côté serveur dans le RPC, pas dans le front.

### 7.4 Intermittent — formulaire de collecte

Lien unique par embauche, **écriture seule** : aucune lecture des autres
embauches, aucun montant affiché. Pré-rempli par ce que `contacts`
connaît déjà, la personne complète le reste.

---

## 8. Rattachement au Desk

Le lien `embauche_dossiers.project_id` est **optionnel** et
bidirectionnel :

- **Depuis le projet** : onglet « Embauches », visible dès que le droit
  outil `embauches` est accordé. Sans dossier lié, il propose d'en lier
  un ou d'en créer un pour ce projet. (Un onglet qui apparaît et
  disparaît tout seul est introuvable : il reste donc toujours là.)
- **Depuis le dossier** : retour vers le projet, reprise des membres,
  des postes et des dates de présence.
- **Remontée** : le coût réel des embauches peut alimenter le budget réel
  du projet. À cadrer en phase 4.

Rappel des trois branchements obligatoires d'un onglet projet :
route dans `App.jsx`, déclaration dans `ProjetLayout.ALL_TABS`, section
dans `ProjectSideNav.GROUPS`. Param de route projet = `id`.

---

## 9. Données personnelles

Le formulaire collecte du numéro de sécurité sociale, de la date et du
lieu de naissance, un IBAN. Donnée sensible transitant par une URL.

> ⚠️ **Trois points de ce cadrage ont été tranchés autrement.** Voir les
> arbitrages 35, 36 et 37, qui priment.

- ~~Token à usage unique, expiration 7 jours~~ → **expiration 30 jours,
  révocation, plafond d'usages** (arbitrage 36) : un lien qui se consume
  au premier envoi se grille sur une faute de frappe.
- Le token n'ouvre **aucune lecture** : il ne sert qu'à écrire sa propre
  fiche. ✅ tenu, et c'est ce qui porte tout le reste.
- RPC en whitelist stricte de colonnes, jamais `select *`. ✅ tenu.
- ~~Accès aux colonnes sensibles de `contacts` restreint par RLS~~ → **non
  restreint**, choix assumé (arbitrage 35) : l'IBAN y était déjà et
  `contacts` est lisible par toute l'organisation.
- ~~Règle de purge à définir~~ → **les pièces partent au contrat signé**
  (arbitrage 37).

---

## 10. Découpage

**Phase 1 — le tableur interne** ✅ livrée
Migration, `lib/embauches.js` (calculs purs, testés), dossiers avec leur
mode, embauches, configurateur d'heures, tableur éditable, vue mensuelle
globale, onglet latéral admin, clé outil `embauches`, template métier
« Gestion sociale ».

**Phase 2 — rattachement projet** ✅ livrée
Lien dossier ↔ projet, onglet « Embauches » dans le projet, reprise des
membres et des dates depuis l'équipe.

**Phase 3 — partages** ✅ livrée, sauf le lien client (déclassé)
Lien client (lecture filtrée serveur), formulaire intermittent, colonnes
légales sur `contacts`, export PDF du récap client.

**Phase 4 — bouclage** ⏸ non commencée, cf. section 0
Remontée vers le budget réel, cohérence avec le régime
`Ext. Intermittent` du devis, alertes (contrat non signé, infos
manquantes, sous-minimum conventionnel).

---

## 11. Arbitrages actés (2026-11-23)

| # | Décision |
|---|---|
| 1 | Pas de nouveau rôle : template métier « Gestion sociale » + clé outil `embauches`. Onglet global admin seul ; marge et coût réel gatés par contrôle de rôle explicite, appliqué côté serveur. |
| 2 | Le module s'appelle **Embauches**. |
| 3 | Frais de dossier : 25 € facturés / 20 € dus, activables et modifiables par embauche. |
| 4 | Aucune marge sur les défraiements. |
| 5 | Coefficient de vente unique par dossier, surchargeable par embauche. |
| 6 | Deux modes par dossier : **portage (coefficient)** ou **frais réels**. Choisi à la création, sans valeur implicite. |
| 7 | Pas de génération de facture : suivi seul. |
| 8 | Saisie des heures au format Movinmotion, avec mode horaires optionnel et calcul automatique. |
| 9 | Deux conventions seulement, stockées par IDCC : 2642 (production audiovisuelle) et 3252 (entreprises au service de la création et de l'événement). La grille des minima en base ne vaut que pour la 2642. |
| 10 | « Numéro d'objet » (France Travail) et « BC / Réf. projet » (client) sont deux références distinctes. Le premier porte un lien vers le portail employeur. |
| 11 | Grille 3252 fournie par Hugo (Grilles de fonctions et salaires, filière AV 2024 ETSCE) : table `minimas_etsce` à part, 105 fonctions, plancher = taux horaire CDDU. |
| 12 | Les majorations se règlent PAR CONVENTION (`embauche_params`, une ligne par IDCC), depuis « Règles de calcul » sur la page Embauches. Sans ligne enregistrée, le calcul applique les valeurs par défaut et l'interface le signale. |
| 13 | Les heures de nuit se comptent **à partir de minuit** (plage 00:00 → 06:00 par défaut). La plage reste un paramètre par convention : une convention qui compte la nuit dès 22 h se règle sans toucher au code. |
| 14 | Une embauche peut n'avoir **personne** : sans nom ni fiche annuaire, c'est un « poste à pourvoir ». Pas de colonne dédiée, l'état se déduit, et la fiche refuse d'enregistrer un anonyme autrement que par la case. |
| 15 | Les minima d'un poste sont **proposés**, pas seulement contrôlés : la 2642 en publie un par type d'œuvre, un clic renseigne le taux et le type d'œuvre. Le poste ne se saisit plus librement, il se choisit dans la grille de la convention. |
| 16 | Le bandeau de la fiche affiche le brut **majorations comprises** (`brutTotal`). `brut` reste la base nue pour le calcul de l'assiette. Dans le tableur, la colonne s'appelle « Base », puisque « Major. » est juste à côté. |
| 17 | Une seule page, pas d'onglets : contrat, puis jours. Heures majorées saisies à la main, frais et relevé de coût sont repliés sur une ligne tant qu'ils sont vides. |
| 18 | Le libellé du poste reprend l'intitulé de la grille **en écriture inclusive** (`libelleInclusif`), tant qu'il n'a pas été écrit à la main. Proposition, pas vérité : la langue a trop d'exceptions. |
| 19 | En unité « heure » sous la 2642, le minimum se déduit du **jour de 7 h divisé par 7**. Le jour de 8 h donnerait un plancher horaire plus bas que le plancher réel. |
| 20 | L'avancement du contrat (infos reçues, contrat fait, contrat signé) se pointe **dans le tableur**, pas dans la fiche : c'est du suivi, pas du réglage. Coefficient et frais de dossier sont repliés, ils suivent le dossier neuf fois sur dix. |
| 21 | Le champ « type d'œuvre » **disparaît de la fiche** (03/12). Les trois minima de la 2642 étant affichés côte à côte, le choisir une fois de plus ne changeait qu'un surlignage. L'alerte compare désormais aux trois paliers : rouge sous le plus bas, et elle nomme ce qui n'est pas couvert entre deux. La colonne reste en base, elle n'est plus écrite. |
| 22 | Le tableur se tient **au clavier** : Entrée valide et descend, Tab passe à droite, Échap annule, taper sur une cellule l'ouvre. Une ligne de création en bas, la sélection multiple pour ce qui se répète sur une équipe (mêmes jours, avancement), et le calendrier des jours s'ouvre sur la cellule Jours. |
| 23 | Le tri par colonne et les filtres rapides ne changent **que l'affichage** : les totaux restent ceux du dossier et `sort_order` n'est pas touché. Un total qui bouge quand on filtre ne veut plus rien dire. |
| 24 | La vue mensuelle ne rend plus de tableur par dossier : c'était le récap d'un dossier en moins complet. Trois blocs à la place : **à traiter** (chaque compteur déplie sa liste), **une ligne par dossier**, et **qui travaille quand**, qui sort les chevauchements d'un intermittent sur deux dossiers le même jour. |
| 25 | Le circuit de l'argent se suit **par dossier**, pas par contrat, et dans cet ordre : facture envoyée, facture payée, salaires nets versés, cotisations mises de côté. Quatre dates nullables sur `embauche_dossiers`, aucune contrainte d'ordre : provisionner avant d'encaisser est un choix de trésorerie. |
| 26 | Pas de moteur de cotisations intermittence. Le coût employeur vient de Movinmotion, le net du bulletin, et les cotisations à provisionner sont la différence. Tant que les deux ne sont pas saisis, l'un et l'autre sont estimés (`taux_charges_estime`, `taux_cotisations_salariales`) et marqués d'un tilde : une estimation prise pour un relevé ferait un virement faux. |
| 27 | Les montants en attente vivent dans le **bandeau d'en-tête** de la page. C'est la seule notification du module : lue en arrivant, sans réglage, sans e-mail, sans échéance inventée. |
| 28 | Le récap client est un **PDF paysage** (`embauchesPdfExport`), à joindre à la facture de portage : infos du dossier, tableau des embauches avec dates travaillées, grille de présence au jour quand la période tient en un mois, détail des frais. Le coût réel et la marge n'y sont pas calculés du tout (`cout: null`), donc pas imprimables par accident. En frais réels le coût EST le montant refacturé : il est servi, c'est le contrat. |
| 29 | La dernière étape du circuit n'est pas « cotisations de côté » mais « organismes ont prélevé » : l'argent dort sur le compte entre les deux, et le dossier n'est soldé qu'après (04/12). |
| 30 | Le PDF client dit **d'où viennent les majorations** : sous la somme, les heures qui la font (8 h dimanche, 4 h sup), une nature par ligne. Et la formule de facturation est écrite sous le tableau, avec le coefficient réel du dossier (04/12). |
| 31 | **Onglet « Embauches » dans le projet** (phase 2, 04/12). Gardé par la clé outil `embauches`, donc ouvrable à un chargé de gestion sociale ; la page globale `/embauches` reste admin, elle montre le coût réel de tous les dossiers. Un seul dossier sur le projet, cas courant : le tableur s'ouvre directement, pas de liste d'un élément. Sans droit d'écriture, `DossierView` passe en lecture seule plutôt que de laisser éditer pour rien. Aucune migration : le schéma, la RLS et le catalogue d'outils portaient déjà la clé depuis le 23/11. |
| 32 | Un dossier créé depuis l'onglet projet **hérite du projet** : nom, client, et dates de début et de fin prises sur la prépa et le tournage (`metadata.periodes`). Les livraisons et deadlines sont écartées, elles ne concernent personne qu'on embauche. |
| 33 | **Phase 3, la fiche intermittent** (09/12). Deux liens, une seule mécanique : `embauche_id` nul = lien général diffusable dans un groupe, renseigné = lien personnel dont la fiche arrive déjà rattachée. Le formulaire est en **écriture seule** : il ne relit jamais l'annuaire, ne dit pas si un email y est connu, ne renvoie rien de ce qui est enregistré. C'est ce qui rend un lien diffusable acceptable : s'il fuit, il ne donne accès à rien. |
| 34 | Une fiche reçue **n'écrit rien dans l'annuaire**. Elle attend dans `embauche_fiches` et c'est un geste authentifié qui l'applique, champ par champ : ce qui remplit un trou est coché d'office, ce qui contredit une valeur enregistrée est décoché avec l'ancienne et la nouvelle côte à côte. Doublons, homonymes et valeurs justes écrasées par des fausses se voient au lieu de se produire en silence. |
| 35 | Les champs atterrissent **sur `contacts`**, pas dans une table d'identité séparée. Le cloisonnement aurait mieux protégé le numéro de sécurité sociale, mais `contacts.iban` y est déjà et la page Annuaire l'édite depuis toujours : couper la fiche d'un intermittent en deux endroits dont l'un n'est pas l'annuaire, pour un IBAN qui reste exposé de toute façon, ne protège rien et complique tout. ⚠️ Conséquence assumée : `contacts` est lisible par **tout** user de l'organisation, prestataires compris (`contacts_scoped_read`). Le jour où quelqu'un ne doit pas voir un IBAN, c'est cette policy qu'il faut reprendre, pour toutes les colonnes sensibles à la fois. Les fiches reçues, elles, restent réservées aux admin et chargés de prod. |
| 36 | Pas de token à usage unique, contrairement au cadrage initial : un lien qui se consume au premier envoi se grille sur une faute de frappe. Expiration (30 jours), révocation, plafond d'usages et compteur suffisent. |
| 37 | Les pièces jointes (identité, carte vitale, RIB) sont effacées **au contrat signé**. Postgres ne sait pas supprimer un objet de stockage : la purge se déclenche côté application quand la case est cochée dans le tableur. |
| 38 | **La liste des champs vient d'Hugo** (09/12), et c'est elle qui fait foi : nom, prénom, date et lieu de naissance, genre, adresse, email, téléphone, n° de sécurité sociale, n° congés spectacles, dernière visite médicale, pays de déclaration des impôts, abattement forfaitaire, RIB, pièce d'identité. Le nom de naissance, les prénoms d'état civil, le pays de naissance et la nationalité que la V1 demandait ont été retirés : un formulaire long ne se remplit pas. Les mêmes champs, au même endroit, dans l'annuaire (onglet Intermittence) et dans la fiche publique, pour qu'une fiche reçue trouve exactement où atterrir. |
| 39 | L'abattement forfaitaire et la déclaration d'impôts ont **trois états**, pas deux : tant que la question n'a pas été posée, ce n'est pas un refus. D'où `boolean` nullable et un Oui/Non qui se déselectionne. |
| 40 | La cloche sonne à l'arrivée d'une fiche (trigger `_embauche_fiche_notifier`), pour les admin et chargés de prod seulement, et renvoie vers l'**onglet du projet** : la vue d'ensemble `/embauches` est admin, un chargé de prod y cliquerait sur un refus. Les fiches arrivent par vagues quand un lien est collé dans un groupe, donc une notification non lue de moins de six heures s'incrémente au lieu d'en empiler cinq. Réglage `notif_prefs.embauches_fiches`. |
| 41 | Le formulaire **ne bloque sur rien** sauf le nom, mais il dit une fois ce qui manque vraiment (email, n° de sécu, IBAN) au moment de l'envoi, puis laisse partir. Un formulaire qui refuse de s'envoyer ne revient jamais : quelqu'un dans un train n'a pas son RIB sous les yeux. Le but est d'arrêter de courir après les gens, pas de les renvoyer plus tard. |
| 42 | Pas de taux d'abattement affiché : il dépend du métier et baisse d'année en année, donc un chiffre en dur serait faux pour quelqu'un. Ce qui aide à répondre, c'est l'effet (net qui monte, droits qui baissent), pas le pourcentage. |
| 43 | Les pièces se déposent dans **trois places nommées** (RIB, pièce d'identité, autre document) et non dans un tas de six fichiers. Savoir lequel est le RIB cessait d'être l'affaire de celui qui relit, le rôle part avec le fichier (`pieces[].role`, jsonb, pas de migration) et s'affiche dans l'écran de relecture. Effet de bord utile : ce qui manque se voit à la case vide. |
| 44 | Le bouton principal prend `org.brand_color`, mesurée avant d'être crue (luminance relative). Une couleur de marque presque noire le faisait disparaître dans la page, presque blanche lui faisait avaler son texte. Repli sur l'accent, et texte sombre au-dessus de 0,45. |
| 45 | Numéro de sécu et IBAN sont **groupés à la saisie** (carte vitale, RIB) : quinze chiffres collés sont impossibles à relire, donc impossibles à corriger. La base les recolle, le stockage ne change pas. Bordure verte ou ambre selon que la valeur ressemble à ce qu'on attend, jamais bloquante : un numéro étranger reste saisissable. |
| 46 | « Ignorer » garde la fiche, « Supprimer » l'efface avec ses pièces. Les deux sont nécessaires : écarter une fiche par erreur doit être rattrapable, mais une fiche de test, un doublon ou ce qu'un lien trop diffusé ramène n'ont pas à rester. La purge du stockage passe avant la suppression de la ligne, sinon plus personne ne sait quels objets lui appartenaient. |
| 47 | **Piège RLS** (10/12) : une policy storage qui vérifie un droit en lisant une table protégée par RLS ne marche pas pour un anonyme, la lecture renvoie zéro ligne et la condition est fausse. Le dépôt de pièces était refusé en silence. La vérification passe par une fonction SECURITY DEFINER qui ne répond que oui ou non. Même règle ailleurs : une policy ouverte à `anon` ne doit jamais interroger directement une table dont la RLS exclut `anon`. |
| 48 | `split_part(name, '/', 1)::uuid` dans une policy lève une exception sur un chemin mal formé au lieu de refuser. Le cast est protégé par un test de forme. |
| 49 | Pas de liste blanche de types MIME sur le bucket : une photo prise au téléphone arrive souvent sans type déclaré et part en `application/octet-stream`, que la liste recalait. Le garde-fou utile est la taille (10 Mo), vérifiée côté client avec un message clair. Les erreurs de dépôt sont traduites : « new row violates row-level security policy » n'apprend rien à quelqu'un qui envoie sa carte d'identité. |

---

## 12. Reprise

Chantier mis de côté le **2026-12-10**, phases 1 à 3 en production.

Pour le reprendre : **section 0** pour l'état et ce qui reste,
**section 11** pour les décisions prises en route. Les arbitrages les plus
récents sont en bas de la table.

Tous les commits portent le préfixe `(embauches)` :

```
git log --oneline --grep=embauches -i
```
