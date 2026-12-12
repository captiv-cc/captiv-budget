# Factures hors projet — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Hugo peut facturer un cadreur sur une journée sans projet ni devis,
depuis la page Compta, qui cesse au passage d'afficher des chiffres faux.

**Architecture :** `factures.project_id` devient nullable et la table gagne
`org_id` (obligatoire) et `client_id`. Les policies passent en deux branches :
projet renseigné, le contrôle actuel par outil ; projet nul, un contrôle sur
`org_id` réservé aux admins. Côté écran, le vocabulaire de statuts de
`FacturesTab` sort dans un module partagé que `Compta` importe, les champs
communs d'une facture sortent dans un composant que les deux modales
réutilisent, et `/compta` gagne un bouton de création réservé aux admins.

**Tech Stack :** Postgres + RLS (Supabase), React 18 en JS pur (`.jsx`),
vitest, psql pour les tests de base.

**Spec :** `docs/CHANTIER_ARGENT.md`, sections 0, 6 (« Factures hors projet »),
9 et 13. Périmètre arbitré par Hugo le 11/12/2026 : migration, création depuis
`/compta`, et réparation de l'affichage de Compta.

## Global Constraints

Extraits verbatim de `CLAUDE.md` et de la spec. Elles s'appliquent à toutes
les tâches.

- **Jamais de tiret cadratin (—) dans un texte d'interface.** Ni dans les
  libellés, ni dans les messages, ni dans les PDF. Libre dans le code et les
  commentaires.
- **Tout s'écrit en français**, interface comme commentaires de code.
- **Pas de JavaScript inventé en TypeScript.** `packages/web` est en JS pur,
  en `.jsx`.
- **Le moins de clics et de mouvements possible.**
- **La liste de Hugo fait foi.** On n'ajoute rien « au cas où ».
- **Copie sobre.** Pas de superlatif, pas de ton commercial.
- **Une policy ouverte à `anon` ne doit jamais interroger une table dont la
  RLS exclut `anon`.** Passer par une fonction `SECURITY DEFINER` qui ne
  renvoie qu'un booléen.
- **Toute migration qui crée une fonction lui retire `PUBLIC` explicitement**,
  puis accorde à qui de droit. `REVOKE EXECUTE ... FROM PUBLIC`, puis
  `REVOKE ... FROM anon, authenticated` si aucun compte utilisateur ne doit
  l'appeler. Et si on ouvre volontairement une fonction à `anon`, on met le
  compte à jour dans `supabase/tests/securite.sql`.
- **Nommage des migrations :** `AAAAMMJJHHMMSS_sujet.sql`, timestamp purement
  numérique, jamais de suffixe lettre.
- **PostgREST tronque à 1 000 lignes sans le dire.** Paginer par
  `lireToutesLesPages`, et trier sur une clé unique.
- **Claude ne pousse jamais en production sans que Hugo nomme la migration
  dans son message.**
- Échelle typographique : six pas seulement. En valeurs libres, 10 et 11 px
  uniquement. Tout contrôle tactile fait 44 px de haut sur téléphone.
- Décision de Hugo du 11/12/2026 : **une facture hors projet n'est rattachée à
  aucune équipe, donc aucune équipe n'a de raison de la voir. Ni chargé de
  production, ni coordinateur.** Les admins de l'organisation, et eux seuls.

## Review Focus

Les classes d'entrée que la spec implique et qu'aucun test de tâche
n'exercerait spontanément. La plus probable d'abord.

1. **Un chargé de production sur `/compta`.** La page lui est ouverte
   (`ROLES_FINANCE = ['admin', 'charge_prod']`) mais la RLS lui cache les
   factures hors projet. L'écran ne doit pas lui proposer d'en créer une qui
   disparaîtrait sans erreur. Test en T6.
2. **Les lignes d'une facture hors projet.** `facture_lignes_write` repose sur
   `can_edit_outil(f.project_id, 'budget')`, qui rend faux quand `project_id`
   est nul : sans reprise, personne ne peut écrire ces lignes, et le refus est
   silencieux. Test en T1.
3. **La reprise de `org_id` sur les factures existantes.** La contrainte
   `NOT NULL` ne peut être posée qu'après. Une seule facture sans `org_id`
   fait échouer la migration entière, en production, après les autres
   instructions. Test en T1.
4. **Plus de 1 000 factures sur `/compta`.** La requête actuelle n'est pas
   paginée et trie sur `date_echeance`, nullable et non unique : PostgREST
   tronque sans le dire, et des lignes passent d'une page à l'autre. Test
   en T3.
5. **Un client supprimé.** `client_id` est en `ON DELETE SET NULL` : la
   facture survit sans client, et l'écran doit l'afficher sans planter ni
   prétendre qu'elle appartient à un projet. Test en T3.

---

## Structure des fichiers

| Fichier | Rôle | Tâche |
|---|---|---|
| `supabase/migrations/20261212110000_factures_hors_projet.sql` | `org_id`, `client_id`, `project_id` nullable, policies en deux branches, reprise de `facture_lignes_write` | T1 |
| `supabase/tests/factures_hors_projet.sql` | Étanchéité : admin oui, chargé de prod non, lignes écrivables | T1 |
| `packages/web/src/lib/factureStatuts.js` | Vocabulaire de statuts et de types, `isLate`, `sortKey`, `fmtDate`, `dateEcheance`, `today` | T2 |
| `packages/web/src/lib/factureStatuts.test.js` | Ses tests | T2 |
| `packages/web/src/pages/Compta.jsx` | Reprend le vocabulaire, pagine, joint `clients` | T3 |
| `packages/web/src/features/factures/ClientSelect.jsx` | Choisir un client ou en créer un sans quitter l'écran | T4 |
| `packages/web/src/features/factures/ChampsFacture.jsx` | Les champs communs aux deux modales | T5 |
| `packages/web/src/features/factures/FactureHorsProjetModal.jsx` | La modale de `/compta` | T6 |
| `packages/web/src/lib/facturesDroits.js` | Qui a le droit de facturer hors projet | T6 |

`FacturesTab.jsx` et `Compta.jsx` sont modifiés, jamais réécrits.

---

### Task 1 : La migration de sécurité

**Files:**
- Create: `supabase/migrations/20261212110000_factures_hors_projet.sql`
- Create: `supabase/tests/factures_hors_projet.sql`
- Modify: `package.json` ligne 20 (ajouter `factures_hors_projet` à la boucle
  de `test:db`)

**Interfaces:**
- Consomme : `factures_scoped_read` / `factures_scoped_write`, dont les
  prédicats actuels sont `can_read_outil(project_id, 'budget')` et
  `can_edit_outil(project_id, 'budget')` ; `facture_lignes_write`, dont le
  prédicat est `EXISTS (SELECT 1 FROM factures f WHERE f.id = facture_id AND
  can_edit_outil(f.project_id, 'budget'))` ; `is_admin()`, `get_user_org_id()`.
- Produit : `factures.org_id uuid NOT NULL`, `factures.client_id uuid`,
  `factures.project_id` nullable. Toutes les tâches suivantes en dépendent.

- [ ] **Step 1 : Écrire le test d'étanchéité**

`supabase/tests/factures_hors_projet.sql`, cinq cas, sur le patron de
`supabase/tests/facture_lignes.sql` (rôle posé au niveau de la transaction,
jamais dans un `DO`, et ids passés par `set_config(..., true)`).

1. `factures.project_id` est nullable, `org_id` est `NOT NULL`, `client_id`
   existe et sa contrainte est `ON DELETE SET NULL`. Et les deux policies de
   `factures` sont **réservées à `authenticated`** : vérifié le 11/12/2026,
   elles sont aujourd'hui ouvertes à `PUBLIC`, donc à `anon`, et seul leur
   prédicat les ferme (`get_user_org_id()` rend nul pour `anon`). Une seule
   serrure, alors que `CLAUDE.md` en demande deux. On les resserre en les
   réécrivant, et le test l'épingle.

   ```sql
   polroles = ARRAY['authenticated'::regrole]::oid[]
   ```
2. Un **admin** voit et écrit une facture dont `project_id` est nul et dont
   `org_id` est le sien.
3. Un **chargé de production** de la même organisation ne la voit pas
   (`count = 0`) et ne peut ni l'insérer (`insufficient_privilege`) ni la
   modifier (`ROW_COUNT = 0`).
4. Un admin d'une **autre organisation** ne la voit pas.
5. Les **lignes** d'une facture hors projet sont écrivables par l'admin :
   insert, update et delete passent. C'est le cas 2 du Review Focus.

- [ ] **Step 2 : Lancer le test et le voir échouer**

Run : `npm run test:db`
Expected : ÉCHEC au cas 1, « la colonne public.factures.org_id n'existe pas ».

- [ ] **Step 3 : Écrire la migration**

Dans l'ordre, chaque instruction expliquée par un commentaire :

1. `ALTER TABLE public.factures ADD COLUMN org_id uuid REFERENCES public.organisations(id);`
   puis `ADD COLUMN client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL;`
2. **Reprise avant la contrainte** :
   `UPDATE public.factures f SET org_id = p.org_id FROM public.projects p WHERE p.id = f.project_id AND f.org_id IS NULL;`
3. Un garde qui lève si une facture reste sans `org_id`, pour que l'échec se
   lise plutôt que de se deviner :
   `DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.factures WHERE org_id IS NULL) THEN RAISE EXCEPTION '...' ; END IF; END $$;`
4. `ALTER TABLE public.factures ALTER COLUMN org_id SET NOT NULL;`
5. `ALTER TABLE public.factures ALTER COLUMN project_id DROP NOT NULL;`
6. Index sur `(org_id)` et sur `(client_id)`.
7. Les deux policies de `factures`, réécrites en deux branches :

```sql
DROP POLICY IF EXISTS factures_scoped_read ON public.factures;
CREATE POLICY factures_scoped_read ON public.factures
  FOR SELECT TO authenticated
  USING (
    CASE WHEN project_id IS NOT NULL
      THEN public.can_read_outil(project_id, 'budget')
      ELSE org_id = public.get_user_org_id() AND public.is_admin()
    END
  );
```

et la même forme pour `factures_scoped_write`, avec `can_edit_outil` dans la
branche projet, et le même prédicat en `USING` et en `WITH CHECK`.

8. `facture_lignes_write` reprise de la même façon, sa sous-requête devant
   suivre les deux branches :

```sql
DROP POLICY IF EXISTS facture_lignes_write ON public.facture_lignes;
CREATE POLICY facture_lignes_write ON public.facture_lignes
  TO authenticated
  USING      (EXISTS (SELECT 1 FROM public.factures f WHERE f.id = facture_id
                        AND CASE WHEN f.project_id IS NOT NULL
                              THEN public.can_edit_outil(f.project_id, 'budget')
                              ELSE f.org_id = public.get_user_org_id() AND public.is_admin()
                            END))
  WITH CHECK (… le même prédicat …);
```

Aucune fonction créée, donc aucun `REVOKE` à écrire et aucun compte à mettre à
jour dans `securite.sql`.

- [ ] **Step 4 : Rejouer la base et relancer**

Run : `/opt/homebrew/bin/supabase db reset --local && npm run test:db`
Expected : les cinq cas OK, et `securite`, `numero_lot`, `figeage_budget`,
`facture_lignes` toujours verts, dont « RLS active sur toutes les tables » et
le compte de fonctions ouvertes à `anon` inchangé.

- [ ] **Step 5 : Commit**

```bash
git add supabase/migrations/20261212110000_factures_hors_projet.sql supabase/tests/factures_hors_projet.sql package.json
git commit -m "feat(factures) — une facture peut exister sans projet"
```

**Ne pas pousser en production.** Hugo doit nommer la migration.

---

### Task 2 : Le vocabulaire de statuts devient partagé

Section 9 de la spec : « il n'y a rien à inventer, `FacturesTab.jsx` porte
déjà la bonne logique. La correction consiste à reprendre ces helpers, pas à
écrire un second vocabulaire à côté du premier. » Donc on les sort, sans rien
changer à leur comportement.

**Files:**
- Create: `packages/web/src/lib/factureStatuts.js`
- Create: `packages/web/src/lib/factureStatuts.test.js`
- Modify: `packages/web/src/pages/tabs/FacturesTab.jsx` (lignes 55 à 170 :
  retirer les définitions, importer)

**Interfaces:**
- Consomme : rien.
- Produit : `STATUTS` et `TYPES` (tableaux d'objets `{key, label, icon, color,
  bg}` et `{key, label, color}`), `statutMeta(key)`, `typeMeta(key)`,
  `fmtDate(iso)`, `dateEcheance(dateEnvoi, delai)`, `today()`,
  `isLate(facture)`, `sortKey(facture)`. T3 et T6 les consomment.

- [ ] **Step 1 : Écrire les tests**

```js
describe('isLate', () => {
  it('ignore une facture réglée ou annulée', () => {
    expect(isLate({ statut: 'reglee', date_echeance: '2020-01-01' })).toBe(false)
    expect(isLate({ statut: 'annulee', date_echeance: '2020-01-01' })).toBe(false)
  })
  it('déduit l échéance du délai quand elle n est pas posée', () => {
    expect(isLate({ statut: 'emise', date_envoi: '2020-01-01', delai_paiement: 30 })).toBe(true)
  })
  it('ne juge pas une facture sans échéance calculable', () => {
    expect(isLate({ statut: 'emise' })).toBe(false)
  })
})

describe('fmtDate', () => {
  it('rend DD/MM/YYYY', () => {
    expect(fmtDate('2026-12-31')).toBe('31/12/2026')
  })
  it('rend une chaîne vide sans date, jamais un tiret cadratin', () => {
    expect(fmtDate(null)).toBe('')
  })
})

describe('sortKey', () => {
  it('classe retard, urgent, émise, planifiée, puis réglée', () => {
    // 0 retard, 1 urgent (<7 j), 2 émise normale, 3 planifiée, 9 réglée
    expect(sortKey({ statut: 'reglee' })).toBe(9)
    expect(sortKey({ statut: 'emise', date_echeance: '2020-01-01' })).toBe(0)
    expect(sortKey({ statut: 'planifiee' })).toBe(3)
  })
})

describe('statutMeta', () => {
  it('retombe sur planifiee pour une clé inconnue', () => {
    expect(statutMeta('en_attente').key).toBe('planifiee')
  })
})
```

- [ ] **Step 2 : Lancer et voir échouer**

Run : `npx vitest run src/lib/factureStatuts.test.js` (depuis `packages/web`)
Expected : ÉCHEC, module introuvable.

- [ ] **Step 3 : Déplacer les définitions**

Couper de `FacturesTab.jsx` les constantes `TYPES` et `STATUTS` et les
fonctions `statutMeta`, `typeMeta`, `fmtDate`, `dateEcheance`, `today`,
`isLate`, `sortKey`, les coller dans `lib/factureStatuts.js` en les exportant,
**sans modifier une ligne de leur corps**, et les importer dans
`FacturesTab.jsx`. Les icônes `lucide-react` suivent dans le nouveau module.

`lotColor` et `LOT_PALETTE` restent dans `FacturesTab.jsx` : ils n'ont rien à
voir avec les statuts et Compta n'affiche pas de lot.

- [ ] **Step 4 : Vérifier**

Run : `npx vitest run src/lib/factureStatuts.test.js && npm test`
Expected : les nouveaux tests passent, et la suite entière reste verte au même
nombre qu'avant, aux nouveaux près : le déplacement ne change aucun
comportement.

- [ ] **Step 5 : Commit**

```bash
git add packages/web/src/lib/factureStatuts.js packages/web/src/lib/factureStatuts.test.js packages/web/src/pages/tabs/FacturesTab.jsx
git commit -m "refactor(factures) — le vocabulaire des statuts sort de l onglet"
```

---

### Task 3 : Compta parle le vocabulaire de la base

**Files:**
- Modify: `packages/web/src/pages/Compta.jsx` (lignes 25 à 70 : les deux
  tables de statuts ; lignes 230 à 268 : la requête et le tri)

**Interfaces:**
- Consomme : tout ce que T2 produit.
- Produit : rien que les tâches suivantes consomment.

- [ ] **Step 1 : Supprimer le second vocabulaire**

Retirer `STATUT_PRIORITY`, `STATUTS_META`, `TYPES_LABELS` et le `fmtDate`
local de `Compta.jsx`, et importer ceux de `lib/factureStatuts`. Le badge de
statut passe par `statutMeta`, le badge de type par `typeMeta`, le tri par
`sortKey`. Le « en retard » devient dérivé par `isLate`, jamais lu dans
`facture.statut`.

Les filtres de la page, qui proposent aujourd'hui `en_retard`, `en_attente`,
`envoyee`, `brouillon`, `reglee`, deviennent `planifiee`, `emise`, `reglee`,
`annulee`, plus un filtre « En retard » **dérivé** par `isLate`, aligné sur
les compteurs de `FacturesTab`.

- [ ] **Step 2 : Paginer et joindre le bon client**

La requête devient paginée par `lireToutesLesPages` de `lib/pagination`, triée
sur `id` qui est unique (et non sur `date_echeance`, nullable et non unique :
c'est le piège documenté dans `CLAUDE.md`), le tri d'affichage restant celui
de `sortKey` côté client.

Le select joint les deux sources de client, puisqu'une facture peut n'avoir
aucun projet :

```js
`*, projects ( id, title, clients ( nom_commercial ) ), clients ( nom_commercial )`
```

et le nom affiché devient
`f.clients?.nom_commercial || f.projects?.clients?.nom_commercial || ''`.

La colonne « Projet » affiche `'Hors projet'` quand `project_id` est nul, et
jamais une chaîne vide qui se lirait comme un bug de chargement.

- [ ] **Step 3 : Retirer le tiret cadratin**

`Compta.jsx` ligne 63 : `fmtDate` rend `'—'` sans date. Celui de
`factureStatuts` rend `''`, ce qui règle le cas en important. Vérifier
qu'aucun autre `—` ne reste dans un texte d'interface du fichier :
`grep -n '—' packages/web/src/pages/Compta.jsx` ne doit rendre que des
commentaires.

- [ ] **Step 4 : Vérifier à l'écran**

Run : `npm run lint && npm test && npm run build`, puis la pile locale.
Expected : lint 0 erreur et le même nombre de warnings qu'avant, tests verts,
build vert. À l'écran sur `/compta`, avec trois factures de test posées en SQL
(une réglée, une émise échue, une planifiée) : « en attente » et « en retard »
affichent les mêmes montants que l'onglet Factures du projet, les trois
factures apparaissent, et une facture dont le `client_id` pointe vers un
client supprimé s'affiche sans client et sans planter. C'est le cas 5 du
Review Focus.

- [ ] **Step 5 : Commit**

```bash
git add packages/web/src/pages/Compta.jsx
git commit -m "fix(compta) — la page parle enfin le vocabulaire de la base"
```

---

### Task 4 : Choisir ou créer un client sans quitter l'écran

**Files:**
- Create: `packages/web/src/features/factures/ClientSelect.jsx`

**Interfaces:**
- Consomme : la table `clients` (`clients_scoped_read` ouvre la lecture à
  toute l'organisation, `clients_scoped_write` l'écriture aux rôles `admin`,
  `charge_prod`, `coordinateur`).
- Produit : `<ClientSelect value={clientId} onChange={(id) => …} />`. T6 le
  consomme.

- [ ] **Step 1 : Écrire le composant**

Une liste déroulante des clients de l'organisation, triée par
`nom_commercial`, chargée par `lireToutesLesPages` et triée sur `id` dans la
requête. Une option « Créer un client » ouvre, **dans le même écran**, trois
champs : `nom_commercial` (obligatoire), `raison_sociale`, `email`. À
l'enregistrement, insert dans `clients` avec `org_id = get_user_org_id()`
lu depuis le contexte d'authentification, puis `onChange` avec le nouvel id et
retour à la liste.

**La liste de Hugo fait foi** : trois champs, pas six. `siret`, `tva_number` et
l'adresse se complètent dans l'écran Clients, qui existe déjà
(`pages/Clients.jsx`).

Contrôles à 44 px de haut, jetons du Desk, aucune valeur de taille hors
échelle.

- [ ] **Step 2 : Vérifier**

Run : `npm run lint && npm run build`
Expected : 0 erreur, même nombre de warnings, build vert.

- [ ] **Step 3 : Commit**

```bash
git add packages/web/src/features/factures/ClientSelect.jsx
git commit -m "feat(factures) — choisir ou creer un client depuis la facture"
```

---

### Task 5 : Les champs communs sortent des deux modales

Une facture hors projet partage avec une facture de projet l'objet, le numéro,
le lien Qonto, le montant et la TVA, les trois dates, le délai, le statut et
les notes. Elle n'a ni lot, ni devis de référence, ni dérivation, ni reste à
répartir. On sort la part commune pour que les deux modales ne divergent pas,
sans toucher à la part propre au projet.

**Files:**
- Create: `packages/web/src/features/factures/ChampsFacture.jsx`
- Modify: `packages/web/src/pages/tabs/FacturesTab.jsx` (dans `FactureModal`,
  qui commence ligne 667)

**Interfaces:**
- Consomme : `fmtDate`, `dateEcheance`, `today`, `STATUTS` de T2.
- Produit : `<ChampsFacture form={form} onChange={(champ, valeur) => …}
  avecMontant />`. T6 le consomme.

- [ ] **Step 1 : Extraire sans rien changer**

Déplacer dans `ChampsFacture.jsx` le balisage des champs objet, numéro, lien
Qonto, montant et TVA, date d'émission, date d'envoi, délai, échéance, date de
règlement, statut et notes, tel quel. Le composant est **contrôlé** : il ne
détient rien, il reçoit `form` et rend `onChange(champ, valeur)`, comme
`LignesFacture` le fait déjà pour ses lignes.

Le bloc « % du total HT » et ses boutons rapides **restent dans
`FactureModal`** : ils n'ont de sens qu'avec un devis de référence.

- [ ] **Step 2 : Vérifier qu'aucun comportement n'a bougé**

Run : `npm run lint && npm test && npm run build`, puis la pile locale.
Expected : la modale du projet de test se remplit et s'enregistre exactement
comme avant, objet pré-rempli compris, lignes dérivées comprises, et le bloc
« À recopier dans Qonto » inchangé.

- [ ] **Step 3 : Commit**

```bash
git add packages/web/src/features/factures/ChampsFacture.jsx packages/web/src/pages/tabs/FacturesTab.jsx
git commit -m "refactor(factures) — les champs communs sortent de la modale"
```

---

### Task 6 : Créer une facture hors projet depuis Compta

**Files:**
- Create: `packages/web/src/features/factures/FactureHorsProjetModal.jsx`
- Create: `packages/web/src/lib/facturesDroits.js` et son test
- Modify: `packages/web/src/pages/Compta.jsx`
- Modify: `packages/web/src/lib/factureLignes.js` (`baseEgalite`) et son test

**Interfaces:**
- Consomme : `ChampsFacture` (T5), `ClientSelect` (T4), `LignesFacture` et
  `CopieQonto` (déjà livrés à l'étape 2), `remplacerLignes` et
  `chargerLignes` de `features/factures/lignesFactureData`,
  `emissionBloquee`, `baseEgalite`, `ecartLignes` de `lib/factureLignes`.
- Produit : rien.

- [ ] **Step 1 : Écrire la modale**

`<FactureHorsProjetModal open facture onClose onSave />`. Elle pose
`project_id: null`, `lot_id: null`, `devis_id: null`, `org_id` depuis le
contexte d'authentification, et `client_id` depuis `ClientSelect`.

Le type est forcé à `globale` et le sélecteur de type n'apparaît pas : sans
devis, « acompte » et « solde » ne se rapportent à rien, et la spec définit ces
types **par un pourcentage du devis**. Les lignes se saisissent à la main,
`LignesFacture` rendant déjà son état vide « Aucune ligne, et aucun devis de
référence sur ce lot. » dans ce cas.

Le contrôle d'égalité demande une reprise de `baseEgalite`. Aujourd'hui, une
globale sans synthèse rend `null`, donc aucun contrôle : une facture hors
projet pourrait porter n'importe quelles lignes. Une globale a toujours
quelque chose à égaler, le devis quand il existe, son propre montant sinon.

`lib/factureLignes.js`, `baseEgalite` devient :

```js
export function baseEgalite(facture, synthese) {
  if (!facture) return null
  if (exigeEgaliteDevis(facture.type)) {
    const total = Number(synthese?.totalHTFinal)
    if (Number.isFinite(total)) return total
  }
  return Number(facture.montant_ht) || 0
}
```

Le test existant « ne compare rien quand une globale n'a pas de devis de
référence » change de verdict et devient :

```js
it('mesure une globale sans devis a son propre montant', () => {
  expect(baseEgalite({ type: 'globale', montant_ht: 1200 }, null)).toBe(1200)
})
```

`baseEgalite(null, …)` continue de rendre `null`. Cette reprise vaut aussi
pour une globale posée sur un lot sans devis dans l'onglet Factures, où elle
remplace une absence de contrôle par un contrôle utile.

- [ ] **Step 2 : Brancher sur Compta, pour les admins seuls**

Un bouton « Nouvelle facture hors projet » dans l'en-tête de `/compta`,
**affiché seulement si l'utilisateur est admin**. La page étant ouverte à
`ROLES_FINANCE = ['admin', 'charge_prod']`, un chargé de production y accède
sans pouvoir créer : lui montrer le bouton lui ferait saisir une facture que
la RLS refuserait, sans erreur lisible. C'est le cas 1 du Review Focus.

Le rôle se lit par le même chemin que `RequireRole` dans `App.jsx`, jamais par
une seconde source.

- [ ] **Step 3 : Écrire le test du garde-fou**

Un test qui épingle la règle, sans monter de composant (le dépôt n'a pas de
testing-library) : extraire la décision dans une fonction pure
`peutCreerHorsProjet(role)` dans `lib/facturesDroits.js`, et la tester. Elle
ne va pas dans `factureStatuts.js` : un droit n'est pas du vocabulaire.

```js
it('réserve la création hors projet aux admins', () => {
  expect(peutCreerHorsProjet('admin')).toBe(true)
  expect(peutCreerHorsProjet('charge_prod')).toBe(false)
  expect(peutCreerHorsProjet('coordinateur')).toBe(false)
  expect(peutCreerHorsProjet(null)).toBe(false)
})
```

- [ ] **Step 4 : Lancer, voir échouer, implémenter, voir passer**

Run : `npx vitest run src/lib/facturesDroits.test.js`
Expected : ÉCHEC (module introuvable), puis PASS.

- [ ] **Step 5 : Vérifier à l'écran**

Run : `npm run lint && npm test && npm run build`, puis la pile locale.
Expected : connecté en admin sur `/compta`, le bouton apparaît, la modale
crée une facture sans projet avec son client, ses lignes s'enregistrent et se
relisent après réouverture, et la facture apparaît dans la liste avec
« Hors projet » en colonne projet. Connecté avec le compte chargé de
production du seed, le bouton n'apparaît pas et aucune facture hors projet
n'est visible. Aucun tiret cadratin dans la page, aucune erreur en console.

- [ ] **Step 6 : Commit**

```bash
git add packages/web/src/features/factures/FactureHorsProjetModal.jsx packages/web/src/pages/Compta.jsx packages/web/src/lib/facturesDroits.js packages/web/src/lib/facturesDroits.test.js packages/web/src/lib/factureLignes.js packages/web/src/lib/factureLignes.test.js
git commit -m "feat(compta) — facturer sans projet, pour les admins"
```

---

## Ce que ce plan ne fait pas

- **Il ne pousse aucune migration en production.** Hugo nomme la migration
  dans son message, sinon elle reste locale.
- **Il ne refait pas la page Compta**, qui reste l'étape 6 : il corrige son
  vocabulaire, sa pagination et sa jointure client, rien de plus. Sa mise en
  page, ses KPI et sa densité ne bougent pas.
- **Il n'ajoute ni acompte ni solde hors projet.** Ces types se définissent
  par un pourcentage d'un devis, et il n'y en a pas.
- **Il n'appelle pas l'API Qonto.** Chantier séparé, section 12.
- **Il ne touche pas au budget réel**, qui est l'étape 4.
- **Il ne crée pas de second référentiel client.** `clients`, jamais
  `contacts`.
