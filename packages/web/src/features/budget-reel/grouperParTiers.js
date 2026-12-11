import { resolveTiers, SANS_TIERS } from '../../lib/tiers'

/**
 * Regrouper des lignes de budget reel par tiers.
 *
 * Le budget reel est organise par bloc de devis, ce qui repond a « est-ce que
 * je tiens mon previsionnel ». Cette vue repond a l'autre question : qui
 * j'ai paye, et combien je lui dois. Une societe facture cinq lignes en une
 * fois, meme si le devis les range dans cinq blocs.
 *
 * AUCUNE LIGNE NE SE PERD. Celles qui n'ont personne en face se rangent sous
 * « Sans tiers », qui ferme la liste. L'ancien recap les sautait, d'ou
 * 2 990,17 € dans l'en-tete en face de 2 960,17 € juste en dessous.
 *
 * @param {Array} lignes    des lignes de budget_reel
 * @param {object} contexte { membreByLine, fournisseurById, contactById, devisLineById }
 * @returns {Array<{cle, type, id, nom, nature, total, paye, reste, lignes}>}
 */
export function grouperParTiers(lignes, contexte) {
  const groupes = new Map()

  for (const ligne of lignes || []) {
    const tiers = resolveTiers(ligne, contexte)
    // Le type entre dans la cle : fournisseurs et contacts vivent dans deux
    // tables, donc dans deux espaces d'uuid, et rien n'interdit la collision.
    // Le nom n'y entre pas : deux societes homonymes restent deux societes.
    const cle = `${tiers.type}:${tiers.id || 'aucun'}`

    if (!groupes.has(cle)) {
      groupes.set(cle, {
        cle,
        type: tiers.type,
        id: tiers.id,
        nom: tiers.nom,
        // Sans personne en face, il n'y a pas de nature de tiers. Le groupe
        // prenait celle de sa PREMIERE ligne, et « Sans tiers » se voyait
        // affuble du badge « Société » parce qu'une location de materiel
        // ouvrait la liste.
        nature: tiers.type === 'sans_tiers' ? 'sans_tiers' : tiers.nature,
        total: 0,
        paye: 0,
        reste: 0,
        lignes: [],
      })
    }

    const g = groupes.get(cle)
    const n = Number(ligne?.montant_ht)
    const m = Number.isFinite(n) ? n : 0
    g.total += m
    if (ligne?.paye) g.paye += m
    else g.reste += m
    g.lignes.push(ligne)
  }

  // Les plus gros d'abord : c'est la ou l'argent se joue. « Sans tiers »
  // ferme la liste quel que soit son montant, parce que ce n'est pas un
  // tiers et qu'il n'a pas a occuper la premiere ligne de l'ecran.
  return [...groupes.values()].sort((a, b) => {
    const aSans = a.type === 'sans_tiers'
    const bSans = b.type === 'sans_tiers'
    if (aSans !== bSans) return aSans ? 1 : -1
    return b.total - a.total
  })
}

export { SANS_TIERS }
