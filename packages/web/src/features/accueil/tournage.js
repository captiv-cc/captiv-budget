/**
 * Les jours de tournage, pour l'accueil.
 *
 * La vérité est dans `projects.metadata.periodes.tournage.ranges`, que la
 * fiche projet possède et propage ensuite au planning sous forme d'events
 * en lecture seule. `extractPeriodes` sait aussi relire les anciennes
 * chaînes libres, donc on passe toujours par lui.
 *
 * Ce n'est PAS `projects.date_debut`, que l'accueil lisait jusqu'ici et qui
 * est vide sur la plupart des projets : NICOLLIN affichait « TOURNAGE ·
 * 2 jours · 09/12 16/12 » sur sa fiche pendant que l'accueil annonçait
 * « aucune date posée ».
 */
import { extractPeriodes, expandDays } from '../../lib/projectPeriodes'

/** Aujourd'hui, en ISO court. */
function aujourdhui() {
  return new Date().toISOString().slice(0, 10)
}

/**
 * Les jours de tournage à venir d'un projet, aujourd'hui compris.
 * @param {object} projet projects, avec `metadata`
 * @returns {string[]} dates ISO triées
 */
export function joursAVenir(projet) {
  const periodes = extractPeriodes(projet?.metadata)
  const auj = aujourdhui()
  return expandDays(periodes.tournage).filter((d) => d >= auj)
}

/**
 * Le prochain jour de tournage, tous projets confondus.
 * @param {Array} projets
 * @returns {string|null}
 */
export function prochainTournage(projets) {
  let min = null
  for (const p of projets || []) {
    const j = joursAVenir(p)[0]
    if (j && (!min || j < min)) min = j
  }
  return min
}

/**
 * Les prochains jours de tournage, regroupés par date.
 *
 * Le nombre de personnes vient des participations de session, la source que
 * lit la Logistique. Quand le projet n'a pas encore de session, le jour est
 * tout de même listé, sans effectif : la date est connue, pas l'équipe.
 *
 * @param {Array} projets projects avec id, title, metadata
 * @param {Array} presences lignes projet_session_membres (membre_id,
 *   presence_days, project_id)
 * @param {number} max nombre de jours à retenir
 */
export function joursDeTournage(projets, presences, max = 6) {
  // Qui est présent, par projet et par jour.
  const parProjetJour = new Map()
  for (const part of presences || []) {
    for (const d of part.presence_days || []) {
      const cle = `${part.project_id}|${d}`
      const set = parProjetJour.get(cle) || new Set()
      // Une personne peut tenir deux participations qui couvrent le même
      // jour : c'est une personne sur le terrain, pas deux.
      set.add(part.membre_id)
      parProjetJour.set(cle, set)
    }
  }

  const parJour = new Map()
  for (const p of projets || []) {
    for (const d of joursAVenir(p)) {
      if (!parJour.has(d)) parJour.set(d, { date: d, nb: 0, projets: [] })
      const j = parJour.get(d)
      j.projets.push([p.id, p.title])
      j.nb += parProjetJour.get(`${p.id}|${d}`)?.size || 0
    }
  }

  return [...parJour.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, max)
}
