/**
 * planFacturation — acompte, acomptes intermediaires et solde se definissent
 * par un pourcentage saisi, jamais par un montant.
 *
 * Le Desk affiche en permanence le reste a repartir, et refuse d'emettre
 * quand la somme des pourcentages depasse 100. En dessous de 100 il
 * l'affiche sans bloquer : un solde peut rester a poser.
 */

const dixieme = (n) => Math.round(n * 10) / 10

/** Pourcentage du devis que represente cette facture. */
export function pctFacture(facture, totalHTFinal) {
  const total = Number(totalHTFinal) || 0
  if (total <= 0) return 0
  return dixieme(((Number(facture?.montant_ht) || 0) / total) * 100)
}

/**
 * Ce que les factures d'un lot consomment du devis, et ce qu'il en reste.
 *
 * Les factures annulees sont exclues : une annulee ne consomme pas le devis,
 * et la compter bloquerait Hugo apres une simple erreur de saisie.
 *
 * `pctReste` peut etre negatif ; c'est ce que l'ecran affiche. `depasse` est
 * ce qui refuse l'emission. Deux informations, pas une.
 */
export function resteARepartir(factures, totalHTFinal) {
  const vivantes = (factures || []).filter((f) => f?.statut !== 'annulee')
  const pctTotal = dixieme(
    vivantes.reduce((s, f) => s + pctFacture(f, totalHTFinal), 0),
  )
  return { pctTotal, pctReste: dixieme(100 - pctTotal), depasse: pctTotal > 100 }
}

/**
 * Pourcentage de depart propose selon le type de facture. Remplace
 * `defaultPctForType`, qui vivait dans FacturesTab : deux sources pour le
 * meme chiffre finissent par diverger.
 */
export function pctDepart(type, acomptePct) {
  const acompte = Number(acomptePct) || 0
  if (type === 'globale') return 100
  if (type === 'solde') return dixieme(100 - acompte)
  return acompte
}

/**
 * Objet de la facture, tel que la spec le pose :
 * `PROJET {reference} : {titre du projet}`.
 *
 * Sans reference, on tombe sur « PROJET : {titre} » plutot que d'imprimer un
 * trou : c'est le genre de chaine qui part chez le client.
 */
export function objetFacture(project) {
  if (!project) return ''
  const ref = project.ref_projet ? `${project.ref_projet} ` : ''
  return `PROJET ${ref}: ${project.title || ''}`
}

/**
 * Faut-il refuser d'enregistrer la facture en cours de saisie ?
 *
 * Oui seulement si c'est ELLE qui fait franchir les 100 %. Un lot deja
 * au-dessus sans elle (donnees anciennes, globale posee a cote d'un acompte
 * non annule) garde ses modales utilisables : sinon on ne pourrait plus y
 * coller un numero Qonto ni une date de reglement tant que le total n'est
 * pas redescendu, et l'ecran ne dirait pas quoi faire.
 */
export function blocageDepassement(autres, courante, totalHTFinal) {
  if (!(Number(totalHTFinal) > 0)) return false
  if (resteARepartir(autres, totalHTFinal).depasse) return false
  return resteARepartir([...(autres || []), courante], totalHTFinal).depasse
}
