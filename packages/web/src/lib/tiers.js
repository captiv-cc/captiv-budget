/**
 * tiers — qui est en face d'une ligne de budget reel.
 *
 * Le budget reel est organise par bloc de devis, ce qui repond a « est-ce que
 * je tiens mon previsionnel ». L'argent, lui, circule par tiers : une societe
 * facture cinq lignes en une fois, une personne peut facturer sa
 * pre-production, son tournage, une optique et ses peages d'un coup.
 *
 * Une seule fonction resout le tiers, et les deux vues comme la page globale
 * l'appellent : une regle recopiee a trois endroits diverge.
 */

/** Les quatre natures, celles du CHECK budget_reel_tiers_nature_check. */
export const NATURES = ['societe', 'personne', 'intermittent', 'sans_tiers']

/** Ce qu'on affiche quand il n'y a personne en face. Jamais une chaine vide. */
export const SANS_TIERS = 'Sans tiers'

// Les treize regimes de devis_lines_regime_check, nommes un par un. La meme
// table vit dans public.nature_du_regime(text), cote base, parce qu'un
// trigger ne peut pas appeler ce fichier. Le cas 4 du test SQL et le premier
// test d'ici epinglent la MEME table : une divergence casse un test.
const NATURE_PAR_REGIME = {
  'Location matériel': 'societe',
  Technique: 'societe',
  Prestation: 'societe',
  'Prestation facturée': 'societe',
  Frais: 'societe',
  'Frais divers': 'societe',
  Externe: 'personne',
  'Ext. Intermittent': 'personne',
  'Intermittent Technicien': 'intermittent',
  'Intermittent Artiste': 'intermittent',
  Intermittent: 'intermittent',
  'Salarié CDD': 'intermittent',
  Interne: 'sans_tiers',
}

/**
 * La nature qu'un regime suggere.
 *
 * La nature NE SE DEDUIT PAS du regime : un frais peut etre une societe qui
 * facture, les peages en sont un. Elle est prerempli d'apres lui et reste
 * modifiable. D'ou « par defaut ».
 *
 * Rend toujours une des NATURES, jamais undefined : budget_reel.regime est
 * nullable sans defaut, et des lignes de production n'en portent pas.
 */
export function natureParDefaut(regime) {
  return NATURE_PAR_REGIME[regime] || 'sans_tiers'
}

/** Le nom lisible d'un contact, sans jamais rendre une chaine vide. */
function nomContact(contact) {
  const nom = [contact?.prenom, contact?.nom].filter(Boolean).join(' ').trim()
  return nom || contact?.email || 'Personne sans nom'
}

/**
 * Qui est en face de cette ligne, dans l'ordre de la spec :
 *
 *   1. le tiers explicite pose sur la ligne de budget reel,
 *   2. sinon le membre d'equipe lie par projet_membres.devis_line_id,
 *   3. sinon devis_lines.fournisseur_id,
 *   4. sinon sans_tiers.
 *
 * LE CAS 4 NE DISPARAIT JAMAIS D'UN ECRAN. C'est la correction du
 * `if (!fId) continue` de RecapPaiements, qui faisait disparaitre 30 € entre
 * l'en-tete et le recap du meme ecran.
 *
 * @param {object|null} ligne      une ligne de budget_reel
 * @param {object} contexte        { membreByLine, fournisseurById, contactById, devisLineById }
 * @returns {{type:'fournisseur'|'contact'|'sans_tiers', id:string|null, nom:string, nature:string}}
 */
export function resolveTiers(ligne, contexte) {
  const nature = NATURES.includes(ligne?.tiers_nature)
    ? ligne.tiers_nature
    : natureParDefaut(ligne?.regime)

  const sansTiers = { type: 'sans_tiers', id: null, nom: SANS_TIERS, nature }
  if (!ligne) return sansTiers

  const fournisseurs = contexte?.fournisseurById || {}
  const contacts = contexte?.contactById || {}

  // Un identifiant qui pointe vers un tiers absent du contexte reste un
  // tiers : la lecture a pu etre tronquee, et rendre « Sans tiers » le
  // ferait fusionner avec les lignes qui n'ont vraiment personne en face.
  if (ligne.fournisseur_id) {
    const f = fournisseurs[ligne.fournisseur_id]
    return {
      type: 'fournisseur',
      id: ligne.fournisseur_id,
      nom: f?.nom || 'Fournisseur inconnu',
      nature,
    }
  }
  if (ligne.contact_id) {
    const c = contacts[ligne.contact_id]
    return {
      type: 'contact',
      id: ligne.contact_id,
      nom: c ? nomContact(c) : 'Personne inconnue',
      nature,
    }
  }

  // membreByLine est bati sur projet_membres.devis_line_id. Une ligne de
  // budget_reel porte son propre uuid dans `id` et la ligne de devis dans
  // `devis_line_id` : chercher sur `id` seul faisait tomber en « sans tiers »
  // tout l'argent des intermittents des qu'on passait des lignes brutes.
  const membre = contexte?.membreByLine?.[ligne.devis_line_id ?? ligne.id]
  if (membre?.contact_id) {
    return { type: 'contact', id: membre.contact_id, nom: nomContact(membre), nature }
  }

  const devisLine = contexte?.devisLineById?.[ligne.devis_line_id]
  if (devisLine?.fournisseur_id) {
    const f = fournisseurs[devisLine.fournisseur_id]
    return {
      type: 'fournisseur',
      id: devisLine.fournisseur_id,
      nom: f?.nom || 'Fournisseur inconnu',
      nature,
    }
  }

  return sansTiers
}
