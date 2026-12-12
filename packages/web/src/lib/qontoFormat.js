/**
 * qontoFormat — mise au format exact que Qonto attend pour une ligne de
 * facture.
 *
 * Le Desk n'emet pas la facture : Qonto l'emet, et genere son numero. Ce
 * module ne sert donc qu'a une chose, rendre chaque champ collable tel quel
 * dans l'interface de Qonto, sans que Hugo ait a convertir une virgule en
 * point ou un pourcentage en taux.
 *
 * `unite` n'en sort pas : Qonto n'a pas ce champ sur une ligne de facture.
 * Elle reste stockee, pour la relecture dans le Desk.
 */

/** Longueur maximale d'un titre de ligne chez Qonto. */
export const TITRE_MAX = 40

/**
 * Vrai quand le titre depasse ce que Qonto accepte. On compte les points de
 * code et non les unites UTF-16 : « É » ne doit compter que pour un.
 */
export function titreTropLong(titre) {
  return [...String(titre ?? '')].length > TITRE_MAX
}

// Rend un nombre en decimal a point, sans zero inutile, arrondi a `decimales`.
function sansZerosInutiles(n, decimales) {
  const f = 10 ** decimales
  return String(Math.round(n * f) / f)
}

/**
 * Les champs d'une ligne, prets a coller dans Qonto.
 *
 * Ne tronque jamais le titre : l'ecran affiche un compteur et c'est Hugo qui
 * coupe. Une troncature silencieuse enverrait au client un libelle ampute
 * sans que personne le voie.
 *
 * @param {{titre?, description?, quantite?, prix_ht?, tva_pct?}} ligne
 * @returns {{titre: string, description: string, quantite: string, prix_ht: string, tva: string}}
 */
export function champsQonto(ligne) {
  const quantite = Number(ligne?.quantite ?? 1) || 0
  const prixHT = Number(ligne?.prix_ht ?? 0) || 0
  const tvaPct = Number(ligne?.tva_pct ?? 20) || 0
  return {
    titre: String(ligne?.titre ?? ''),
    description: String(ligne?.description ?? ''),
    quantite: sansZerosInutiles(quantite, 3),
    prix_ht: prixHT.toFixed(2),
    tva: sansZerosInutiles(tvaPct / 100, 6),
  }
}

/**
 * Date au format francais, pour un champ qu'on recopie dans Qonto dont
 * l'interface est en francais. Une date deja ecrite ainsi passe telle quelle,
 * les dates de `factures` etant tantot ISO, tantot deja converties.
 *
 * ⚠️ Non verifie contre Qonto : la spec fixe le point decimal des montants,
 * pas le format des dates.
 */
function dateFr(v) {
  const brut = String(v ?? '').trim()
  if (!brut) return ''
  const iso = brut.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : brut
}

/**
 * Les champs de l'en-tete d'une facture, ceux qu'on saisit dans Qonto avant
 * d'ouvrir la premiere ligne.
 */
export function champsEnteteQonto(facture) {
  return {
    objet: String(facture?.objet ?? ''),
    delai: facture?.delai_paiement ? String(Number(facture.delai_paiement) || '') : '',
    echeance: dateFr(facture?.date_echeance),
    // La reference du client. Sans elle sur la facture, une comptabilite qui
    // l'exige la renvoie.
    bonCommande: String(facture?.bon_commande ?? '').trim(),
  }
}
