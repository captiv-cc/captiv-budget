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
import { calcLine, TAUX_DEFAUT } from './cotisations'
import { getBlocInfo } from './blocs'

const round2 = (n) => Math.round(n * 100) / 100

/** Montant en euros, pour une description destinee a etre lue. */
const eur = (n) =>
  `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`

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
      const siennes = actives.filter((l) => l.category_id === cat.id)
      if (!siennes.length) return null
      return {
        titre: getBlocInfo(cat.name).label || cat.name,
        description: siennes
          .map((l) => l.produit || l.description || l.ref || '')
          .filter(Boolean)
          .join('\n'),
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
  return {
    titre: `${libelle} ${pct} %`,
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
  const somme = round2((lignes || []).reduce((s, l) => s + (Number(l.prix_ht) || 0), 0))
  return round2(somme - round2(Number(totalHTFinal) || 0))
}
