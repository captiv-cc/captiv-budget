/**
 * Météo des jours de tournage, par Open-Meteo.
 *
 * Pourquoi dans le Desk : pour une captation en extérieur, la météo n'est pas
 * une curiosité, c'est une donnée de production. Du vent sur une grue, de la
 * pluie sur un plan de tournage, et le déroulé change.
 *
 * Pourquoi Open-Meteo : gratuit, sans compte ni clé, sans quota à surveiller.
 *
 * Ce qui sort du Desk : les coordonnées du lieu et les dates du projet, rien
 * d'autre. Ni le nom du projet, ni celui du client, ni aucune personne.
 *
 * `projects` porte déjà lat, lon, date_debut et date_fin : il n'y a rien à
 * saisir pour que ça marche.
 */

const BASE = 'https://api.open-meteo.com/v1/forecast'

// Au-delà de ces valeurs, on considère que le jour mérite d'être signalé.
const PLUIE_MM = 2 // millimètres cumulés sur la journée
const VENT_KMH = 40 // rafales, en km/h

function aAAAAMMJJ(d) {
  return new Date(d).toISOString().slice(0, 10)
}

/**
 * Renvoie les jours à risque entre deux dates, ou [] si rien à signaler.
 * Ne lève jamais : la météo est un confort, elle ne doit pas casser l'accueil.
 */
export async function joursARisque({ lat, lon, debut, fin }) {
  if (lat == null || lon == null || !debut) return []

  // Open-Meteo ne prévoit que seize jours. Au-delà, on ne demande rien plutôt
  // que de présenter une prévision qui n'en est pas une.
  const auPlusTard = new Date()
  auPlusTard.setDate(auPlusTard.getDate() + 16)
  const dDebut = new Date(debut)
  if (dDebut > auPlusTard) return []

  const dFin = new Date(fin || debut)
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    daily: 'precipitation_sum,wind_gusts_10m_max',
    start_date: aAAAAMMJJ(dDebut < new Date() ? new Date() : dDebut),
    end_date: aAAAAMMJJ(dFin > auPlusTard ? auPlusTard : dFin),
    timezone: 'Europe/Paris',
  })

  try {
    const r = await fetch(`${BASE}?${params}`)
    if (!r.ok) return []
    const j = await r.json()
    const dates = j?.daily?.time || []
    const pluies = j?.daily?.precipitation_sum || []
    const vents = j?.daily?.wind_gusts_10m_max || []

    return dates
      .map((date, i) => ({ date, pluie: pluies[i] ?? 0, vent: vents[i] ?? 0 }))
      .filter((d) => d.pluie >= PLUIE_MM || d.vent >= VENT_KMH)
      .map((d) => ({
        ...d,
        // Le participe s'accorde : « Pluie annoncée », mais « Pluie et
        // rafales annoncées ».
        motif: d.pluie >= PLUIE_MM && d.vent >= VENT_KMH
          ? 'Pluie et rafales annoncées'
          : d.pluie >= PLUIE_MM
            ? 'Pluie annoncée'
            : 'Rafales annoncées',
      }))
  } catch {
    return []
  }
}

/** « mercredi 17 » */
export function jourLong(date) {
  return new Date(date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' })
}
