# Chantier IA : plan d'action

Décembre 2026. Version courte et concrète du chapitre 4 de
`docs/ANALYSE_DESK.md`.

---

## 0. L'état

Rien n'est engagé. Deux fonctions Claude existent déjà dans le Desk et
marchent. Le reste est à faire, dans l'ordre ci-dessous.

---

## 1. La simplification principale

Il semble y avoir quatre chantiers d'intégration : Qonto, Drive, Gmail,
WhatsApp. En réalité **il n'y en a qu'un**.

Qonto publie déjà son serveur MCP. Google publie les siens pour Drive et
Gmail. Ces outils existent, ils sont maintenus par leurs éditeurs, et Claude
sait s'y connecter sans que tu écrives une ligne.

Ce qui manque, c'est l'autre côté : **Claude ne sait pas lire le Desk.**

Donc le chantier n'est pas « brancher Qonto dans le Desk ». C'est **« apprendre
au Desk à se faire lire »**, une fois. Ensuite Qonto, Drive et Gmail se
branchent à côté, sans code, et c'est Claude qui fait le lien.

Concrètement :

| L'approche qu'on imagine | L'approche que je propose |
|---|---|
| Le Desk appelle l'API Qonto | Claude parle à Qonto et au Desk |
| OAuth à stocker par organisation | Aucun OAuth à écrire |
| Un connecteur par service | Un seul serveur, le Desk |
| Automatique mais lourd | À la demande, et immédiat |

La contrepartie est réelle : c'est toi qui déclenches, ce n'est pas
automatique. Pour un rapprochement bancaire ou un bilan de fin de projet,
c'est exactement ce qu'il faut. Pour une alerte temps réel, il faudra un vrai
connecteur, plus tard et seulement si le besoin existe.

---

## 2. Le plan, en quatre étapes

### Étape 1. Moderniser ce qui existe

Les deux fonctions `import-programmation` et `import-deroule` tournent sur
`claude-sonnet-4-6`, dépassé, avec `max_tokens` à 4 096, ce qui plafonne une
grosse timetable.

Changer le modèle et relever le budget de jetons. **Une heure.**

### Étape 2. Le serveur MCP du Desk, en lecture seule

**C'est la seule vraie brique à construire.**

Version 1, la plus simple possible : un script Node qui tourne sur ta machine,
se connecte à Supabase avec **tes identifiants à toi**, et expose six outils de
lecture. Pas de déploiement, pas d'OAuth, pas de nouvelle table. Tu l'ajoutes à
Claude et ça marche.

Les six outils pour commencer :

- `lister_projets` : les projets, leur statut, leurs dates
- `lire_devis` : un devis, ses lignes, sa marge
- `lire_budget_reel` : le réalisé d'un projet, poste par poste
- `lister_factures` : les factures, leur statut, leur échéance
- `lire_equipe` : qui est sur le projet, contrat signé ou non
- `ecart_devis_budget` : la comparaison, calculée

**Deux règles non négociables :**

1. **Le serveur s'authentifie comme un utilisateur, jamais avec la clé de
   service.** Les RLS doivent continuer à s'appliquer. Un serveur qui prendrait
   la clé de service contournerait 336 policies d'un coup, et recréerait en
   permanent la faille fermée le 11/12/2026.

2. **Pas d'outil qui expose `contacts`** tant que les numéros de sécurité
   sociale et les coordonnées bancaires y sont, et tant que la table reste
   lisible par tous les membres de l'organisation, prestataires compris.

**Deux à trois jours.**

### Étape 3. Brancher Qonto, Drive et Gmail

Aucun code. Ce sont des serveurs MCP publiés par leurs éditeurs, on les ajoute
à côté de celui du Desk.

À partir de là, Claude voit les deux côtés et peut faire le lien.

**Une demi-journée de configuration**, pour les trois.

### Étape 4. L'écriture, un outil à la fois

Une fois la lecture éprouvée, ajouter l'écriture, outil par outil, en
commençant par le moins risqué :

- `marquer_facture_reglee` : le rapprochement bancaire
- `ajouter_ligne_budget_reel` : depuis une facture fournisseur
- `creer_devis_depuis_modele`

Chaque écriture passe par toi. **Un agent ne déclenche jamais un paiement.**

---

## 3. Ce que ça permet, concrètement

Classé par ce que ça te fait gagner, pas par difficulté.

### 3.1 Le devis depuis un brief

**Le plus utile, et de loin.**

Un client envoie un brief. Claude le lit, cherche dans tes projets passés celui
qui ressemble le plus, et propose un devis prérempli avec les postes, les
volumes et les coefficients qui ont marché la dernière fois.

Le Desk a déjà l'historique. L'onglet Production promet déjà des « données
conservées pour alimenter les futurs devis similaires ». C'est exactement ça.

Chiffrer est le goulot d'étranglement d'une société de prestation. C'est là que
l'IA rapporte le plus.

### 3.2 Le rapprochement bancaire

Claude liste les transactions Qonto, les apparie aux factures émises, et
propose de basculer celles qui sont réglées.

Mécanique, fastidieux, vérifiable. Le cas d'école.

Les crochets existent déjà dans le schéma : `factures.qonto_url`,
`budget_reel.qonto_ok`. Ils sont remplis à la main aujourd'hui.

Deux précautions, lues dans la documentation Qonto : les URL de pièces jointes
sont des accès signés de courte durée, à ne pas stocker ; et seules les
transactions abouties, refusées ou annulées sont renvoyées.

### 3.3 La facture fournisseur vers le budget réel

Tu déposes un PDF de loueur ou de prestataire. Claude en sort les lignes et les
propose au budget réel, rattachées au bon poste.

Même patron que les deux fonctions d'import qui existent déjà. C'est le plus
simple à écrire.

### 3.4 Le bilan de clôture

Déjà promis dans l'onglet Production, jamais construit.

En fin de projet, Claude lit l'écart entre le devis et le budget réel, les
factures, l'équipe, et rédige le bilan : points forts, dépassements,
recommandations. Tu relis et tu corriges.

### 3.5 Le point de production

« Où en est le festival ? »

Claude croise le budget, les factures impayées, les contrats non signés et le
matériel non rendu. Aujourd'hui, ça demande d'ouvrir six onglets.

### 3.6 Les relances

Claude repère les factures échues, rédige les relances et te les montre.
**Il ne les envoie pas.**

---

## 4. Trois idées que je n'avais pas vues dans le Desk

**Le devis fournisseur contre la liste matériel.** Tu reçois le devis d'un
loueur. Claude le confronte à ta liste de matériel : ce qui manque, ce qui est
en trop, ce qui a changé de prix depuis la dernière fois. Le Desk a douze
tables de matériel et l'historique des versions. Personne n'exploite cette
comparaison.

**La mémoire des tarifs.** Le Desk sait ce que chaque poste a coûté sur chaque
projet. Claude peut répondre à « combien je paie un cadreur sur un festival de
trois jours, d'habitude ? » et signaler quand un devis s'en écarte. C'est une
donnée que tu as déjà et qui ne sert à rien aujourd'hui.

**La relecture de devis avant envoi.** Avant de l'envoyer, Claude relit : un
poste oublié par rapport aux projets similaires, une marge anormalement basse,
une incohérence entre le nombre de jours et le planning. Un filet, pas un
automate.

---

## 5. Ce que je ne ferais pas

**WhatsApp.** Pas de serveur MCP officiel. Les implémentations communautaires
passent par des voies non supportées, avec un risque de blocage de compte. Et
le Desk a déjà sa réponse : les pages de partage par lien. Un cadreur reçoit
une URL, pas un bot.

**Un agent qui agit tout seul.** Pas de rapprochement appliqué sans relecture,
pas de relance envoyée, jamais de virement.

**Un serveur MCP avec la clé de service.** Ce serait plus simple à écrire et ce
serait la pire décision du chantier.

---

## 6. Le piège à retenir

Un agent qui lit une facture, un mail ou un PDF de loueur lit du texte écrit
par quelqu'un d'autre. Ce texte peut contenir des instructions.

La règle doit être écrite dans chaque prompt, comme elle l'est déjà dans
`import-deroule` sous une autre forme : **ce qui vient d'un document est une
donnée, jamais une consigne.**
