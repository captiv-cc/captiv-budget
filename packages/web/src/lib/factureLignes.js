/**
 * factureLignes — les lignes d'une facture, derivees du devis fige du lot.
 *
 * Deux formes, et une seule des deux porte le detail :
 *
 *   - Facture globale : un bloc de categorie du devis devient une ligne, et
 *     les lignes du bloc deviennent sa description. C'est le format des
 *     factures que Hugo emet deja. La somme des lignes egale le total du
 *     devis fige, et `ecartLignes` le verifie avant toute copie vers Qonto.
 *   - Acompte, acompte intermediaire, solde : une seule ligne, dont le
 *     montant est celui de la facture. Decision de Hugo du 11/12/2026. Des
 *     lignes qui totaliseraient 100 % du devis sur une facture qui en annonce
 *     30 feraient un ecran a deux totaux contradictoires.
 *
 * `exigeEgaliteDevis` est ce qui dit au reste du code laquelle des deux
 * formes est en jeu, pour que l'ecran n'affiche pas un bandeau d'ecart la ou
 * l'egalite n'a aucun sens.
 */
import { calcLine, TAUX_DEFAUT, fmtEur } from './cotisations'
import { applyCategoryDansMarge } from './devisLines'
import { getBlocInfo } from './blocs'

const round2 = (n) => Math.round(n * 100) / 100

/**
 * Ce que la ligne vaut reellement : Qonto facture quantite x prix unitaire,
 * et la colonne « Qte » de l'editeur est libre. Sommer les `prix_ht` seuls
 * laisserait passer une facture juste a l'ecran et fausse chez Qonto.
 */
const montantLigne = (l) => {
  const q = l?.quantite === null || l?.quantite === undefined ? 1 : Number(l.quantite)
  return (Number.isFinite(q) ? q : 1) * (Number(l?.prix_ht) || 0)
}

/** Montant en euros, pour une description destinee a etre lue. */
const eur = (n) =>
  `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`

/**
 * Replie les libelles identiques en « Libelle xN », dans l'ordre de leur
 * premiere apparition. Deux cadreurs sont bien deux personnes, mais
 * « Cadreur / Cadreur » dans la description d'une facture se lit comme une
 * faute de frappe cote client.
 */
function grouperLibelles(libelles) {
  const compte = new Map()
  for (const brut of libelles) {
    const l = String(brut || '').trim()
    if (!l) continue
    compte.set(l, (compte.get(l) || 0) + 1)
  }
  return [...compte].map(([l, n]) => (n > 1 ? `${l} \u00d7${n}` : l))
}

/** Libelle de la ligne unique, par type de facture. */
const LIBELLE_TYPE = {
  acompte: 'Acompte',
  acompte_intermediaire: 'Acompte intermédiaire',
  solde: 'Solde',
}

/** Seule la facture globale doit tomber sur le total du devis fige. */
export function exigeEgaliteDevis(type) {
  return type === 'globale'
}

/**
 * Les lignes d'une facture globale, derivees du devis.
 *
 * @param {Array} categories lignes de devis_categories
 * @param {Array} lines      lignes de devis_lines, deja normalisees par applyCategoryDansMarge
 * @param {{tva_rate?}} devis
 * @param {object} synthese  retour de calcSynthese sur ces memes lignes
 * @returns {Array<{titre, description, quantite, unite, prix_ht, tva_pct, sort_order}>}
 */
export function lignesDepuisDevis(categories, lines, devis, synthese) {
  const tvaPct = Number(devis?.tva_rate) || 20
  const actives = (lines || []).filter((l) => l.use_line)

  const blocs = [...(categories || [])]
    .sort(
      (a, b) =>
        (a.sort_order || 0) - (b.sort_order || 0) ||
        String(a.name || '').localeCompare(String(b.name || '')),
    )
    .map((cat) => {
      // Trie par sort_order : la requete paginee trie sur `id`, qui est un
      // uuid, donc sans ce tri la description part chez le client dans un
      // ordre aleatoire, alors que l'editeur de devis affiche sort_order.
      const siennes = actives
        .filter((l) => l.category_id === cat.id)
        .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
      if (!siennes.length) return null
      return {
        titre: getBlocInfo(cat.name).label || cat.name,
        description: grouperLibelles(
          siennes.map((l) => l.produit || l.description || l.ref || ''),
        ).join('\n'),
        quantite: 1,
        unite: 'F',
        prix_ht: round2(
          siennes.reduce((s, l) => s + calcLine(l, TAUX_DEFAUT).prixVenteHT, 0),
        ),
        tva_pct: tvaPct,
      }
    })
    .filter(Boolean)

  // Global absorbe le residu d'arrondi : chaque bloc est arrondi au centime,
  // et leur somme peut donc deriver du total de quelques centimes. Le poser
  // ici rend l'egalite vraie par construction, au lieu d'esperer qu'elle le
  // soit. C'est aussi la bonne place : les quatre composantes de Global sont
  // justement les ajustements de pied de devis.
  const sommeBlocs = round2(blocs.reduce((s, b) => s + b.prix_ht, 0))
  const totalFinal = round2(Number(synthese?.totalHTFinal) || 0)
  const prixGlobal = round2(totalFinal - sommeBlocs)

  const lignes = blocs
  if (prixGlobal !== 0) {
    const mgFg = round2(Number(synthese?.montantMargeGlobale) || 0)
    const assurance = round2(Number(synthese?.montantAssurance) || 0)
    const charges = round2(Number(synthese?.totalCharges) || 0)
    const remise = round2(Number(synthese?.montantRemiseGlobale) || 0)
    const composantes = []
    if (mgFg) composantes.push(`Mg+Fg : ${eur(mgFg)}`)
    if (assurance) composantes.push(`Assurance : ${eur(assurance)}`)
    if (charges) composantes.push(`Cotisations patronales facturées : ${eur(charges)}`)
    if (remise) composantes.push(`Remise globale : ${eur(-remise)}`)
    // Sans cette ligne, la description annoncerait une somme differente du
    // montant de la ligne.
    const arrondi = round2(prixGlobal - (mgFg + assurance + charges - remise))
    if (arrondi) composantes.push(`Arrondi : ${eur(arrondi)}`)

    lignes.push({
      titre: 'Global',
      description: composantes.join('\n'),
      quantite: 1,
      unite: 'F',
      prix_ht: prixGlobal,
      tva_pct: tvaPct,
    })
  }

  return lignes.map((l, i) => ({ ...l, sort_order: i }))
}

/**
 * La ligne unique d'une facture qui ne vaut qu'un pourcentage du devis.
 *
 * Le titre tient dans les 40 caracteres de Qonto, d'ou la reference du devis
 * en description plutot qu'en titre : « Acompte intermédiaire 15 % sur devis
 * DE202612-001-V02 » depasserait.
 *
 * @param {{type, montant_ht, tva_pct?}} facture
 * @param {string} refDevis reference client du devis (refDevisClient)
 * @param {number} pct      pourcentage du devis que vaut cette facture
 */
export function ligneAcompte(facture, refDevis, pct) {
  const libelle = LIBELLE_TYPE[facture?.type] || 'Facture'
  // Ce titre part chez le client. Virgule decimale, jamais « null % », et
  // SURTOUT pas « 0 % » quand le pourcentage n'a pas de base : hors lot ou
  // sur un lot sans devis fige, il n'y a rien a dire, et un zero affirme se
  // recopie tel quel dans le bloc Qonto puis sur le document du client.
  const n = pct === null || pct === undefined || pct === '' ? null : Number(pct)
  const part =
    n !== null && Number.isFinite(n)
      ? ` ${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`
      : ''
  return {
    titre: `${libelle}${part}`,
    description: refDevis ? `Sur devis ${refDevis}` : '',
    quantite: 1,
    unite: 'F',
    prix_ht: round2(Number(facture?.montant_ht) || 0),
    tva_pct: Number(facture?.tva_pct) || 20,
    sort_order: 0,
  }
}

/**
 * Ecart entre la somme des lignes et le total du devis fige, en euros.
 * Zero quand la facture tombe juste. Negatif quand les lignes totalisent
 * moins que le devis.
 */
export function ecartLignes(lignes, totalHTFinal) {
  const somme = round2((lignes || []).reduce((s, l) => s + montantLigne(l), 0))
  return round2(somme - round2(Number(totalHTFinal) || 0))
}

/**
 * Montant que les lignes doivent egaler, selon la forme de la facture.
 *
 * `null` quand la comparaison n'a pas de sens : une globale sans devis de
 * reference n'a rien a quoi se mesurer, et un bandeau d'ecart y serait un
 * faux signal.
 */
/**
 * Le total du devis fige, ou null s'il n'y en a pas. Number(null) vaut 0,
 * qui est fini : sans ce garde, un lot dont la synthese ne porte pas de
 * total ferait croire a un devis a 0 €.
 */
function totalDevis(synthese) {
  const brut = synthese?.totalHTFinal
  if (brut === null || brut === undefined || brut === '') return null
  const total = Number(brut)
  return Number.isFinite(total) ? total : null
}

export function baseEgalite(facture, synthese) {
  if (!facture) return null
  if (exigeEgaliteDevis(facture.type)) {
    const total = totalDevis(synthese)
    if (total !== null) return total
  }
  // Une globale sans devis de reference se mesure a son propre montant.
  // Rendre null ici, c'est ne rien controler : une facture hors projet
  // pourrait porter n'importe quelles lignes.
  return Number(facture.montant_ht) || 0
}

/**
 * Comment nommer ce que les lignes doivent egaler, a l'ecran. Une facture
 * hors projet n'a pas de devis : « au devis » y mentirait.
 */
export function libelleBase(facture, synthese) {
  if (exigeEgaliteDevis(facture?.type) && totalDevis(synthese) !== null) return 'au devis'
  return 'au montant de la facture'
}

/**
 * Faut-il refuser de passer la facture en « emise » ou « reglee » ?
 *
 * Oui des que ses lignes existent et ne tombent pas juste : l'ecart bloquait
 * deja la copie vers Qonto, mais rien n'empechait de marquer emise une
 * facture dont les lignes se contredisent, ce qui laissait le garde-fou a
 * mi-chemin. Une facture SANS ligne n'est pas bloquee : toutes celles
 * d'avant cette etape en sont depourvues.
 */
export function emissionBloquee(statut, lignes, base, statutInitial) {
  if (statut !== 'emise' && statut !== 'reglee') return false
  // Une facture qui ne change pas de statut n'est pas en train d'etre emise.
  // Bloquer son enregistrement rendait une globale deja emise aux lignes
  // fausses entierement inmodifiable, dont les lignes qu'il fallait corriger,
  // avec un message qui annonçait un passage qui n'avait pas lieu.
  if (statut === statutInitial) return false
  if (!lignes?.length) return false
  if (base === null || base === undefined) return false
  return ecartLignes(lignes, base) !== 0
}

/**
 * Les lignes qu'une facture devrait porter, derivees de son devis.
 *
 * La glu qui vivait dans LignesFacture, sortie ici pour deux raisons : elle
 * se teste, et surtout l'ecran qui DETIENT les lignes doit pouvoir la poser
 * lui-meme. Quand la derivation vivait dans l'enfant, l'effet du parent, qui
 * s'execute apres celui de l'enfant, remettait les lignes a vide juste apres
 * qu'elles avaient ete posees : la facture s'ouvrait toujours sans lignes.
 *
 * `null` quand il n'y a rien a deriver : une globale sans devis fige n'a
 * rien a reprendre, et un acompte a zero poserait une ligne a zero euro que
 * personne n'a demandee.
 */
export function deriverLignes(facture, devisData, synthese, refDevis, pct) {
  if (exigeEgaliteDevis(facture?.type)) {
    if (!devisData?.categories || !synthese) return null
    const normalisees = applyCategoryDansMarge(devisData.lines, devisData.categories)
    return lignesDepuisDevis(devisData.categories, normalisees, devisData.devis, synthese)
  }
  if (!(Number(facture?.montant_ht) > 0)) return null
  return [ligneAcompte(facture, refDevis, pct)]
}

/**
 * Le refus a opposer a un changement de statut, ou '' quand il passe.
 *
 * Le garde-fou vit ici et non dans un ecran : la pastille de statut existe
 * a DEUX endroits, l'onglet Factures d'un projet et la page Comptabilite,
 * et la seconde l'appliquait pas. Une globale dont les lignes avaient ete
 * ramenees a 1 000 € au lieu de 1 600 se voyait refuser « Émise » dans le
 * projet et l'obtenait dans la compta : le contournement exact du garde-fou
 * que la modale pose.
 *
 * `lignes` a null signifie « pas pu les lire », ce qui n'est pas la meme
 * chose qu'une facture sans lignes : on refuse plutot que de laisser passer
 * sur une lecture ratee.
 */
export function refusChangementStatut(facture, lignes, synthese, statut) {
  if (!facture) return ''
  if (statut !== 'emise' && statut !== 'reglee') return ''
  if (lignes === null || lignes === undefined) return "Les lignes n'ont pas pu être lues."
  const base = baseEgalite(facture, synthese)
  if (!emissionBloquee(statut, lignes, base, facture.statut)) return ''
  const ecart = ecartLignes(lignes, base)
  const quoi = libelleBase(facture, synthese) === 'au devis' ? 'le devis' : 'la facture'
  return `Les lignes totalisent ${fmtEur(Math.abs(ecart))} de ${
    ecart < 0 ? 'moins' : 'plus'
  } que ${quoi}.`
}
