import { NATURES } from '../../lib/tiers'

/**
 * Le payload a envoyer quand on change le tiers d'une ligne.
 *
 * La contrainte budget_reel_un_seul_tiers refuse qu'une ligne porte un
 * fournisseur ET un contact. Un payload qui pose la nouvelle valeur sans
 * vider l'autre colonne serait donc rejete par la base, avec une erreur que
 * l'ecran ne sait pas expliquer. Cette fonction ecrit TOUJOURS les deux
 * colonnes, dont une a null.
 *
 * `null` et non `undefined` : undefined disparait d'un payload JSON, la
 * colonne ne serait pas mise a jour, et l'ecran afficherait l'ancien tiers
 * apres l'avoir change.
 *
 * @param {{type?: string, id?: string|null, nature?: string}|null} choix
 * @returns {{fournisseur_id: string|null, contact_id: string|null, tiers_nature?: string}}
 */
export function payloadTiers(choix) {
  const payload = { fournisseur_id: null, contact_id: null }

  if (choix?.id) {
    if (choix.type === 'fournisseur') payload.fournisseur_id = choix.id
    else if (choix.type === 'contact') payload.contact_id = choix.id
  }

  // Une nature hors des quatre valeurs du CHECK leverait un check_violation
  // que l'ecran ne sait pas traduire : on prefere ne pas la poser du tout, le
  // trigger et le defaut de la base s'en chargeant.
  if (NATURES.includes(choix?.nature)) payload.tiers_nature = choix.nature

  return payload
}
