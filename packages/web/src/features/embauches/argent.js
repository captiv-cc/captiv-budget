// ════════════════════════════════════════════════════════════════════════════
// argent.js — les totaux du circuit, sans rendu
// ════════════════════════════════════════════════════════════════════════════
//
// Dans son propre fichier parce que deux endroits les lisent : le bandeau
// d'en-tête de la page Embauches et l'onglet Argent. Un fichier qui exporte
// à la fois des composants et des fonctions casse le rafraîchissement à
// chaud de Vite, d'où la séparation.
// ════════════════════════════════════════════════════════════════════════════

import {
  ETAPES_ARGENT,
  computeEmbauche,
  etatArgent,
  paramsPourConvention,
  totauxEmbauches,
} from '../../lib/embauches'

/** Le montant qui compte à cette étape du circuit. */
export function montantEtape(etape, totaux) {
  if (!etape || !totaux) return null
  if (etape.montant === 'facture') return totaux.facture
  if (etape.montant === 'aVerser') return totaux.aVerser
  if (etape.montant === 'cotisations') return totaux.cotisations
  return null
}

/** Totaux par dossier, à partir de ce que `fetchArgent` a servi. */
export function calculerArgent(donnees = [], paramsParConvention = null) {
  return donnees.map(({ dossier, embauches }) => ({
    dossier,
    totaux: totauxEmbauches(
      (embauches || []).map((e) =>
        computeEmbauche({
          embauche: e,
          jours: e.jours,
          majorations: e.majorations,
          frais: e.frais,
          dossier,
          params: paramsPourConvention(paramsParConvention, dossier?.convention),
          cout: e.cout,
        }),
      ),
    ),
  }))
}

/**
 * Regroupe les dossiers par étape qui attend, dans l'ordre du circuit.
 * `total` vaut null si un dossier du groupe n'a pas servi son montant : un
 * total partiel tromperait plus qu'une absence.
 */
export function grouperParEtape(calcules = []) {
  return ETAPES_ARGENT.map((etape) => {
    const lignes = calcules.filter((c) => etatArgent(c.dossier).etape?.key === etape.key)
    let total = 0
    let complet = lignes.length > 0
    for (const l of lignes) {
      const m = montantEtape(etape, l.totaux)
      if (m == null) complet = false
      else total += m
    }
    return { etape, lignes, total: complet ? Math.round(total * 100) / 100 : null }
  }).filter((g) => g.lignes.length > 0)
}
