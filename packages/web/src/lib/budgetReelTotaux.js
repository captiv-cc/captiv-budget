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
    pctMargeBrute: vente > 0 ? margeBrute / vente : null,
  }
}
