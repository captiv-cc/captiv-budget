/**
 * Ce que l'ecran de prevision envoie a la base.
 *
 * Sorti du composant pour une raison precise : cet ecran ecrit des champs
 * qu'il ne montre pas, et la regle n'est pas la meme selon qu'on cree ou
 * qu'on modifie.
 *
 * A LA CREATION, trois champs sont poses en silence parce que deux autres
 * ecrans mentiraient sans eux : l'objet (ce que le client lit), la TVA du
 * devis, et un delai de paiement par defaut.
 *
 * A LA MODIFICATION, on n'y touche pas. Les reecrire effacait un objet
 * corrige a la main, un delai negocie a 45 jours et une TVA a 10 %, sur un
 * ecran qui ne montre aucun des trois et ou l'utilisateur ne venait souvent
 * que decaler une date.
 */
import { echeanceFacture, delaiPaiement } from '../../lib/factureStatuts'

export function payloadPrevision(saisie, contexte, existante) {
  const lotId = saisie.lotId || null
  // Le delai qui s'appliquera : celui de la facture quand elle existe, le
  // defaut quand on la cree. C'est lui qui donne l'echeance.
  const delai = existante ? delaiPaiement(existante.delai_paiement) : 30

  const payload = {
    project_id: saisie.projectId,
    lot_id: lotId,
    // Pas de lot, pas de devis : une facture hors lot ne se rattache a rien.
    devis_id: lotId ? saisie.devisId || null : null,
    type: saisie.type,
    montant_ht: Number(saisie.montantHT) || 0,
    statut: 'planifiee',
    date_emission: saisie.prevueLe || null,
    bon_commande: saisie.bonCommande || null,
    // Posee des la prevision : sans elle, la facture passee en emise par la
    // pastille n'a aucune echeance, donc n'est jamais comptee en retard.
    date_echeance:
      echeanceFacture({ date_emission: saisie.prevueLe, delai_paiement: delai }) || null,
  }

  if (!existante) {
    payload.objet = contexte.objet || null
    payload.tva_pct = Number(contexte.tvaPct) || 20
    payload.delai_paiement = 30
  }
  return payload
}
