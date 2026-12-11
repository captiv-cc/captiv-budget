/**
 * Regroupement des présences par jour, pour le bloc « Sur le terrain »
 * de l'accueil. Séparé du composant pour être testable seul.
 */

/**
 * Regroupe les présences par date.
 * @param {Array} membres lignes projet_membres avec presence_days et projects
 * @param {number} max nombre de jours à retenir
 */
export function grouperParJour(membres, max = 6) {
  const auj = new Date().toISOString().slice(0, 10)
  const parJour = new Map()

  for (const m of membres || []) {
    for (const d of m.presence_days || []) {
      if (!d || d < auj) continue
      if (!parJour.has(d)) parJour.set(d, { date: d, nb: 0, projets: new Map() })
      const j = parJour.get(d)
      j.nb += 1
      const p = m.projects
      if (p?.id) j.projets.set(p.id, p.title)
    }
  }

  return [...parJour.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, max)
    .map((j) => ({ ...j, projets: [...j.projets.entries()] }))
}
