/**
 * budgetReelTotaux — la cascade de l'argent sur un lot.
 *
 * C'est la decision structurante du chantier ARGENT : un cout externe sort de
 * la societe, l'interne non, c'est Hugo. Les additionner fait disparaitre son
 * benefice dans une ligne de depense.
 *
 *   Vente HT
 *    moins Couts externes      (ce qui sort)
 *    = Marge brute
 *        dont Interne          (benefice perso)
 *        dont Reste            (structure)
 *
 * La regle : aucun ecran n'additionne l'interne avec les couts externes, et
 * les deux parts de la marge brute s'affichent toujours ensemble.
 *
 * Le signal est le regime 'Interne', celui que la fiche affiche deja en
 * badge. La colonne booleenne devis_lines.interne existe aussi mais n'est lue
 * nulle part pour un calcul : on s'appuie sur le regime et on la laisse
 * tranquille.
 */

/** Un montant lisible, ou zero. Jamais NaN : un NaN contamine tout le total. */
function montant(valeur) {
  const n = Number(valeur)
  return Number.isFinite(n) ? n : 0
}

/**
 * La cascade d'un ensemble de lignes contre une vente.
 *
 * @param {Array<{regime?: string, montant_ht?: number|string}>} lignes
 * @param {number} venteHT
 * @returns {{venteHT:number, coutsExternes:number, margeBrute:number,
 *            interne:number, reste:number, pctMargeBrute:number|null}}
 *
 * `pctMargeBrute` vaut null, jamais 0 ni 1, quand il n'y a pas de vente :
 * une marge de 100 % sur un cout nul est une donnee manquante qui se lit
 * comme une victoire, et l'ecran doit pouvoir dire « pas de donnee ».
 */
export function cascade(lignes, venteHT) {
  const vente = montant(venteHT)
  let coutsExternes = 0
  let interne = 0

  for (const ligne of lignes || []) {
    const m = montant(ligne?.montant_ht)
    // Une ligne sans regime est une depense tant que rien ne dit qu'elle est
    // interne : se tromper dans ce sens sous-estime la marge, ce qui ne fait
    // perdre d'argent a personne.
    if (ligne?.regime === 'Interne') interne += m
    else coutsExternes += m
  }

  const margeBrute = vente - coutsExternes
  return {
    venteHT: vente,
    coutsExternes,
    margeBrute,
    interne,
    reste: margeBrute - interne,
    // null quand il n'y a pas de vente, mais AUSSI quand aucun cout n'est
    // enregistre : un bloc vendu 2 640 € a cout zero affichait « 100 % », ce
    // que la spec nomme comme defaut, une donnee manquante qui se lit comme
    // une victoire. Un lot entierement interne, lui, a vraiment zero cout
    // externe et merite ses 100 % : d'ou la condition sur les DEUX parts.
    pctMargeBrute:
      vente > 0 && (coutsExternes !== 0 || interne !== 0) ? margeBrute / vente : null,
  }
}

/** Un coût qui sort de la société. L'interne, non : c'est Hugo. */
export function estCoutExterne(regime) {
  return regime !== 'Interne'
}

/**
 * Ce qui reste dû, à des gens qui ne sont pas Hugo.
 *
 * La spec donne le chiffre de l'ecran d'origine : « le recap des paiements ne
 * reclame plus a Hugo de se payer lui-meme : son total du passe de 2 960,17 €
 * a 2 160,17 € ». L'interne ne sort pas de la societe, donc il n'est du a
 * personne, et l'additionner au reste a regler fabrique une dette imaginaire.
 */
export function resteExterne(lignes) {
  let total = 0
  for (const ligne of lignes || []) {
    if (ligne?.paye) continue
    if (!estCoutExterne(ligne?.regime)) continue
    total += montant(ligne?.montant_ht)
  }
  return total
}

/**
 * Combien de lignes, et combien de saisies, sous UNE seule regle.
 *
 * La regle : une entree existe et porte un montant, meme nul. « Ca n'a rien
 * coute » est une decision, pas une absence.
 *
 * Deux endroits comptaient differemment, l'en-tete exigeant un montant
 * strictement positif et le bloc de lot acceptant tout montant non nul :
 * « 11 lignes saisies » dans l'en-tete en face de « 16/16 saisies » dans le
 * lot, sur le meme ecran. Les deux appellent desormais cette fonction.
 *
 * @param {Array<{id: string}>} lignes
 * @param {Record<string, {montant_ht?: number|null}>} reelByLine
 * @returns {{total: number, saisies: number}}
 */
export function compterSaisies(lignes, reelByLine) {
  const liste = lignes || []
  const entrees = reelByLine || {}
  let saisies = 0
  for (const ligne of liste) {
    const e = entrees[ligne?.id]
    if (e && e.montant_ht !== null && e.montant_ht !== undefined) saisies += 1
  }
  return { total: liste.length, saisies }
}

/**
 * Ce qu'il reste, ou ce qui a ete gagne.
 *
 * `Math.max(0, prevu - confirme)` annonçait « reste a engager 277,83 € » sur
 * un lot dont les 16 lignes sur 16 etaient confirmees : il ne restait rien a
 * engager, c'etait une economie. Le meme nombre, sous le mauvais mot, laisse
 * croire a de la depense a venir.
 *
 * Le depassement passe devant le reste : etre deja au-dela du prevu avec des
 * lignes non saisies n'est pas un reste, et l'annoncer comme un reste de 0 €
 * cacherait le probleme.
 *
 * @returns {{type: 'reste'|'economie'|'depassement'|'rien', montant: number}}
 */
export function resteOuEconomie(coutPrevu, coutReelConfirme, nbLignes, nbLignesSaisies) {
  const prevu = montant(coutPrevu)
  const confirme = montant(coutReelConfirme)
  const ecart = prevu - confirme

  if (confirme > prevu) return { type: 'depassement', montant: confirme - prevu }
  if (nbLignes > 0 && nbLignesSaisies >= nbLignes) {
    return ecart > 0 ? { type: 'economie', montant: ecart } : { type: 'rien', montant: 0 }
  }
  return ecart > 0 ? { type: 'reste', montant: ecart } : { type: 'rien', montant: 0 }
}
