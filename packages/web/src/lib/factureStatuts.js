/**
 * Le vocabulaire des factures, partage entre l'onglet d'un projet et la
 * page Compta globale.
 *
 * Il vivait dans FacturesTab.jsx, et Compta.jsx s'en etait ecrit un second,
 * desaccorde de la base : il filtrait sur en_retard, en_attente, envoyee,
 * brouillon et reglee quand la base n'accepte que planifiee, emise, reglee
 * et annulee. Un seul mot commun sur cinq, donc des compteurs a zero et des
 * factures absentes de la liste.
 *
 * Deplace ici sans changer une ligne de comportement.
 */
import { CalendarClock, Send, CheckCircle2, Ban } from 'lucide-react'

// ─── Constantes ───────────────────────────────────────────────────────────────
export const TYPES = [
  { key: 'acompte', label: 'Acompte', color: 'blue' },
  { key: 'acompte_intermediaire', label: 'Acompte intermédiaire', color: 'blue' },
  { key: 'solde', label: 'Solde', color: 'green' },
  { key: 'globale', label: 'Facture globale', color: 'purple' },
]

// 4 statuts : planifiee → emise → reglee | annulee
// "en_retard" est DÉRIVÉ (date_echeance < today && statut === 'emise'), non stocké
export const STATUTS = [
  {
    key: 'planifiee',
    label: 'Planifiée',
    icon: CalendarClock,
    color: 'var(--txt-3)',
    bg: 'var(--bg-elev)',
  },
  {
    key: 'emise',
    label: 'Émise',
    icon: Send,
    color: 'var(--blue)',
    bg: 'var(--blue-bg)',
  },
  {
    key: 'reglee',
    label: 'Réglée',
    icon: CheckCircle2,
    color: 'var(--green)',
    bg: 'var(--green-bg)',
  },
  {
    key: 'annulee',
    label: 'Annulée',
    icon: Ban,
    color: 'var(--txt-3)',
    bg: 'var(--bg-elev)',
  },
]

export const TYPE_COLORS = {
  blue:   { bg: 'var(--blue-bg)',   txt: 'var(--blue)' },
  green:  { bg: 'var(--green-bg)',  txt: 'var(--green)' },
  purple: { bg: 'var(--purple-bg)', txt: 'var(--purple)' },
}


export function statutMeta(key) {
  return STATUTS.find((s) => s.key === key) || STATUTS[0]
}

export function typeMeta(key) {
  return TYPES.find((t) => t.key === key) || TYPES[0]
}

// Formater une date ISO en DD/MM/YYYY
export function fmtDate(d) {
  if (!d) return ''
  const [y, m, day] = d.split('-')
  return `${day}/${m}/${y}`
}

/**
 * L'echeance : la date de depart plus le delai de paiement.
 *
 * Un delai de ZERO veut dire comptant, et donne une echeance au jour meme.
 * Le test de veracite d'avant le confondait avec un delai absent et rendait
 * `null`, donc une facture payable comptant n'avait pas d'echeance.
 */
export function dateEcheance(dateEnvoi, delai) {
  if (!dateEnvoi) return null
  if (delai === null || delai === undefined || delai === '') return null
  const n = Number(delai)
  if (!Number.isFinite(n)) return null
  const d = new Date(dateEnvoi)
  d.setDate(d.getDate() + n)
  return d.toISOString().split('T')[0]
}

// Aujourd'hui en YYYY-MM-DD
export const today = () => new Date().toISOString().split('T')[0]

/**
 * Vrai quand le client est en retard de payer : la facture est partie et son
 * echeance est passee.
 *
 * Une planifiee n'est pas partie, donc le client ne peut pas etre en retard
 * de la payer. C'est nous qui sommes en retard de l'envoyer, ce qui est une
 * autre affaire et ne se compte pas dans « En retard ». La fonction disait
 * l'inverse de son propre commentaire, et les deux ecrans n'affichaient donc
 * pas le meme chiffre sur une planifiee a l'echeance posee.
 */
export function isLate(facture) {
  if (facture?.statut !== 'emise') return false
  const ech = echeanceFacture(facture)
  if (!ech) return false
  return new Date(ech) < new Date(today())
}

// Clé de tri : 0=retard, 1=urgent(<7j), 2=émise normale, 3=planifiée, 9=réglée/annulée
export function sortKey(facture) {
  if (facture.statut === 'reglee' || facture.statut === 'annulee') return 9
  if (isLate(facture)) return 0
  const ech = facture.date_echeance || dateEcheance(facture.date_envoi, facture.delai_paiement)
  if (facture.statut === 'planifiee') return 3
  if (!ech) return 2
  const diff = (new Date(ech) - new Date(today())) / (1000 * 60 * 60 * 24)
  if (diff <= 7) return 1
  return 2
}

/**
 * Le delai de paiement, en distinguant « zero » de « rien ».
 *
 * `Number(v) || 30` traitait les deux pareil : un paiement comptant,
 * negocie a zero jour, repartait a 30 en base pendant que l'ecran affichait
 * une echeance au jour meme. Deux colonnes qui se contredisent.
 */
export function delaiPaiement(valeur) {
  if (valeur === '' || valeur === null || valeur === undefined) return 30
  const n = Number(valeur)
  return Number.isFinite(n) ? n : 30
}

/**
 * L'echeance d'une facture : la seule reponse, pour tous les ecrans.
 *
 * Elle partait de `date_emission` a l'affichage et de `date_envoi` au
 * moment d'enregistrer. Or `date_envoi` ne se saisit plus nulle part depuis
 * la refonte : une facture emise depuis l'ecran 2, ou une prevision passee
 * en emise par la pastille, n'avait donc NI date_envoi NI date_echeance.
 * `isLate` exigeant l'une des deux, ces factures ne pouvaient jamais etre
 * comptees en retard, et la colonne Echeance restait vide. Le suivi des
 * retards, raison d'etre de la page Comptabilite, s'eteignait en silence.
 *
 * Une facture est due N jours apres son EMISSION. `date_envoi` ne sert plus
 * que de rattrapage pour les lignes que la production porte deja.
 */
export function echeanceFacture(facture) {
  if (!facture) return null
  if (facture.date_echeance) return facture.date_echeance
  const depart = facture.date_emission || facture.date_envoi
  return dateEcheance(depart, facture.delai_paiement)
}
