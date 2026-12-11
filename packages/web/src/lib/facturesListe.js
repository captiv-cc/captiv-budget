/**
 * Les derivations de la liste globale des factures (page Compta).
 *
 * Elles vivent ici et non dans la page pour deux raisons : le depot n'a pas
 * de testing-library, donc rien de ce qui reste dans un composant ne se
 * verifie autrement qu'a l'oeil ; et les trois cas qui comptent sont des
 * cas de donnees, pas de rendu.
 *
 * Le vocabulaire vient de factureStatuts, qui le tient de FacturesTab.
 * Compta s'en etait ecrit un second (en_retard, en_attente, envoyee,
 * brouillon, reglee) dont un seul mot existait en base.
 */
import { isLate } from './factureStatuts'

// Les quatre statuts de la base, plus le retard qui est derive et non stocke.
// L'ordre est celui de l'urgence : il sert au classement de la page.
/** Regroupement, pas categorie : « En attente » couvre emise + retard. */
export const ATTENTE = 'attente'

export const CATEGORIES = [
  { key: 'retard', label: 'En retard' },
  { key: 'emise', label: 'Émises' },
  { key: 'planifiee', label: 'Planifiées' },
  { key: 'reglee', label: 'Réglées' },
  { key: 'annulee', label: 'Annulées' },
]

/**
 * La categorie d'affichage d'une facture. « retard » n'est pas un statut :
 * c'est une echeance depassee sur une facture ni reglee ni annulee, exactement
 * comme le calcule l'onglet Factures d'un projet.
 */
export function categorieFacture(facture) {
  if (facture?.statut === 'annulee') return 'annulee'
  if (facture?.statut === 'reglee') return 'reglee'
  if (isLate(facture)) return 'retard'
  return facture?.statut === 'emise' ? 'emise' : 'planifiee'
}

/**
 * Le client a afficher. Une facture hors projet porte le sien par
 * factures.client_id ; une facture de projet le tient du projet. Et comme
 * client_id est en ON DELETE SET NULL, la facture survit a la suppression de
 * son client : on rend alors une chaine vide, pas une erreur.
 */
export function nomClient(facture) {
  return facture?.clients?.nom_commercial || facture?.projects?.clients?.nom_commercial || ''
}

/** Le projet a afficher, qui peut ne pas exister. */
export function libelleProjet(facture) {
  if (!facture?.project_id) return 'Hors projet'
  return facture?.projects?.title || 'Projet sans nom'
}

/**
 * Les factures d'une categorie, ou toutes.
 *
 * La tuile qui compte et le filtre qui affiche passent tous deux par ici :
 * la tuile « En attente » comptait emise + retard quand le clic filtrait sur
 * la seule emise, donc elle annonçait trois factures et en montrait une. Le
 * retard a sa propre tuile, comme dans l'onglet Factures d'un projet.
 *
 * Un filtre inconnu rend une liste vide et non la liste entiere : un ancien
 * mot de vocabulaire ne doit pas se lire comme « toutes ».
 */
export function facturesDuFiltre(factures, filtre) {
  const liste = factures || []
  if (filtre === 'all') return liste
  // « attente » n'est pas une categorie mais un regroupement : tout ce que le
  // client doit, echu ou pas. L'onglet Factures d'un projet compte ainsi, et
  // les deux ecrans doivent dire le meme chiffre sous le meme mot.
  if (filtre === ATTENTE) {
    return liste.filter((f) => ['emise', 'retard'].includes(categorieFacture(f)))
  }
  return liste.filter((f) => categorieFacture(f) === filtre)
}

/**
 * Les factures reellement facturees : parties chez le client, reglees ou pas.
 *
 * Une planifiee n'est pas partie. La compter dans « Total facturé » gonflait
 * le chiffre de factures que le client n'avait jamais reçues.
 */
export function facturesFacturees(factures) {
  return (factures || []).filter((f) => f?.statut === 'emise' || f?.statut === 'reglee')
}
