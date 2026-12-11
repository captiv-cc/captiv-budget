// ════════════════════════════════════════════════════════════════════════════
// outils.js : ce qu'un projet affiche dans son menu latéral (chantier NAVIGATION)
// ════════════════════════════════════════════════════════════════════════════
//
// Ce module ne règle QUE le menu. Il ne donne aucun droit et n'en retire
// aucun : masquer un outil ne ferme pas sa route, et les droits d'accès
// (voir, modifier, commenter) vivent dans `lib/permissions.js`. Le menu affiche
// un outil si le projet l'utilise ET que la personne y a droit, jamais
// l'inverse. Cf. docs/CHANTIER_NAVIGATION.md § 4.
//
// Format : `projects.outils_actifs` est une liste de clés d'onglet, ou null.
//   - `null`  = jamais réglé, on affiche tout (état des projets existants).
//   - `[]`    = réglé, rien de choisi : seul le socle s'affiche.
// Les deux ne sont donc PAS équivalents, et aucune fonction ne doit renvoyer
// null pour dire « rien ».
//
// Toutes les fonctions raisonnent sur la clé d'onglet (`tab.key`), jamais sur
// la clé d'outil : `budget`, `factures` et `dashboard` partagent le même
// `outil`, les confondre ferait basculer trois onglets d'un coup.
//
// Module pur : aucun import (ni Supabase, ni React, ni ALL_TABS). Les clés et
// les listes arrivent en arguments.
// ════════════════════════════════════════════════════════════════════════════

/** Onglets toujours affichés, impossibles à masquer. */
export const SOCLE = ['projet', 'access']

/**
 * Un onglet s'affiche-t-il pour ce projet ?
 * @param {string} cle clé d'onglet
 * @param {string[] | null} outilsActifs null = tout afficher
 * @returns {boolean}
 */
export function estAffiche(cle, outilsActifs) {
  if (outilsActifs == null) return true
  if (SOCLE.includes(cle)) return true
  return outilsActifs.includes(cle)
}

/**
 * Filtre la liste des onglets. L'onglet ouvert reste à sa place même masqué,
 * marqué `masque: true`, pour ne pas faire disparaître la page sous les pieds.
 * @param {Array<{key: string}>} tabs
 * @param {string[] | null} outilsActifs
 * @param {string | null} cleActive clé de l'onglet ouvert
 * @returns {Array}
 */
export function filtrerOnglets(tabs, outilsActifs, cleActive) {
  const res = []
  for (const t of tabs) {
    if (estAffiche(t.key, outilsActifs)) res.push(t)
    else if (cleActive != null && t.key === cleActive) res.push({ ...t, masque: true })
  }
  return res
}

/**
 * Préréglage de départ d'un nouveau projet : union des listes des types choisis.
 * Les types sans préréglage sont ignorés ; si aucun n'en a, null (tout afficher).
 * @param {string[] | null} typesProjet
 * @param {Array<{type_projet: string, outils: string[]}>} prereglages
 * @returns {string[] | null}
 */
export function unionPrereglages(typesProjet, prereglages) {
  if (!typesProjet || typesProjet.length === 0) return null
  const union = new Set()
  let trouve = false
  for (const type of typesProjet) {
    const p = (prereglages || []).find((x) => x.type_projet === type)
    if (!p) continue
    trouve = true
    // Le socle n'est jamais stocké : une ligne héritée qui le contient est filtrée.
    for (const c of p.outils || []) if (!SOCLE.includes(c)) union.add(c)
  }
  return trouve ? [...union] : null
}

/**
 * Coche ou décoche un onglet. Renvoie une nouvelle liste, sauf pour une clé
 * du socle : la valeur reçue revient telle quelle.
 * - Le socle ne se décoche pas : `outilsActifs` revient INCHANGÉ (surtout pas
 *   null, qui voudrait dire « tout afficher » et viderait la liste du projet).
 * - Depuis null, décocher matérialise `toutesLesCles` hors socle, moins la clé.
 * @param {string} cle
 * @param {string[] | null} outilsActifs
 * @param {string[]} toutesLesCles
 * @returns {string[] | null}
 */
export function basculer(cle, outilsActifs, toutesLesCles) {
  if (SOCLE.includes(cle)) return outilsActifs
  // Le socle n'est jamais stocké : depuis null, on matérialise les clés hors
  // socle moins celle qu'on décoche.
  if (outilsActifs == null) return toutesLesCles.filter((c) => c !== cle && !SOCLE.includes(c))
  if (outilsActifs.includes(cle)) return outilsActifs.filter((c) => c !== cle)
  return [...outilsActifs, cle]
}

/**
 * Une liste vaut-elle « tout coché » ? Le socle est ignoré : il est toujours
 * affiché, donc une liste est complète quand chaque clé HORS socle y figure,
 * qu'elle contienne ou non le socle (listes écrites avant la règle « le socle
 * n'est jamais stocké »). Une telle liste doit revenir à null, sinon les outils
 * ajoutés plus tard au Desk resteraient invisibles sur le projet.
 * @param {string[] | null} liste
 * @param {string[]} toutesLesCles
 * @returns {boolean}
 */
export function estComplet(liste, toutesLesCles) {
  if (liste == null) return false
  return toutesLesCles.filter((c) => !SOCLE.includes(c)).every((c) => liste.includes(c))
}

/**
 * Que faire d'une liste de préréglage qu'on s'apprête à écrire ?
 * - 'supprimer' : liste vide ou complète. Pas de ligne = « tout afficher » ;
 *   écrire une liste complète figerait le catalogue pour tous les projets
 *   futurs du type.
 * - 'ecrire'    : sélection partielle, à enregistrer.
 * @param {string[]} liste
 * @param {string[]} toutesLesCles
 * @returns {'supprimer' | 'ecrire'}
 */
export function actionPrereglage(liste, toutesLesCles) {
  if (liste.length === 0 || estComplet(liste, toutesLesCles)) return 'supprimer'
  return 'ecrire'
}

/**
 * Applique au projet neuf les outils préréglés pour ses types. Client injecté
 * pour pouvoir le tester. Ne lève jamais. Renvoie :
 * - 'aucun'  : rien à appliquer (pas d'org, pas de type, pas de préréglage
 *              correspondant). Normal : outils_actifs reste NULL (tout afficher).
 * - 'ok'     : outils_actifs écrit.
 * - 'echec'  : lecture en erreur, écriture en erreur ou zéro ligne modifiée
 *              (une RLS qui refuse renvoie error null et zéro ligne).
 * @param {object} client
 * @param {string | undefined} orgId
 * @param {string} projectId
 * @param {string[]} types
 * @returns {Promise<'aucun' | 'ok' | 'echec'>}
 */
export async function appliquerPrereglage(client, orgId, projectId, types) {
  // Sans organisation, rien n'est borné : on n'applique rien.
  if (!orgId || !types || types.length === 0) return 'aucun'
  try {
    const { data: prereglages, error: errLecture } = await client
      .from('org_outils_prereglages')
      .select('type_projet, outils')
      .eq('org_id', orgId)
    if (errLecture) throw errLecture
    const outils = unionPrereglages(types, prereglages)
    if (outils === null) return 'aucun'
    const { data: lignes, error: errEcriture } = await client
      .from('projects')
      .update({ outils_actifs: outils })
      .eq('id', projectId)
      .select('id')
    if (errEcriture) throw errEcriture
    if (!lignes || lignes.length === 0) {
      console.warn('[outils] préréglage non appliqué : aucune ligne modifiée (RLS ?)')
      return 'echec'
    }
    return 'ok'
  } catch (err) {
    console.warn('[outils] préréglage non appliqué :', err)
    return 'echec'
  }
}
