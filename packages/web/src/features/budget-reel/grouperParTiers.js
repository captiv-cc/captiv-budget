import { resolveTiers, SANS_TIERS } from '../../lib/tiers'
import { estCoutExterne } from '../../lib/budgetReelTotaux'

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
        interne: 0,
        prevu: 0,
        facture: 0,
        ecart: 0,
        statutFacture: null,
        lignes: [],
      })
    }

    const g = groupes.get(cle)
    const m = nombre(ligne?.montant_ht)
    g.total += m
    g.prevu += nombre(ligne?.prevu)
    // Une ligne estimee n'a rien de facture : la compter melangerait du prevu
    // et du reel sous un seul nombre, qui ne serait ni l'un ni l'autre.
    if (!ligne?.estime) g.facture += nombre(ligne?.facture ?? ligne?.montant_ht)

    if (!estCoutExterne(ligne?.regime)) {
      // L'interne ne sort pas de la societe, donc il n'est du a personne.
      // L'additionner au reste fabrique une dette imaginaire, et la spec le
      // chiffre : « son total du passe de 2 960,17 € a 2 160,17 € ».
      g.interne += m
    } else if (ligne?.paye) {
      g.paye += m
    } else if (!ligne?.estime) {
      // Les estimations restent hors du « reste du », comme dans l'en-tete.
      // Les y mettre faisait dire au meme ecran « Reste a regler 0,00 € » en
      // haut et « Reste du 30 334,70 € » juste en dessous. Ce qu'on devra
      // payer un jour vit dans la colonne Prevu, qui est la pour ca.
      g.reste += m
    }

    // Seules les lignes saisies : une ligne estimee n'a aucune facture
    // fournisseur a attendre, et la compter « attendue » figeait le groupe
    // sur ce statut quoi qu'on clique.
    if (!ligne?.estime) {
      g.statutFacture = statutLeMoinsAvance(g.statutFacture, ligne?.facture_fournisseur_statut)
    }
    g.lignes.push(ligne)
  }

  for (const g of groupes.values()) g.ecart = g.facture - g.prevu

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

/** Un nombre lisible, ou zero. Jamais NaN : un NaN contamine tout le total. */
function nombre(valeur) {
  const n = Number(valeur)
  return Number.isFinite(n) ? n : 0
}

// Du moins avance au plus avance. Une facture attendue sur une seule ligne
// suffit a dire que le tiers n'a pas tout envoye : annoncer « payee » parce
// que la majorite l'est cacherait ce qui reste a reclamer.
const ORDRE_STATUT = ['attendue', 'recue', 'payee']

function statutLeMoinsAvance(courant, candidat) {
  const c = ORDRE_STATUT.indexOf(candidat)
  if (c < 0) return courant
  const actuel = ORDRE_STATUT.indexOf(courant)
  if (actuel < 0) return candidat
  return actuel <= c ? courant : candidat
}

export { SANS_TIERS }
