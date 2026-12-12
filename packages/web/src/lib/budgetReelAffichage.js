/**
 * Les règles d'affichage de la page Budget réel.
 *
 * `packages/web` n'a pas de bibliothèque de test de composants, donc une règle
 * laissée dans le JSX n'est pas vérifiable. Celles-ci décident ce qui se montre
 * et ce qui se replie : elles vivent ici, en fonctions pures, et le composant
 * ne garde que le rendu.
 */

/**
 * Faut-il afficher le badge de régime sur cette ligne ?
 *
 * Le badge répétait « Location matériel » sur les six lignes d'un bloc qui ne
 * contient que ça : du bruit, pas de l'information. Il ne s'affiche donc que
 * s'il distingue la ligne de ses voisines.
 *
 * Une exception, et elle n'est pas cosmétique : « Interne » change le calcul
 * de la marge, puisque ce coût revient à la maison. Il reste toujours visible,
 * même seul dans son bloc, sinon la part de marge qui n'en est pas vraiment
 * une devient invisible sur la ligne.
 *
 * `lignesDuBloc` est TOUJOURS l'ensemble des lignes du bloc, jamais les seules
 * lignes visibles : un badge qui apparaîtrait en dépliant les lignes sans coût
 * serait pire que pas de badge.
 */
export function afficherRegime(ligne, lignesDuBloc) {
  const regime = ligne?.regime
  if (!regime) return false
  if (regime === 'Interne') return true
  const distincts = new Set()
  for (const autre of lignesDuBloc || []) {
    if (autre?.regime) distincts.add(autre.regime)
  }
  return distincts.size > 1
}

/**
 * Partage les lignes d'un bloc entre celles qu'on montre et celles qu'on replie.
 *
 * Se replie une ligne dont le coût réel a été saisi à zéro : elle est traitée,
 * elle ne coûte rien, elle n'a plus rien à dire. Le repli vise la hauteur de la
 * page, pas sa largeur : il ne retire aucune colonne.
 *
 * Deux lignes ne se replient jamais.
 *
 * Une ligne sans saisie du tout n'a pas de ligne dans `budget_reel`, donc pas
 * de coût réel : c'est une ligne qui RESTE À FAIRE, et la replier cacherait le
 * travail au lieu du bruit. `montant_ht` nul ou absent compte comme une absence
 * de saisie, pas comme un zéro.
 *
 * Et si tout le bloc est sans coût, rien ne se replie : un bloc replié en
 * entier aurait l'air vide, et son titre promettrait un contenu introuvable.
 */
export function partagerLesLignes(lignes, reelByLine) {
  const visibles = []
  const repliees = []
  for (const ligne of lignes || []) {
    const saisie = (reelByLine || {})[ligne?.id]
    const montant = saisie?.montant_ht
    const saisieAZero = saisie != null && montant != null && Number(montant) === 0
    if (saisieAZero) repliees.push(ligne)
    else visibles.push(ligne)
  }
  if (visibles.length === 0) return { visibles: repliees, repliees: [] }
  return { visibles, repliees }
}
