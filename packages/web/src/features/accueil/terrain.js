/**
 * Regroupement des présences par jour, pour le bloc « Sur le terrain »
 * de l'accueil. Séparé du composant pour être testable seul.
 */

/**
 * Regroupe les présences par date.
 * @param {Array} membres lignes projet_session_membres : membre_id,
 *   presence_days, et le projet joint
 * @param {number} max nombre de jours à retenir
 */
export function grouperParJour(membres, max = 6) {
  const auj = new Date().toISOString().slice(0, 10)
  const parJour = new Map()

  for (const m of membres || []) {
    for (const d of m.presence_days || []) {
      if (!d || d < auj) continue
      if (!parJour.has(d)) parJour.set(d, { date: d, personnes: new Set(), projets: new Map() })
      const j = parJour.get(d)
      // Une personne peut tenir deux participations qui couvrent le même
      // jour : c'est une personne sur le terrain, pas deux.
      j.personnes.add(m.membre_id || m.id)
      const p = m.projects
      if (p?.id) j.projets.set(p.id, p.title)
    }
  }

  return [...parJour.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, max)
    .map((j) => ({ date: j.date, nb: j.personnes.size, projets: [...j.projets.entries()] }))
}
