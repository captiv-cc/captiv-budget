/**
 * planFacturation — acompte, acomptes intermediaires et solde se definissent
 * par un montant en euros OU par un pourcentage du devis, les deux lies,
 * aucun des deux maitre. Decision de Hugo du 11/12/2026, qui remplace celle
 * du meme jour disant « par un pourcentage, jamais par un montant » :
 * « le montant peut etre en euros : exemple je veux un acompte de 10KHT sur
 * un devis a 17783 €HT ».
 *
 * Le Desk affiche en permanence le reste a repartir, et refuse d'emettre
 * quand la somme depasse 100 % du devis. En dessous de 100 il l'affiche sans
 * bloquer : un solde peut rester a poser.
 *
 * Le reste et le solde se calculent EN EUROS, jamais par le pourcentage.
 * `pctFacture` arrondit au dixieme, et sur un devis a 17 783 € un solde
 * calcule par 43,8 % donne 7 788,95 € au lieu de 7 783 € : six euros
 * d'ecart, et deux nombres qui se contredisent sur le meme ecran.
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
export function objetFacture(project, bonCommande) {
  if (!project) return ''
  const ref = project.ref_projet ? `${project.ref_projet} ` : ''
  // Le bon de commande est la reference du CLIENT, celle que sa comptabilite
  // reclame sur la facture. `ref_projet` est la notre, et la plupart des
  // projets n'en ont pas. Les deux coexistent : ce ne sont pas les memes.
  const bc = String(bonCommande ?? '').trim()
  const suffixe = bc ? ` (BC ${bc})` : ''
  return `PROJET ${ref}: ${project.title || ''}${suffixe}`
}

/**
 * L'objet a poser quand le bon de commande change.
 *
 * Il ne se recalcule que s'il vaut exactement ce que `objetFacture` aurait
 * produit avec l'ancien bon de commande. Autrement dit : tant que personne
 * ne l'a retouche. Un objet ecrit a la main n'est jamais ecrase, sinon
 * saisir un numero effacerait la phrase que l'utilisateur venait de taper.
 */
export function objetSuitBonCommande(objetActuel, project, ancienBC, nouveauBC) {
  if (!project) return objetActuel
  const attendu = objetFacture(project, ancienBC)
  if ((objetActuel || '') !== attendu) return objetActuel
  return objetFacture(project, nouveauBC)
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

const centime = (n) => Math.round(n * 100) / 100

/** La base d'un pourcentage, ou null quand il n'y en a pas. */
function base(totalHTFinal) {
  const total = Number(totalHTFinal)
  return Number.isFinite(total) && total > 0 ? total : null
}

/**
 * Le montant en euros que vaut un pourcentage du devis.
 *
 * `null` quand le devis n'a pas de total : une facture hors lot n'a pas de
 * base, et rendre 0 ferait croire a un montant saisi.
 */
export function montantDepuisPct(pct, totalHTFinal) {
  const total = base(totalHTFinal)
  if (total === null) return null
  const p = Number(pct)
  if (!Number.isFinite(p)) return null
  return centime((total * p) / 100)
}

/**
 * Le pourcentage du devis que vaut un montant. Jamais plafonne a 100 : le
 * champ euros ne plafonne rien, et les deux doivent se comporter pareil
 * puisqu'aucun n'est maitre.
 */
export function pctDepuisMontant(montantHT, totalHTFinal) {
  const total = base(totalHTFinal)
  if (total === null) return null
  const m = Number(montantHT)
  if (!Number.isFinite(m)) return null
  return Math.round((m / total) * 1000) / 10
}

/**
 * Ce qu'il reste du devis, en euros, une fois les factures vivantes
 * deduites. Les annulees sont exclues, et `idCourante` l'est aussi : la
 * facture qu'on est en train d'editer ne se compte pas contre elle-meme.
 *
 * Un avoir (montant negatif) traverse le calcul sans cas particulier : il
 * rend du devis, donc il augmente le reste.
 */
export function resteEnEuros(factures, totalHTFinal, idCourante) {
  const total = base(totalHTFinal)
  if (total === null) return 0
  let pris = 0
  for (const f of factures || []) {
    if (f?.statut === 'annulee') continue
    if (idCourante && f?.id === idCourante) continue
    pris += Number(f?.montant_ht) || 0
  }
  return centime(total - pris)
}

/**
 * Le montant a proposer pour un solde : ce qui reste, jamais negatif. Hugo
 * peut l'ecraser, c'est une proposition et pas une contrainte.
 */
export function montantSolde(factures, totalHTFinal, idCourante) {
  return Math.max(0, resteEnEuros(factures, totalHTFinal, idCourante))
}

/**
 * Ce qu'il resterait a facturer sur le lot SI la facture en cours de saisie
 * etait posee telle quelle, en euros et en pourcentage.
 *
 * `resteEnEuros` exclut la facture courante : c'est ce qu'il faut pour
 * PROPOSER un solde, mais pas pour l'afficher pendant la frappe. L'ecran
 * annoncait donc « Reste sur ce lot : 13 416,77 € » sans bouger d'un centime
 * quand on tapait 10 000, la ou la spec demande « il reste 44 % ».
 *
 * `null` quand le devis n'offre aucune base. Jamais plafonne : un
 * depassement se voit en negatif, et un avoir le traverse sans cas
 * particulier.
 */
export function resteApres(factures, totalHTFinal, idCourante, montantCourant) {
  const total = base(totalHTFinal)
  if (total === null) return null
  const euros = centime(
    resteEnEuros(factures, total, idCourante) - (Number(montantCourant) || 0),
  )
  return { euros, pct: dixieme((euros / total) * 100) }
}
