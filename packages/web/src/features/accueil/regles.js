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
 * Les deux seuls régimes qui supposent un contrat d'intermittence.
 * Un Interne, un Externe, un prestataire Technique ou une ligne de Frais
 * n'en ont pas, et compter leur `movinmotion_contrat_ok` à faux revenait
 * à réclamer un contrat à des gens qui n'en ont pas besoin.
 */
const REGIMES_INTERMITTENTS = ['Intermittent Technicien', 'Intermittent Artiste']

/** Les statuts Movinmotion à partir desquels le contrat est signé. */
const STATUTS_SIGNES = ['contrat_signe', 'paie_en_cours', 'paie_terminee']

/**
 * Les intermittents dont le contrat n'est pas signé.
 * @param {Array} membres lignes projet_membres (intermittents déjà filtrés)
 * @returns {number} des PERSONNES, pas des lignes
 */
export function compterContratsManquants(membres) {
  // Une même personne peut tenir plusieurs postes sur un projet (Samuel
  // CHIBON en tient trois sur TEST CAPTIV). Elle n'a qu'un contrat : on
  // regroupe par personne avant de juger, sinon un seul poste laissé à
  // « à intégrer » suffisait à la déclarer sans contrat alors qu'un autre
  // poste porte le contrat signé.
  const parPersonne = new Map()
  for (const m of membres || []) {
    const cle = m.contact_id || m.id
    const etat = parPersonne.get(cle) || { signe: false, exigible: false }
    // `non_applicable` est un choix explicite de l'utilisateur : on le
    // respecte, même sur un régime intermittent.
    if (m.movinmotion_statut === 'non_applicable') {
      // la ligne n'exige rien et ne prouve rien
    } else if (STATUTS_SIGNES.includes(m.movinmotion_statut) || m.movinmotion_contrat_ok) {
      etat.signe = true
    } else {
      etat.exigible = true
    }
    parPersonne.set(cle, etat)
  }
  let n = 0
  for (const etat of parPersonne.values()) if (etat.exigible && !etat.signe) n++
  return n
}

/** Des contrats d'intermittence non signés alors que le tournage approche. */
async function regleContrats(projets) {
  const out = []
  for (const p of projets) {
    const { data } = await supabase
      .from('projet_membres')
      .select('id, contact_id, movinmotion_statut, movinmotion_contrat_ok')
      .eq('project_id', p.id)
      .not('contact_id', 'is', null)
      .in('regime', REGIMES_INTERMITTENTS)
      .limit(1000)
    const n = compterContratsManquants(data)
    if (!n) continue
    const jours = Math.ceil((new Date(p.date_debut) - new Date()) / 86400000)
    out.push({
      id: `contrats-${p.id}`,
      icone: 'contrat',
      titre: `${n} intermittent${n > 1 ? 's sont' : ' est'} sans contrat signé`,
      detail: jours > 0 ? `${p.title}, tournage dans ${jours} jours` : p.title,
      lien: `/projets/${p.id}/equipe`,
      libelleLien: 'Ouvrir l’équipe',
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
