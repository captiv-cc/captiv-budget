import { supabase } from '../../lib/supabase'
import { joursARisque, jourLong } from '../../lib/meteo'
import { infosManquantes } from '../../lib/embauches'
import { joursAVenir } from './tournage'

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

/**
 * Les projets en cours qui tournent dans les trois semaines, avec leur lieu.
 *
 * Les jours viennent de `projects.metadata.periodes.tournage`, que la fiche
 * projet possède. `projects.date_debut`, que cette fonction lisait, est vide
 * sur la plupart des projets : aucun de ceux de Hugo n'était retenu, donc ni
 * la météo ni l'hébergement n'avaient quoi que ce soit à dire.
 *
 * `debut` et `fin` sont les bornes des jours de tournage À VENIR, et non la
 * période entière : une météo sur un jour déjà passé n'intéresse personne.
 */
async function projetsProches(orgId) {
  const { data } = await supabase
    .from('projects')
    .select('id, title, status, metadata, lat, lon, lieu_text')
    .eq('org_id', orgId)
    .eq('status', 'en_cours')
    .limit(200)

  const limite = dansNJours(JOURS_PROCHES)
  return (data || [])
    .map((p) => {
      const jours = joursAVenir(p)
      return { ...p, jours, date_debut: jours[0] || null, date_fin: jours[jours.length - 1] || null }
    })
    .filter((p) => p.date_debut && p.date_debut <= limite)
    .sort((a, b) => a.date_debut.localeCompare(b.date_debut))
    .slice(0, 10)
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
 * L'état d'un dossier d'embauche : ce qui reste à traiter.
 *
 * La source est `embauches`, le module qui suit réellement les contrats, et
 * les trois conditions sont celles d'ATraiter.jsx, pour que l'accueil et
 * l'écran Embauches donnent le même compte et emploient les mêmes mots :
 *
 *   infos manquantes = infosManquantes(e).length > 0
 *   contrat à faire  = !contrat_fait
 *   à faire signer   = contrat_fait && !contrat_signe
 *
 * @param {Array} embauches lignes `embauches`, contact joint
 */
export function etatDossier(embauches) {
  let infos = 0
  let aFaire = 0
  let aSigner = 0
  for (const e of embauches || []) {
    if (infosManquantes(e).length) infos++
    if (!e.contrat_fait) aFaire++
    else if (!e.contrat_signe) aSigner++
  }
  return { infos, aFaire, aSigner, contrats: aFaire + aSigner }
}

/**
 * Les dossiers d'embauche en cours dont il reste quelque chose à traiter.
 *
 * La règle partait des projets, et n'en retenait que ceux portant une
 * `date_debut` dans les trois semaines. Or les projets de Hugo n'en ont pas :
 * les dates de tournage vivent dans le dossier d'embauche et dans
 * `embauche_jours`. Résultat, SHARKNINJA affichait « 0/7 signés » sans que
 * l'accueil n'en dise un mot. On part donc du dossier, qui porte ses dates,
 * son statut et son projet.
 *
 * @param {string} orgId
 * @param {boolean} estAdmin la vue d'ensemble /embauches lui est réservée,
 *   donc un dossier sans projet n'est signalé qu'à lui.
 */
async function regleEmbauches(orgId, estAdmin) {
  const { data: dossiers } = await supabase
    .from('embauche_dossiers')
    .select('id, nom, project_id, date_debut, date_fin')
    .eq('org_id', orgId)
    .eq('statut', 'en_cours')
    .order('date_debut', { ascending: false, nullsFirst: false })
    .limit(10)

  const out = []
  for (const d of dossiers || []) {
    if (!d.project_id && !estAdmin) continue
    const { data: embauches } = await supabase
      .from('embauches')
      .select(
        // contact_id, nom et prenom sont indispensables : sans eux
        // estAPourvoir() tient toute embauche pour un poste à pourvoir, et
        // infosManquantes() renvoie alors toujours une liste vide.
        'id, contact_id, nom, prenom, email, contrat_fait, contrat_signe, contact:contacts(id, email, date_naissance, address, adresse, ville)',
      )
      .eq('dossier_id', d.id)
      .limit(1000)
    const { infos, aFaire, aSigner, contrats } = etatDossier(embauches)
    if (!contrats && !infos) continue

    // On dit le partage quand il y a les deux : « 7 contrats » ne dit pas
    // s'il faut les rédiger ou les relancer, et ce n'est pas le même geste.
    const partage =
      aFaire && aSigner
        ? `${aFaire} à rédiger, ${aSigner} à faire signer`
        : aFaire
          ? 'à rédiger'
          : 'en attente de signature'
    const manques = infos
      ? `${infos} fiche${infos > 1 ? 's' : ''} incomplète${infos > 1 ? 's' : ''}`
      : ''

    const titre = contrats
      ? `${contrats} contrat${contrats > 1 ? 's ne sont pas signés' : ' n’est pas signé'}`
      : `${infos} fiche${infos > 1 ? 's d’embauche sont incomplètes' : ' d’embauche est incomplète'}`
    const detail = contrats ? [d.nom, partage, manques].filter(Boolean).join(', ') : d.nom

    const jours = d.date_debut ? Math.ceil((new Date(d.date_debut) - new Date()) / 86400000) : null

    out.push({
      id: `embauches-${d.id}`,
      icone: 'contrat',
      titre,
      detail,
      lien: d.project_id ? `/projets/${d.project_id}/embauches` : '/embauches',
      libelleLien: 'Ouvrir les embauches',
      ton: jours != null && jours <= 7 ? 'red' : 'neutre',
    })
    // Deux dossiers au plus. Le bloc n'affiche que cinq suggestions, et une
    // organisation qui mène dix dossiers de front les remplirait toutes,
    // évinçant la météo, l'hébergement et les livrables.
    if (out.length === 2) break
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
export async function chargerSuggestions(orgId, { estAdmin = false } = {}) {
  if (!orgId) return []
  try {
    const projets = await projetsProches(orgId)
    const lots = await Promise.all([
      regleMeteo(projets),
      regleEmbauches(orgId, estAdmin),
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
