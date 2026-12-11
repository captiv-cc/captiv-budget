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
