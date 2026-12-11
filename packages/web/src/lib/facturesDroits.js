/**
 * Qui a le droit de facturer hors projet.
 *
 * Decision de Hugo du 11/12/2026 : une facture hors projet n'est rattachee a
 * aucune equipe, donc aucune equipe n'a de raison de la voir. Ni charge de
 * production, ni coordinateur. La RLS l'applique (factures_scoped_write, la
 * branche sans projet), et cette fonction evite de proposer a l'ecran ce que
 * la base refusera sans erreur lisible.
 *
 * La page /compta est pourtant ouverte aux roles finance, admin ET charge de
 * production : les deux droits ne se recouvrent pas.
 */
export function peutCreerHorsProjet(role) {
  return role === 'admin'
}
