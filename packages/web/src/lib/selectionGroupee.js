// ════════════════════════════════════════════════════════════════════════════
// selectionGroupee — qui est concerné par une action groupée, et qui ne l'est
// pas
// ════════════════════════════════════════════════════════════════════════════
//
// Quatre boutons agissent sur une même sélection : poser un tiers, rattacher
// une facture, valider au coût prévu, marquer payé. Aucun ne concerne les
// mêmes lignes.
//
//   - un additif n'a pas de prévu à confirmer, donc il ne se valide pas ;
//   - une ligne sans saisie n'a pas de montant, donc elle ne se rattache pas,
//     et la marquer payée créerait une ligne de budget réel à 0 € ;
//   - un choix de tiers de type contact ne s'écrit que sur une ligne qui a
//     déjà une saisie, un fournisseur s'écrit sur toutes.
//
// Laissé à chaque bouton, cet écart dérive. Et il dérive en silence : on
// coche vingt-quatre lignes, dix-huit sont traitées, l'écran dit « fait », et
// personne ne sait que six manquent. D'où ce module, et d'où le fait que
// chaque fonction rend ce qu'elle écarte autant que ce qu'elle retient.
//
// Rien ici n'écrit en base.
// ════════════════════════════════════════════════════════════════════════════


/**
 * La clé d'une ligne dans l'ensemble de sélection.
 *
 * Préfixée, parce qu'une ligne de devis et un additif vivent dans deux tables
 * et pourraient porter le même identifiant. Et c'est une clé, jamais l'objet :
 * une ligne rechargée depuis Supabase est un nouvel objet, et un ensemble
 * d'objets perdrait la sélection à chaque rafraîchissement.
 */
export function cleLigne(ligne) {
  return `${ligne?.isAdditif ? 'a' : 'l'}:${ligne?.id}`
}

/** La saisie de budget réel d'une ligne : l'additif est sa propre saisie. */
function saisieDe(ligne, reelByLine) {
  return ligne?.isAdditif ? ligne : (reelByLine || {})[ligne?.id]
}

/** Une ligne est saisie quand elle porte un montant réel. */
function estSaisie(ligne, reelByLine) {
  const s = saisieDe(ligne, reelByLine)
  return Boolean(s) && s.montant_ht != null
}

/**
 * Les raisons comptées, dans l'ordre où on les annonce, accordées au nombre.
 *
 * L'accord se fait ici parce que c'est ici qu'on connaît le compte. Sans lui
 * l'écran écrivait « Rien à valider : 1 additifs écartés. »
 */
function compter(paires) {
  return paires
    .filter(([, , nombre]) => nombre > 0)
    .map(([un, plusieurs, nombre]) => ({ raison: nombre > 1 ? plusieurs : un, nombre }))
}

/**
 * Les lignes à valider au coût prévu.
 *
 * Seules les estimées, c'est à dire celles sans montant réel. Les additifs
 * sont écartés : `AdditifRow` passe déjà `onConfirmAtPrevu={null}`, un additif
 * étant son propre montant.
 */
export function cibleValider(lignes, reelByLine) {
  const liste = lignes || []
  const additifs = liste.filter((l) => l?.isAdditif)
  const devis = liste.filter((l) => !l?.isAdditif)
  const cibles = devis.filter((l) => !estSaisie(l, reelByLine))
  return {
    cibles,
    ignorees: compter([
      ['déjà validée', 'déjà validées', devis.length - cibles.length],
      ['additif', 'additifs', additifs.length],
    ]),
  }
}

/**
 * Les lignes à marquer payées.
 *
 * Une ligne sans saisie est écartée : la marquer créerait une entrée de budget
 * réel à 0 €, ce qui ferait apparaître une dépense nulle là où il n'y a rien.
 */
export function ciblePayer(lignes, reelByLine) {
  const liste = lignes || []
  const saisies = liste.filter((l) => estSaisie(l, reelByLine))
  const cibles = saisies.filter((l) => !saisieDe(l, reelByLine)?.paye)
  return {
    cibles,
    ignorees: compter([
      ['non saisie', 'non saisies', liste.length - saisies.length],
      ['déjà payée', 'déjà payées', saisies.length - cibles.length],
    ]),
  }
}

/**
 * Les lignes à rattacher à une facture.
 *
 * Seule la règle du montant : une ligne sans montant n'a rien à rattacher.
 *
 * `lignesARattacher`, elle, écarte en plus les lignes DÉJÀ rattachées, et
 * c'est juste pour ce qu'elle sert : un bouton d'en-tête qui annonce
 * « Rattacher les 6 » parle de ce qui traîne, pas de ce qui est fait. Une
 * sélection dit le contraire : on a coché ces lignes-là, souvent justement
 * pour changer leur facture. Les écarter ici rendrait le bouton muet sur un
 * projet déjà rattaché, ce qui est le cas de tous ceux qui avancent.
 */
export function cibleFacturer(lignes, reelByLine) {
  const liste = lignes || []
  const cibles = liste.filter((l) => estSaisie(l, reelByLine))
  return {
    cibles,
    ignorees: compter([['non saisie', 'non saisies', liste.length - cibles.length]]),
  }
}

/**
 * Les lignes sur lesquelles poser un tiers.
 *
 * Deux règles, et toutes deux se disent plutôt que de se taire.
 *
 * Les additifs sont écartés : `selectTiers` passe par `devis_lines`, où un
 * additif n'existe pas, donc l'UPDATE ne touche aucune ligne et ne lève rien.
 * Comptés comme posés, ils faisaient annoncer cinq tiers pour quatre
 * écritures. Un additif porte d'ailleurs son tiers dans sa propre colonne
 * texte, qu'aucun de ces chemins n'écrit.
 *
 * Et `selectTiers` sait écrire un fournisseur sur une ligne sans saisie, mais
 * pas un contact : il sort sans rien faire.
 */
export function cibleTiers(lignes, reelByLine, choix) {
  const liste = lignes || []
  const additifs = liste.filter((l) => l?.isAdditif)
  const devis = liste.filter((l) => !l?.isAdditif)
  const cibles = choix?.type === 'contact' ? devis.filter((l) => estSaisie(l, reelByLine)) : devis
  return {
    cibles,
    ignorees: compter([
      ['sans saisie', 'sans saisie', devis.length - cibles.length],
      ['additif', 'additifs', additifs.length],
    ]),
  }
}

/**
 * Ce que la case d'en-tête d'un bloc doit cocher.
 *
 * Jamais une ligne que l'utilisateur ne voit pas, et il y a deux façons de
 * ne pas la voir : le bloc est replié, ou la ligne est une saisie à zéro euro
 * repliée dans « lignes sans coût ». La case reste cliquable sur un bloc
 * replié (seule la table est masquée), donc la règle vit ici et non dans le
 * rendu.
 */
export function lignesCochablesDuBloc(lignesAffichees, additifs, replie) {
  if (replie) return []
  return [
    ...(lignesAffichees || []),
    ...(additifs || []).map((a) => ({ ...a, isAdditif: true })),
  ]
}

/**
 * Les lots distincts touchés par la sélection, le lot absent compris.
 *
 * Deux lots veulent dire aucune facture commune : les factures proposées sont
 * celles du lot, donc le bouton se désactive.
 */
export function lotsDeLaSelection(lignes, reelByLine) {
  const vus = []
  for (const l of lignes || []) {
    const lot = saisieDe(l, reelByLine)?.lot_id ?? null
    if (!vus.includes(lot)) vus.push(lot)
  }
  return vus
}

/** La somme des coûts prévus, pour la dire avant d'écrire. */
export function totalAValider(cibles, coutPrevu) {
  return (cibles || []).reduce((t, l) => t + (Number(coutPrevu(l)) || 0), 0)
}

/**
 * Ce qui a été fait, et ce qui a été écarté.
 *
 * `faits` est la proposition complète (« 5 lignes validées »), vide quand rien
 * n'a pu être fait. `infinitif` nomme alors l'action : le déduire de « validées »
 * marcherait pour un verbe et pas pour le suivant.
 */
export function phraseResultat(faits, ignorees, infinitif) {
  const ecartees = (ignorees || []).filter((i) => i.nombre > 0)
  const detail = ecartees.map((i) => `${i.nombre} ${i.raison}`).join(', ')
  const total = ecartees.reduce((t, i) => t + i.nombre, 0)

  // Le détail entre parenthèses, sans participe : « 1 déjà payée écarté »
  // était faux, et un participe ne peut pas s'accorder à la fois avec
  // « déjà payée » et avec « additifs ». La forme est aussi celle de la
  // branche du dessous, qui parenthésait déjà.
  if (!faits) return `Rien à ${infinitif} (${detail}).`
  if (total === 0) return `${faits}.`
  return `${faits}, ${total} écartée${total > 1 ? 's' : ''} (${detail}).`
}
