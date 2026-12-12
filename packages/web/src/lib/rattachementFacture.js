// ════════════════════════════════════════════════════════════════════════════
// rattachementFacture — quel coût se rapporte à quelle facture client
// ════════════════════════════════════════════════════════════════════════════
//
// Le Desk sait ce qu'un projet a coûté, pas ce que chaque facture a coûté.
// Un acompte facturé en mars et un solde en juin se comparent au même tas de
// dépenses, donc personne ne peut dire si l'acompte couvrait les siennes.
//
// Ces règles vivent dans un module pur, partagé par la page Budget réel et la
// page Factures. C'est la seule façon d'éviter que les deux écrans divergent :
// deux implémentations du rattachement implicite donneraient deux totaux, et
// celui qui regarde ne saurait pas lequel croire.
//
// Rien ici n'écrit en base. Le rattachement implicite est une RÈGLE DE CALCUL,
// pas une écriture : tant que personne ne choisit, rien n'est posé.
// ════════════════════════════════════════════════════════════════════════════

import { TYPES } from './factureStatuts'
import { fmtEur } from './cotisations'

/** Les trois états d'une facture à laquelle on peut rattacher un coût. */
export const LIBELLE_STATUT_FACTURE = {
  planifiee: 'Prévue',
  emise: 'Émise',
  reglee: 'Réglée',
}

/**
 * Les factures auxquelles une ligne de ce lot peut se rattacher.
 *
 * Une facture annulée n'est pas une cible : elle ne sera jamais encaissée, et
 * la compter fausserait le rattachement implicite ci-dessous.
 *
 * Une ligne sans lot (un additif orphelin) se voit proposer les factures du
 * projet sans lot, que `factures.lot_id` autorise explicitement. Symétrie, et
 * pas de cul-de-sac où une ligne n'aurait aucune cible possible.
 *
 * @param {Array<{id: string, lot_id: string|null, statut: string}>} factures
 * @param {string|null} lotId
 * @returns {Array<object>}
 */
export function facturesRattachables(factures, lotId) {
  const voulu = lotId ?? null
  return (factures || []).filter((f) => (f?.lot_id ?? null) === voulu && f?.statut !== 'annulee')
}

/**
 * À quelle facture cette ligne se rapporte, et si c'est écrit ou déduit.
 *
 * Le `facture_id` écrit l'emporte toujours, MÊME quand la facture n'est plus
 * dans la liste : supprimée, annulée, ou rendue illisible par la RLS. L'écran
 * affiche alors « facture non visible », jamais un vide qui ressemblerait à
 * « Aucune » et laisserait croire que rien n'a jamais été rattaché.
 *
 * Quand rien n'est écrit et que le lot n'a qu'une seule facture rattachable,
 * la ligne lui appartient de fait : il n'y a pas d'autre réponse possible. On
 * le dit (`implicite: true`) sans l'écrire, et un clic l'écrit.
 *
 * @param {{facture_id?: string|null}|null} saisie la ligne de budget_reel
 * @param {Array<object>} facturesDuLot déjà filtrées par facturesRattachables
 * @returns {{factureId: string|null, implicite: boolean}}
 */
export function rattachementDeLaLigne(saisie, facturesDuLot) {
  // Pas de saisie, pas de coût, donc rien à rattacher. Sans ce garde, une
  // ligne vide d'un lot à facture unique affichait « seule facture du lot »,
  // ce qui laisse croire qu'une dépense existe.
  if (!saisie) return { factureId: null, implicite: false }

  const ecrit = saisie.facture_id ?? null
  if (ecrit) return { factureId: ecrit, implicite: false }

  // Les annulées sont déjà écartées par facturesRattachables, mais on les
  // écarte ici aussi : c'est une règle courte, et un appelant qui oublierait
  // le filtre rattacherait silencieusement un coût à une facture qui ne sera
  // jamais encaissée.
  const cibles = (facturesDuLot || []).filter((f) => f?.statut !== 'annulee')
  if (cibles.length === 1) return { factureId: cibles[0].id, implicite: true }

  return { factureId: null, implicite: false }
}

/**
 * Les lignes qu'un rattachement groupé peut encore toucher.
 *
 * Saisies, puisqu'une ligne sans coût n'a rien à rattacher, et non rattachées
 * EXPLICITEMENT : une ligne seulement implicite est justement celle que le
 * bouton doit pouvoir écrire.
 *
 * @param {Array<{id: string}>} lignes les lignes de devis affichées
 * @param {Record<string, object>} reelByLine les saisies, indexées par ligne
 * @param {Array<object>} _factures présentes pour la symétrie d'appel
 * @returns {Array<object>} les lignes, pas les saisies
 */
export function lignesARattacher(lignes, reelByLine, _factures) {
  const saisies = reelByLine || {}
  return (lignes || []).filter((ligne) => {
    // Un additif n'a pas d'entree dans reelByLine : son montant et son
    // rattachement sont portes par la ligne elle-meme. Il EST sa saisie.
    const saisie = ligne?.isAdditif ? ligne : saisies[ligne?.id]
    if (!saisie || saisie.montant_ht == null) return false
    return !saisie.facture_id
  })
}

/**
 * Ce qu'il faut dire a cote du nom de la facture, ou rien.
 *
 * Quatre cas, dans cet ordre de gravite :
 *
 *   facture non visible   le facture_id est pose mais la facture est
 *                         introuvable : supprimee, ou que la RLS ne rend pas
 *   facture annulee       elle existe mais ne sera jamais encaissee. La page
 *                         Factures ne la montre plus, donc ses couts sortent
 *                         du total sans redevenir « non rattaches » : sans
 *                         cette mention, l'argent parait affecte alors qu'il
 *                         ne l'est plus
 *   hors lot              elle appartient a un autre lot que la ligne. Rien
 *                         ne l'empeche, et la verite est le rattachement
 *   seule facture du lot  rien n'est ecrit, mais il n'y a qu'une reponse
 *                         possible
 *
 * L'annulee passe avant le hors lot : une facture morte est un probleme plus
 * grand que mal rangee.
 *
 * @returns {string|null}
 */
export function mentionDuRattachement({
  facture = null,
  factureId = null,
  lotDeLaLigne = null,
  implicite = false,
}) {
  const pose = factureId || facture?.id || null
  if (pose && !facture) return 'facture non visible'
  if (!facture) return null
  if (facture.statut === 'annulee') return 'facture annulée'
  if ((facture.lot_id ?? null) !== (lotDeLaLigne ?? null)) return 'hors lot'
  // Une ligne sans lot (un additif orphelin) vise les factures du projet sans
  // lot : parler « du lot » nommerait un lot qui n'existe pas.
  if (implicite) return lotDeLaLigne ? 'seule facture du lot' : 'seule facture hors lot'
  return null
}

/**
 * De quelle facture on parle : son type, puis son numero et son montant.
 *
 * Le menu affichait `numero || objet || type`. Une facture pas encore emise
 * n'a pas de numero, donc il retombait sur l'objet, qui vaut
 * « PROJET TEST-001 : Festival de test » sur TOUTES les factures du projet,
 * tronque a la largeur du menu. Trois acomptes se presentaient sous le meme
 * nom, et choisir revenait a deviner.
 *
 * Ce qui identifie vraiment une facture pour celui qui la lit, c'est son
 * type : un acompte, un solde, une globale. Le numero vient apres, et il
 * n'existe qu'une fois la facture emise. Le montant les departage quand deux
 * acomptes se suivent.
 *
 * Le vocabulaire vient de `factureStatuts.TYPES`, celui de la page Factures.
 * L'y reprendre plutot que de le redefinir est ce qui garantit que les deux
 * ecrans nomment la meme chose pareil. C'est aussi pourquoi ce module, pur
 * par ailleurs, importe un fichier qui porte des icones : une seule source
 * vaut mieux qu'une purete de facade.
 *
 * @param {{type?: string, numero?: string|null, montant_ht?: number}|null} facture
 * @returns {{titre: string, detail: string}}
 */
export function identiteFacture(facture) {
  if (!facture) return { titre: 'Facture', detail: '' }

  const titre = TYPES.find((t) => t.key === facture.type)?.label || 'Facture'

  const morceaux = []
  if (facture.numero) morceaux.push(facture.numero)
  if (facture.montant_ht != null) morceaux.push(fmtEur(Number(facture.montant_ht)))

  return { titre, detail: morceaux.join(' · ') }
}

/**
 * Le nom court d'une facture, pour la cellule refermee : son numero, et a
 * defaut son type. Jamais l'objet, qui est le meme pour tout le projet.
 *
 * @param {{type?: string, numero?: string|null}|null} facture
 * @returns {string}
 */
export function nomCourtFacture(facture) {
  if (!facture) return ''
  if (facture.numero) return facture.numero
  return TYPES.find((t) => t.key === facture.type)?.label || 'Facture'
}
