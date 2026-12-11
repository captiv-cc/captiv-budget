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

/**
 * Les contrats qui restent à faire ou à faire signer.
 *
 * La source est `embauches`, le module qui suit réellement les contrats, et
 * non `projet_membres`. La première version lisait
 * `projet_membres.movinmotion_statut` et son régime : sur les vraies données
 * de Hugo, où le régime est rarement renseigné, elle annonçait « 1
 * intermittent » pendant que l'écran Embauches affichait « 0/7 signés,
 * 6 contrats à faire, 1 à faire signer ». Elle lisait une table où
 * l'information n'est pas tenue.
 *
 * Les deux conditions sont celles d'ATraiter.jsx, pour que l'accueil et
 * l'écran Embauches emploient les mêmes mots et donnent le même compte :
 *   contrat à faire    = !contrat_fait
 *   à faire signer     = contrat_fait && !contrat_signe
 *
 * @param {Array} embauches lignes `embauches`
 */
export function compterContrats(embauches) {
  let aFaire = 0
  let aSigner = 0
  for (const e of embauches || []) {
    if (!e.contrat_fait) aFaire++
    else if (!e.contrat_signe) aSigner++
  }
  return { aFaire, aSigner, total: aFaire + aSigner }
}

/** Des contrats d'embauche non signés alors que le tournage approche. */
async function regleContrats(projets) {
  const out = []
  for (const p of projets) {
    // Un dossier d'embauche porte le project_id ; une embauche n'a pas de
    // lien direct vers le projet, d'où la jointure.
    const { data } = await supabase
      .from('embauches')
      .select('id, contrat_fait, contrat_signe, embauche_dossiers!inner(project_id)')
      .eq('embauche_dossiers.project_id', p.id)
      .limit(1000)
    const { aFaire, aSigner, total } = compterContrats(data)
    if (!total) continue
    const jours = Math.ceil((new Date(p.date_debut) - new Date()) / 86400000)
    // On dit le partage quand il y a les deux : « 7 contrats » ne dit pas
    // s'il faut les rédiger ou les relancer, et ce n'est pas le même geste.
    const partage =
      aFaire && aSigner
        ? `${aFaire} à faire, ${aSigner} à faire signer`
        : aFaire
          ? 'à rédiger'
          : 'en attente de signature'
    out.push({
      id: `contrats-${p.id}`,
      icone: 'contrat',
      titre: `${total} contrat${total > 1 ? 's ne sont pas signés' : ' n’est pas signé'}`,
      detail:
        jours > 0
          ? `${p.title}, ${partage}, tournage dans ${jours} jours`
          : `${p.title}, ${partage}`,
      lien: `/projets/${p.id}/embauches`,
      libelleLien: 'Ouvrir les embauches',
      ton: jours <= 7 ? 'red' : 'neutre',
    })
  }
  return out
}

/**
 * Combien de nuits une suite de jours de présence suppose.
 * Deux jours qui se suivent font une nuit. 07, 08, puis 11, 12, 13 font
 * trois nuits et non quatre : ce sont deux séjours distincts.
 * @param {string[]} jours dates ISO, dans n'importe quel ordre
 */
export function compterNuits(jours) {
  const tries = [...new Set(jours || [])].sort()
  let n = 0
  for (let i = 1; i < tries.length; i++) {
    const veille = new Date(`${tries[i - 1]}T12:00:00`)
    veille.setDate(veille.getDate() + 1)
    if (veille.toISOString().slice(0, 10) === tries[i]) n++
  }
  return n
}

/**
 * Les personnes qui dorment sur place sans hébergement attribué.
 * @param {Array} participations lignes projet_session_membres
 * @param {Set} avecHebergement membre_id présents dans le rooming
 */
export function compterSansHebergement(participations, avecHebergement) {
  const joursParMembre = new Map()
  for (const part of participations || []) {
    const liste = joursParMembre.get(part.membre_id) || []
    joursParMembre.set(part.membre_id, liste.concat(part.presence_days || []))
  }
  let n = 0
  for (const [membreId, jours] of joursParMembre) {
    if (avecHebergement.has(membreId)) continue
    if (compterNuits(jours) >= 1) n++
  }
  return n
}

/** Des personnes qui dorment sur place sans hébergement attribué. */
async function regleHebergement(projets) {
  const out = []
  for (const p of projets) {
    // Les présences viennent de projet_session_membres, la source que lit
    // la page Logistique. projet_membres.presence_days n'en est qu'un
    // miroir : le lire donnait « 5 personnes sans hébergement » sur un
    // projet dont la logistique affiche « Aucune présence planifiée ».
    const [{ data: parts }, { data: rooming }] = await Promise.all([
      supabase
        .from('projet_session_membres')
        .select('membre_id, presence_days')
        .eq('project_id', p.id)
        .limit(1000),
      supabase
        .from('projet_logistique_hebergement_membres')
        .select('membre_id')
        .eq('project_id', p.id)
        .limit(1000),
    ])
    if (!parts?.length) continue
    // Et l'hébergement attribué se lit dans le rooming, pas dans le champ
    // texte projet_membres.hebergement, qui précède la logistique V1.
    const avec = new Set((rooming || []).map((r) => r.membre_id))
    const n = compterSansHebergement(parts, avec)
    if (!n) continue
    out.push({
      id: `hebergement-${p.id}`,
      icone: 'hebergement',
      titre: `${n} personne${n > 1 ? 's dorment' : ' dort'} sur place sans hébergement`,
      detail: p.title,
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
