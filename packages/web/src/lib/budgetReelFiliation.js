// ════════════════════════════════════════════════════════════════════════════
// budgetReelFiliation — faire suivre les coûts quand le budget change de devis
// ════════════════════════════════════════════════════════════════════════════
//
// Déplacer le budget d'un lot vers un devis plus récent affichait un écran
// vide : la nouvelle version est une copie, mais ses lignes sont des lignes
// neuves, et `budget_reel.devis_line_id` pointait toujours sur celles de
// l'ancienne. Les coûts existaient en base sans être rattachés à rien
// d'affiché.
//
// `devis_lines.source_line_id`, posé à la duplication, dit de quelle ligne
// descend chaque ligne neuve. Ce module s'en sert pour dresser le plan de
// ré-affectation, sans toucher à la base : le composant l'exécute, et peut
// dire à l'avance ce qui ne suivra pas.
// ════════════════════════════════════════════════════════════════════════════

/**
 * Qui déplacer vers où, et qui restera en arrière.
 *
 * Les lignes intermédiaires servent aux déplacements successifs : un coût
 * resté sur la V1 doit rejoindre la V3 quand on saute de la V1 à la V3, sinon
 * deux déplacements de suite perdent tout. On remonte donc la chaîne des
 * `source_line_id` jusqu'à retrouver la ligne d'origine du coût.
 *
 * @param {Array<{id: string, devis_line_id: string|null, is_additif?: boolean}>} couts
 *   les lignes de `budget_reel` du lot
 * @param {Array<{id: string, source_line_id: string|null}>} lignesCibles
 *   les lignes du devis vers lequel le budget se déplace
 * @param {Array<{id: string, source_line_id: string|null}>} [lignesIntermediaires]
 *   les lignes des versions traversées, pour remonter une filiation en plusieurs sauts
 * @returns {{aDeplacer: Array<{reelId: string, versLigne: string}>, orphelins: string[]}}
 */
export function planifierReaffectation(couts, lignesCibles, lignesIntermediaires = []) {
  const aDeplacer = []
  const orphelins = []

  const cibles = lignesCibles || []
  const idsCibles = new Set(cibles.map((l) => l?.id).filter(Boolean))

  // De quelle ligne descend quoi, sur toutes les versions connues : il faut la
  // chaîne entière pour remonter une filiation en plusieurs sauts.
  const parentDe = new Map()
  for (const l of [...cibles, ...(lignesIntermediaires || [])]) {
    if (l?.id && l.source_line_id) parentDe.set(l.id, l.source_line_id)
  }

  // L'ancêtre d'une ligne cible, à n'importe quelle profondeur, pointe vers
  // elle. Le compteur borne la remontée : une filiation circulaire, que la
  // base n'interdit pas, bouclerait sinon pour toujours.
  const cibleParAncetre = new Map()
  for (const cible of cibles) {
    let courant = cible?.source_line_id
    let garde = 0
    while (courant && garde < 50) {
      if (!cibleParAncetre.has(courant)) cibleParAncetre.set(courant, cible.id)
      courant = parentDe.get(courant)
      garde += 1
    }
  }

  const dejaPrises = new Set()
  for (const cout of couts || []) {
    const ligne = cout?.devis_line_id
    // Un additif n'est attaché à aucune ligne de devis : il porte son lot et
    // survit au déplacement sans rien à rattacher.
    if (!ligne || cout.is_additif) continue
    // Déjà sur la bonne version : il n'y a rien à faire, et le déplacer le
    // détacherait.
    if (idsCibles.has(ligne)) continue

    const cible = cibleParAncetre.get(ligne)
    // Deux coûts sur la même ligne ne devraient pas exister, mais la base ne
    // l'interdit pas. En déplacer deux vers la même ligne cible en cacherait
    // un : on laisse le second en arrière, où il reste visible comme orphelin.
    if (cible && !dejaPrises.has(cible)) {
      dejaPrises.add(cible)
      aDeplacer.push({ reelId: cout.id, versLigne: cible })
    } else {
      orphelins.push(cout.id)
    }
  }

  return { aDeplacer, orphelins }
}

/**
 * La phrase de confirmation du déplacement.
 *
 * Elle vit ici plutôt qu'en ligne dans le composant parce que la version en
 * ligne accordait mal : `suivra${n > 1 ? 'ont' : ''}` donnait « suivraont »,
 * et personne ne l'a vu avant de l'avoir à l'écran. Une phrase sous test
 * s'accorde une fois pour toutes.
 *
 * Elle dit aussi ce qui NE suivra pas, avant la confirmation et non après :
 * un devis dupliqué avant que la filiation existe n'a pas de quoi rattacher
 * ses coûts, et l'utilisateur doit le savoir au moment de décider.
 *
 * @param {{nSuivent: number, nOrphelins: number, eurosOrphelins: number,
 *          devis: string, formatEuros?: (n: number) => string}} params
 * @returns {string}
 */
export function messageDeplacement({
  nSuivent = 0,
  nOrphelins = 0,
  eurosOrphelins = 0,
  devis = '',
  formatEuros = (n) => `${n} €`,
}) {
  let phrase = `Le budget réel passera sur ${devis}. `

  if (nSuivent === 0 && nOrphelins > 0) {
    // Ne jamais rassurer ici. C'est l'etat de tous les devis dupliques avant
    // que la filiation soit gardee : il y a tout a perdre, et le retour n'est
    // pas propose, puisqu'on ne deplace que vers une version plus recente.
    phrase += 'Aucun coût ne pourra suivre.'
  } else if (nSuivent === 0) {
    phrase += "Aucun coût n'est encore saisi, seul le prévisionnel change."
  } else if (nSuivent === 1) {
    phrase +=
      'Le coût déjà saisi sera rattaché à la ligne correspondante, mais le prévisionnel auquel il se compare change.'
  } else {
    phrase += `Les ${nSuivent} coûts déjà saisis seront rattachés aux lignes correspondantes, mais le prévisionnel auquel ils se comparent change.`
  }

  if (nOrphelins > 0) {
    const pluriel = nOrphelins > 1
    phrase +=
      `\n\n${nOrphelins} coût${pluriel ? 's' : ''} (${formatEuros(eurosOrphelins)}) ` +
      `ne pourr${pluriel ? 'ont' : 'a'} pas suivre : ` +
      `${pluriel ? 'leurs lignes n\'ont pas' : 'sa ligne n\'a pas'} d'équivalent dans cette version, ` +
      `ou elle${pluriel ? 's ont' : ' a'} été créée${pluriel ? 's' : ''} avant que le lien soit gardé. ` +
      `${pluriel ? 'Ils resteront' : 'Il restera'} en base sans s'afficher.`
  }

  return phrase
}
