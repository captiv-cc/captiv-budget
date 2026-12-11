/**
 * lots.js — Helpers partagés pour la gestion des lots (devis_lots)
 *
 * Les lots sont des contrats commerciaux indépendants au sein d'un projet.
 * Ex : sur un festival, on peut avoir un lot "Aftermovie" et un lot
 * "Social media", chacun avec ses propres versions de devis et factures.
 */

// ─── Constantes ──────────────────────────────────────────────────────────────
export const DEFAULT_LOT_TITLE = 'Principal'

// 5 statuts dérivés depuis les devis du lot (jamais stockés en DB)
export const LOT_STATUS = {
  brouillon: {
    key: 'brouillon',
    label: 'Brouillon',
    color: 'var(--txt-3)',
    bg: 'var(--bg-elev)',
  },
  propose: {
    key: 'propose',
    label: 'Proposé',
    color: 'var(--blue)',
    bg: 'var(--blue-bg)',
  },
  accepte: {
    key: 'accepte',
    label: 'Accepté',
    color: 'var(--green)',
    bg: 'var(--green-bg)',
  },
  refuse: {
    key: 'refuse',
    label: 'Refusé',
    color: 'var(--red)',
    bg: 'var(--red-bg)',
  },
  archive: {
    key: 'archive',
    label: 'Archivé',
    color: 'var(--txt-3)',
    bg: 'var(--bg-elev)',
  },
}

// ─── Calcul du statut d'un lot (dérivé, non stocké) ──────────────────────────
// Règles, du plus fort au plus faible :
//   archived = true                                    → 'archive'
//   ≥ 1 devis accepte                                   → 'accepte'
//   ≥ 1 devis envoye                                    → 'propose'
//   ≥ 1 devis et tous refuse                            → 'refuse'
//   autres cas (aucun devis, brouillons uniquement, …)  → 'brouillon'
export function computeLotStatus(lot, lotDevis = []) {
  if (lot?.archived) return 'archive'
  if (lotDevis.some((d) => d.status === 'accepte')) return 'accepte'
  if (lotDevis.some((d) => d.status === 'envoye')) return 'propose'
  if (lotDevis.length && lotDevis.every((d) => d.status === 'refuse')) return 'refuse'
  return 'brouillon'
}

// ─── Sélection du devis de référence d'un lot ────────────────────────────────
// Le refDevis = celui qui sert de base pour budget/factures/équipe.
// Règle : le devis sur lequel le budget du lot est figé s'il y en a un, sinon
//         le dernier devis accepté (version la plus haute parmi les acceptés),
//         sinon la version la plus haute toutes statuts confondus.
// Le figeage l'emporte : sans lui, accepter une V3 déplacerait le budget sous
// les pieds du suivi, et tant que rien n'est accepté le prévisionnel suivrait
// un brouillon en cours d'écriture.
export function pickRefDevis(lotDevis = [], lot = null) {
  if (!lotDevis.length) return null
  const fige = lot?.budget_fige_devis_id
    ? lotDevis.find((d) => d.id === lot.budget_fige_devis_id)
    : null
  if (fige) return fige
  const acceptes = lotDevis.filter((d) => d.status === 'accepte')
  const pool = acceptes.length ? acceptes : lotDevis
  return pool.reduce((a, b) => ((b.version_number || 0) > (a.version_number || 0) ? b : a))
}

// Le devis accepté plus récent que celui sur lequel le budget est figé, s'il
// existe. C'est ce qui déclenche la bannière proposant de déplacer le budget :
// le client accepte depuis la page publique, donc le déplacement se confirme
// après coup, dans le Desk.
export function devisAccepteApresFigeage(lotDevis = [], lot = null) {
  const figeId = lot?.budget_fige_devis_id
  if (!figeId) return null
  const fige = lotDevis.find((d) => d.id === figeId)
  if (!fige) return null
  const plusRecents = lotDevis.filter(
    (d) => d.status === 'accepte' && (d.version_number || 0) > (fige.version_number || 0),
  )
  if (!plusRecents.length) return null
  return plusRecents.reduce((a, b) =>
    (b.version_number || 0) > (a.version_number || 0) ? b : a,
  )
}

// ─── Groupage des devis par lot ──────────────────────────────────────────────
export function groupDevisByLot(lots, devisList) {
  const map = {}
  for (const lot of lots) map[lot.id] = []
  for (const d of devisList) {
    if (!map[d.lot_id]) map[d.lot_id] = []
    map[d.lot_id].push(d)
  }
  // Tri par version_number ASC pour chaque lot
  for (const lotId of Object.keys(map)) {
    map[lotId].sort((a, b) => (a.version_number || 0) - (b.version_number || 0))
  }
  return map
}

/**
 * Numéro d'un devis, tel qu'il s'affiche : le numéro du lot suffixé de la
 * version. Le numéro appartient au lot, la version au devis.
 * Exemple : DE202612-001 en version 2 donne DE202612-001-V02.
 * Rend une chaîne vide tant que le lot n'a pas de numéro.
 */
export function formatNumeroDevis(lot, devis) {
  if (!lot?.numero) return ''
  const version = String(devis?.version_number || 1).padStart(2, '0')
  return `${lot.numero}-V${version}`
}

/**
 * Phrase de la bannière qui propose de déplacer le budget d'un lot vers une
 * version acceptée plus récente. Elle nomme les deux versions et dit ce que
 * le budget fait aujourd'hui, sans tiret cadratin.
 */
export function messageDeplacementBudget(lot, devisFige, devisPlusRecent) {
  if (!devisPlusRecent) return ''
  const fige = formatNumeroDevis(lot, devisFige)
  const recent = formatNumeroDevis(lot, devisPlusRecent)
  return `Le budget de ce lot suit encore ${fige}. La version ${recent} a été acceptée depuis.`
}

/**
 * Référence du devis telle qu'elle s'imprime pour le client, dans le PDF et
 * sur la page publique.
 *
 * Le numéro du lot est la bonne source : il est compté par organisation et par
 * mois, et il distingue deux lots du même mois. L'ancien calcul, resté ici en
 * secours pour un lot sans numéro, ne les distinguait pas : deux lots d'un même
 * projet créés le même mois sortaient sous la même référence. Le secours porte
 * désormais la version, que la branche `ref_projet` omettait entièrement.
 */
export function refDevisClient(lot, devis, project) {
  const numero = formatNumeroDevis(lot, devis)
  if (numero) return numero
  const version = String(devis?.version_number || 1).padStart(2, '0')
  if (project?.ref_projet) return `DE${project.ref_projet}-V${version}`
  const d = new Date(devis?.created_at || Date.now())
  const mois = String(d.getMonth() + 1).padStart(2, '0')
  return `DE${d.getFullYear()}${mois}-V${version}`
}
