import { supabase } from '../../lib/supabase'
import { joursARisque, jourLong } from '../../lib/meteo'

/**
 * Les règles qui alimentent le bloc « Aujourd'hui » de l'accueil.
 *
 * Elles sont volontairement écrites à la main pour l'instant. À l'étape 3 du
 * chantier IA, c'est l'agent qui les produira, avec la même forme de sortie :
 * le dessin du bloc n'aura pas à changer.
 *
 * Règle de discrétion, décidée avec Hugo : l'accueil s'ouvre en réunion, à
 * côté d'un client ou d'un prestataire. AUCUNE suggestion ne parle d'argent,
 * de marge, de facture ni de tarif. L'opérationnel oui, le commercial non.
 * Tout cela vit dans /compta et /dashboard, déjà réservés aux rôles finance.
 *
 * Chaque règle renvoie zéro, une ou plusieurs suggestions de la forme :
 *   { id, icone, titre, detail, lien, libelleLien, ton }
 * et ne doit jamais lever : une suggestion absente vaut mieux qu'un accueil
 * en erreur.
 */

const JOURS_PROCHES = 21

function dansNJours(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

function aujourdhui() {
  return new Date().toISOString().slice(0, 10)
}

/** Les projets en cours dont le tournage approche, avec leur lieu. */
async function projetsProches(orgId) {
  const { data } = await supabase
    .from('projects')
    .select('id, title, status, date_debut, date_fin, lat, lon, lieu_text')
    .eq('org_id', orgId)
    .eq('status', 'en_cours')
    .not('date_debut', 'is', null)
    .lte('date_debut', dansNJours(JOURS_PROCHES))
    .order('date_debut', { ascending: true })
    .limit(10)
  return data || []
}

/** Pluie ou rafales sur les jours de tournage. */
async function regleMeteo(projets) {
  const out = []
  for (const p of projets) {
    if (p.lat == null || p.lon == null) continue
    const jours = await joursARisque({
      lat: p.lat,
      lon: p.lon,
      debut: p.date_debut,
      fin: p.date_fin,
    })
    if (!jours.length) continue
    const j = jours[0]
    out.push({
      id: `meteo-${p.id}`,
      icone: 'meteo',
      titre: `${j.motif} ${jourLong(j.date)}${p.lieu_text ? ` sur ${p.lieu_text}` : ''}`,
      detail:
        jours.length > 1
          ? `${jours.length} jours de tournage concernés`
          : `${Math.round(j.pluie)} mm, rafales à ${Math.round(j.vent)} km/h`,
      lien: `/projets/${p.id}/deroule`,
      libelleLien: 'Voir le déroulé',
      ton: 'orange',
    })
  }
  return out
}

/** Des contrats qui ne sont pas signés alors que le tournage approche. */
async function regleContrats(projets) {
  const out = []
  for (const p of projets) {
    const { count } = await supabase
      .from('projet_membres')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', p.id)
      .not('contact_id', 'is', null)
      .or('movinmotion_contrat_ok.is.null,movinmotion_contrat_ok.eq.false')
    if (!count) continue
    const jours = Math.ceil((new Date(p.date_debut) - new Date()) / 86400000)
    out.push({
      id: `contrats-${p.id}`,
      icone: 'contrat',
      titre: `${count} contrat${count > 1 ? 's ne sont pas signés' : ' n’est pas signé'}`,
      detail: jours > 0 ? `${p.title}, tournage dans ${jours} jours` : p.title,
      lien: `/projets/${p.id}/equipe`,
      libelleLien: 'Ouvrir l’équipe',
      ton: jours <= 7 ? 'red' : 'neutre',
    })
  }
  return out
}

/** Des personnes présentes plusieurs jours, sans hébergement renseigné. */
async function regleHebergement(projets) {
  const out = []
  for (const p of projets) {
    const { data } = await supabase
      .from('projet_membres')
      .select('id, presence_days, hebergement')
      .eq('project_id', p.id)
      .not('contact_id', 'is', null)
    const sans = (data || []).filter(
      (m) =>
        Array.isArray(m.presence_days) &&
        m.presence_days.length > 1 &&
        !String(m.hebergement || '').trim()
    )
    if (!sans.length) continue
    out.push({
      id: `hebergement-${p.id}`,
      icone: 'hebergement',
      titre: `${sans.length} personne${sans.length > 1 ? 's sont' : ' est'} sans hébergement`,
      detail: `${p.title}, plusieurs nuits sur place`,
      lien: `/projets/${p.id}/logistique`,
      libelleLien: 'Ouvrir la logistique',
      ton: 'neutre',
    })
  }
  return out
}

/** Des livrables dont la date est passée. */
async function regleLivrables(orgId) {
  // `count: 'exact'` et non data.length : la requête est plafonnée pour ne
  // ramener que le plus ancien, et compter la liste annonçait « 5 livrables
  // en retard » là où il y en avait 28, en contradiction avec le compteur
  // affiché juste en dessous.
  const { data, count } = await supabase
    .from('livrables')
    .select('id, nom, date_livraison, project_id, projects!inner(id, title, org_id)', {
      count: 'exact',
    })
    .eq('projects.org_id', orgId)
    .is('deleted_at', null)
    .not('statut', 'in', '("livre","archive")')
    .not('date_livraison', 'is', null)
    .lt('date_livraison', aujourdhui())
    .order('date_livraison', { ascending: true })
    .limit(1)
  if (!data?.length) return []
  const p = data[0]
  const n = count ?? data.length
  return [
    {
      id: 'livrables-retard',
      icone: 'livrable',
      titre: `${n} livrable${n > 1 ? 's ont' : ' a'} dépassé la date prévue`,
      detail: `le plus ancien : ${p.nom}`,
      lien: `/projets/${p.project_id}/livrables`,
      libelleLien: 'Ouvrir',
      ton: 'red',
    },
  ]
}

/** Toutes les suggestions, les plus urgentes d'abord. */
export async function chargerSuggestions(orgId) {
  if (!orgId) return []
  try {
    const projets = await projetsProches(orgId)
    const lots = await Promise.all([
      regleMeteo(projets),
      regleContrats(projets),
      regleHebergement(projets),
      regleLivrables(orgId),
    ])
    const ordre = { red: 0, orange: 1, neutre: 2 }
    return lots
      .flat()
      .sort((a, b) => (ordre[a.ton] ?? 9) - (ordre[b.ton] ?? 9))
      .slice(0, 5)
  } catch {
    return []
  }
}
