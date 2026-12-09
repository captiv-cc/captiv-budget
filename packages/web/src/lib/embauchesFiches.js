// ════════════════════════════════════════════════════════════════════════════
// embauchesFiches — la fiche que l'intermittent remplit lui-même
// ════════════════════════════════════════════════════════════════════════════
//
// Deux côtés, séparés exprès :
//
//   · PUBLIC   — `ficheContexte` et `ficheSoumettre` ne passent que par des
//     RPCs ouvertes à anon. Elles n'ouvrent AUCUNE lecture : le formulaire
//     ne sait pas qui est dans l'annuaire, ne dit pas si un email y figure
//     et ne renvoie jamais ce qui est déjà enregistré. C'est ce qui rend un
//     lien diffusable dans un groupe acceptable.
//
//   · DESK     — le reste, sous RLS, réservé aux admin et chargés de prod :
//     créer un lien, lire les fiches reçues, les appliquer.
//
// Cf. supabase/migrations/20261209a_embauches_fiches.sql.
// ════════════════════════════════════════════════════════════════════════════

import { supabase } from './supabase'

const BUCKET = 'embauche-pieces'

/**
 * Les champs qu'une fiche peut porter. La liste vient d'Hugo (09/12) : c'est
 * exactement ce qu'il demande à un intermittent, ni plus ni moins. Tous
 * atterrissent sur `contacts`, à côté de l'IBAN qui y était déjà.
 */
export const CHAMPS_FICHE = [
  { key: 'email', label: 'Email' },
  { key: 'telephone', label: 'Téléphone' },
  { key: 'genre', label: 'Genre' },
  { key: 'date_naissance', label: 'Date de naissance' },
  { key: 'lieu_naissance', label: 'Lieu de naissance' },
  { key: 'adresse', label: 'Adresse' },
  { key: 'numero_secu', label: 'N° de sécurité sociale' },
  { key: 'numero_conges_spectacles', label: 'N° congés spectacles' },
  { key: 'visite_medicale_le', label: 'Dernière visite médicale' },
  { key: 'impots_pays', label: 'Déclaration des impôts' },
  { key: 'abattement_forfaitaire', label: 'Abattement forfaitaire' },
  { key: 'iban', label: 'IBAN' },
]

/** Les colonnes de `contacts` ne portent pas toutes le nom du champ de fiche. */
const COLONNE_CONTACT = { adresse: 'address' }

export const LIBELLE_IMPOTS = { france: 'En France', etranger: 'À l’étranger' }

/** Une valeur telle qu'on la montre : un booléen nu ne dit rien à personne. */
export function afficherChamp(key, v) {
  if (v == null || v === '') return null
  if (key === 'abattement_forfaitaire') return v ? 'Oui' : 'Non'
  if (key === 'impots_pays') return LIBELLE_IMPOTS[v] || v
  if (key === 'date_naissance' || key === 'visite_medicale_le') {
    const d = new Date(v)
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('fr-FR')
  }
  return String(v)
}

/** L'adresse se juge d'un bloc : quatre colonnes, une seule décision. */
function valeurFiche(fiche, key) {
  if (key === 'adresse') {
    return [fiche.adresse, fiche.code_postal, fiche.ville, fiche.pays]
      .filter(Boolean)
      .join(', ') || null
  }
  return fiche?.[key] ?? null
}

function valeurActuelle(contact, key) {
  if (key === 'adresse') {
    return [contact?.address, contact?.code_postal, contact?.ville, contact?.pays]
      .filter(Boolean)
      .join(', ') || null
  }
  return contact?.[COLONNE_CONTACT[key] || key] ?? null
}

// Un IBAN et un numéro de sécu se lisent par groupes, et la base les stocke
// collés : comparer tel quel ferait crier au conflit sur une mise en forme.
const SANS_ESPACES = new Set(['iban', 'numero_secu', 'numero_conges_spectacles'])

/** Pour comparer, pas pour montrer. */
const comparable = (key, v) => {
  if (typeof v === 'boolean') return String(v)
  const t = String(v).trim().toLowerCase()
  return SANS_ESPACES.has(key) ? t.replace(/\s+/g, '') : t.replace(/\s+/g, ' ')
}

/**
 * Compare une fiche reçue à ce qu'on a déjà, champ par champ.
 *
 * Trois états, et c'est toute la logique d'arbitrage :
 *   · 'nouveau'  — la fiche remplit un trou, rien à décider ;
 *   · 'conflit'  — la fiche dit autre chose que ce qui est enregistré ;
 *   · 'identique'— rien à faire.
 *
 * @returns {Array<{key, label, propose, actuel, etat}>}
 */
export function comparerFiche(fiche, contact) {
  return CHAMPS_FICHE.map(({ key, label }) => {
    const brut = valeurFiche(fiche, key)
    const avant = contact ? valeurActuelle(contact, key) : null
    let etat = 'identique'
    if (brut == null || brut === '') etat = 'vide'
    else if (avant == null || avant === '') etat = 'nouveau'
    else if (comparable(key, avant) !== comparable(key, brut)) etat = 'conflit'
    return {
      key,
      label,
      propose: afficherChamp(key, brut),
      actuel: afficherChamp(key, avant),
      etat,
    }
  }).filter((c) => c.etat !== 'vide')
}

// ─── Côté public : aucune lecture d'annuaire ────────────────────────────────

/** Ce que le formulaire a le droit de savoir : pour qui, pour quoi. */
export async function ficheContexte(token) {
  const { data, error } = await supabase.rpc('embauche_fiche_contexte', { p_token: token })
  if (error) throw error
  return data
}

/**
 * Dépose une fiche. Ne renvoie qu'un accusé : pas d'identifiant exploitable,
 * rien sur l'état de l'annuaire.
 */
export async function ficheSoumettre(token, fiche) {
  const { data, error } = await supabase.rpc('embauche_fiche_soumettre', {
    p_token: token,
    p_fiche: fiche,
  })
  if (error) throw error
  return data
}

/**
 * Téléverse une pièce depuis le formulaire public. Le chemin commence par
 * l'ID du token, jamais par le token lui-même : c'est ce que la policy
 * storage vérifie, et le secret ne se retrouve pas dans un nom d'objet.
 */
export const TAILLE_MAX_PIECE = 10 * 1024 * 1024

/**
 * « new row violates row-level security policy » n'apprend rien à quelqu'un
 * qui voulait juste envoyer la photo de sa carte d'identité. On traduit en ce
 * qu'il peut faire, et on garde le reste pour la console.
 */
function messageDepot(error) {
  const m = (error?.message || '').toLowerCase()
  if (m.includes('row-level security') || m.includes('unauthorized') || m.includes('403')) {
    return 'Le dépôt a été refusé : votre lien a peut-être expiré. Demandez-en un nouveau à la production.'
  }
  if (m.includes('size') || m.includes('large') || m.includes('413')) {
    return 'Le fichier est trop lourd. La limite est de 10 Mo.'
  }
  if (m.includes('mime') || m.includes('type')) {
    return 'Ce format de fichier n’est pas accepté. Une photo ou un PDF.'
  }
  if (m.includes('fetch') || m.includes('network')) {
    return 'La connexion a lâché pendant l’envoi. Réessayez.'
  }
  console.error('[fiches] dépôt:', error)
  return 'L’envoi du fichier a échoué.'
}

// Une photo prise au téléphone arrive souvent sans type déclaré, et le
// navigateur envoie alors application/octet-stream. On le déduit de
// l'extension plutôt que de laisser passer un type que personne ne saura
// rouvrir ensuite.
const MIMES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic',
  heif: 'image/heic', webp: 'image/webp', pdf: 'application/pdf',
}

export async function ficheUpload(tokenId, file) {
  if (!tokenId) throw new Error('lien incomplet, rouvrez la page')
  if (file.size > TAILLE_MAX_PIECE) {
    throw new Error(
      `${file.name} fait ${(file.size / 1048576).toFixed(1)} Mo, la limite est de 10 Mo.`,
    )
  }
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().slice(0, 8)
  // randomUUID n'existe qu'en contexte sécurisé : le repli évite un plantage
  // sec si la page est servie en clair quelque part.
  const unique =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const path = `${tokenId}/${unique}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type || MIMES[ext] || 'application/octet-stream',
  })
  if (error) throw new Error(messageDepot(error))
  return { path, nom: file.name, type: file.type || null, taille: file.size }
}

// ─── Côté Desk ──────────────────────────────────────────────────────────────

const TOKEN_SELECT = `
  id, dossier_id, embauche_id, token, label, created_at, revoked_at,
  expires_at, usage_count, usage_max, last_used_at
`

/** Les liens vivants d'un dossier. */
export async function listTokens(dossierId) {
  if (!dossierId) return []
  const { data, error } = await supabase
    .from('embauche_fiche_tokens')
    .select(TOKEN_SELECT)
    .eq('dossier_id', dossierId)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
  if (error) {
    console.error('[fiches] listTokens:', error)
    return []
  }
  return data || []
}

/** Chaîne imprévisible et lisible dans une URL. */
function nouveauToken() {
  const octets = crypto.getRandomValues(new Uint8Array(24))
  return [...octets].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 40)
}

/**
 * Crée un lien. `embaucheId` nul = lien général, diffusable.
 *
 * Un lien personnel remplace le précédent : garder deux liens vivants pour
 * la même personne ne sert qu'à ne plus savoir lequel on a envoyé.
 */
export async function creerToken({ orgId, dossierId, embaucheId = null, jours = 30, label = null }) {
  if (embaucheId) {
    await supabase
      .from('embauche_fiche_tokens')
      .update({ revoked_at: new Date().toISOString() })
      .eq('embauche_id', embaucheId)
      .is('revoked_at', null)
  }
  const expire = new Date()
  expire.setDate(expire.getDate() + jours)
  const { data, error } = await supabase
    .from('embauche_fiche_tokens')
    .insert({
      org_id: orgId,
      dossier_id: dossierId,
      embauche_id: embaucheId,
      token: nouveauToken(),
      label,
      expires_at: expire.toISOString(),
    })
    .select(TOKEN_SELECT)
    .single()
  if (error) throw error
  return data
}

export async function revoquerToken(id) {
  const { error } = await supabase
    .from('embauche_fiche_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}

export const urlFiche = (token) => `${window.location.origin}/fiche/${token}`

const FICHE_SELECT = `
  id, dossier_id, token_id, embauche_id, nom, prenom, email, telephone,
  genre, date_naissance, lieu_naissance, numero_secu,
  numero_conges_spectacles, visite_medicale_le, impots_pays,
  abattement_forfaitaire, iban, bic, adresse, code_postal, ville, pays,
  pieces, statut, contact_id, traite_le, created_at
`

/** Les fiches d'un dossier, les plus récentes d'abord. */
export async function listFiches(dossierId) {
  if (!dossierId) return []
  const { data, error } = await supabase
    .from('embauche_fiches')
    .select(FICHE_SELECT)
    .eq('dossier_id', dossierId)
    .order('created_at', { ascending: false })
  if (error) {
    console.error('[fiches] listFiches:', error)
    return []
  }
  return data || []
}

/** Combien attendent, tous dossiers confondus : c'est ce que porte la pastille. */
export async function compterEnAttente(orgId) {
  if (!orgId) return 0
  const { count, error } = await supabase
    .from('embauche_fiches')
    .select('id', { count: 'exact', head: true })
    .eq('org_id', orgId)
    .eq('statut', 'en_attente')
  if (error) {
    console.error('[fiches] compterEnAttente:', error)
    return 0
  }
  return count || 0
}

/**
 * Candidats d'annuaire pour une fiche reçue. L'email d'abord, c'est la seule
 * clé fiable ; le nom ensuite, qui propose sans affirmer.
 */
export async function rapprocher(fiche, orgId) {
  if (!orgId) return []
  const ors = []
  if (fiche.email) ors.push(`email.ilike.${fiche.email}`)
  if (fiche.nom) ors.push(`nom.ilike.${fiche.nom}`)
  if (ors.length === 0) return []

  const { data, error } = await supabase
    .from('contacts')
    .select(
      'id, nom, prenom, email, telephone, genre, date_naissance, lieu_naissance, ' +
        'numero_secu, numero_conges_spectacles, visite_medicale_le, impots_pays, ' +
        'abattement_forfaitaire, iban, bic, address, code_postal, ville, pays',
    )
    .eq('org_id', orgId)
    .or(ors.join(','))
    .limit(20)
  if (error) {
    console.error('[fiches] rapprocher:', error)
    return []
  }
  const parEmail = (c) =>
    fiche.email && c.email && c.email.toLowerCase() === fiche.email.toLowerCase()
  return (data || [])
    .map((c) => ({ contact: c, parEmail: parEmail(c) }))
    .sort((a, b) => Number(b.parEmail) - Number(a.parEmail))
}

/** Fait entrer la fiche dans l'annuaire, champ par champ. */
export async function appliquerFiche(ficheId, contactId, champs) {
  const { data, error } = await supabase.rpc('embauche_fiche_appliquer', {
    p_fiche_id: ficheId,
    p_contact_id: contactId,
    p_champs: champs,
  })
  if (error) throw error
  return data
}

export async function ignorerFiche(ficheId) {
  const { error } = await supabase
    .from('embauche_fiches')
    .update({ statut: 'ignoree', traite_le: new Date().toISOString() })
    .eq('id', ficheId)
  if (error) throw error
}

/**
 * Efface les pièces d'une fiche. Postgres ne sait pas supprimer un objet de
 * stockage : c'est ici que la purge se fait réellement.
 */
export async function purgerPieces(fiche) {
  const chemins = (fiche?.pieces || []).map((p) => p.path).filter(Boolean)
  if (chemins.length === 0) return 0
  const { error } = await supabase.storage.from(BUCKET).remove(chemins)
  if (error) throw error
  await supabase.from('embauche_fiches').update({ pieces: [] }).eq('id', fiche.id)
  return chemins.length
}

/**
 * Supprime une fiche pour de bon, pièces comprises.
 *
 * « Ignorer » garde une trace, ce qui est le bon défaut : une fiche écartée
 * par erreur se retrouve. Mais une fiche de test, un doublon ou ce qu'un lien
 * diffusé trop largement a ramené n'ont aucune raison de rester. Les objets
 * de stockage partent d'abord : une fois la ligne effacée, plus personne ne
 * sait quels fichiers lui appartenaient.
 */
export async function supprimerFiche(fiche) {
  await purgerPieces(fiche)
  const { error } = await supabase.from('embauche_fiches').delete().eq('id', fiche.id)
  if (error) throw error
}

/** Lien signé et temporaire vers une pièce : le bucket est privé. */
export async function urlPiece(path, secondes = 300) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, secondes)
  if (error) throw error
  return data?.signedUrl || null
}
