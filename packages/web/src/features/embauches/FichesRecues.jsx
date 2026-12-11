// ════════════════════════════════════════════════════════════════════════════
// FichesRecues — le lien qu'on envoie, et ce qui revient
// ════════════════════════════════════════════════════════════════════════════
//
// Un seul écran pour les deux bouts du geste : générer le lien, puis traiter
// ce qu'il rapporte. Les séparer obligerait à chercher dans deux endroits
// une information qui ne vit qu'en une seule fois.
//
// Une fiche reçue n'a RIEN écrit dans l'annuaire. C'est ici qu'elle y entre,
// champ par champ :
//   · ce qui remplit un trou est coché d'office, il n'y a rien à arbitrer ;
//   · ce qui contredit une valeur enregistrée est décoché, avec l'ancienne
//     et la nouvelle côte à côte.
//
// Cf. lib/embauchesFiches.js et la migration 20261209a.
// ════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, Check, Copy, Link2, Loader2, Paperclip, Plus, Trash2, UserPlus, X,
} from 'lucide-react'
import { notify } from '../../lib/notify'
import { confirm } from '../../lib/confirm'
import { createContactQuick } from '../../lib/crew'
import { nomEmbauche, estAPourvoir } from '../../lib/embauches'
import {
  appliquerFiche, comparerFiche, creerToken, ignorerFiche,
  listFiches, listTokens, rapprocher, revoquerToken, supprimerFiche,
  urlFiche, urlPiece,
} from '../../lib/embauchesFiches'
import { Case } from './ui'

const ROLE_PIECE = { rib: 'RIB', identite: 'Identité', autre: '' }

const dateFr = (iso) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) : ''

function copier(texte, message) {
  navigator.clipboard
    .writeText(texte)
    .then(() => notify.success(message))
    .catch(() => notify.error('Copie impossible. Le lien est affiché, il reste sélectionnable.'))
}

// ─── Le lien ────────────────────────────────────────────────────────────────

function BlocLien({ dossier, orgId, embauches, tokens, onChange }) {
  const [travail, setTravail] = useState(false)
  const general = tokens.find((t) => !t.embauche_id) || null
  const parEmbauche = useMemo(
    () => new Map(tokens.filter((t) => t.embauche_id).map((t) => [t.embauche_id, t])),
    [tokens],
  )

  async function creer(embaucheId = null) {
    setTravail(true)
    try {
      const t = await creerToken({ orgId, dossierId: dossier.id, embaucheId })
      copier(urlFiche(t.token), 'Lien copié.')
      onChange()
    } catch (err) {
      notify.error('Création du lien : ' + (err?.message || err))
    } finally {
      setTravail(false)
    }
  }

  async function revoquer(id) {
    if (!(await confirm({
      title: 'Retirer ce lien ?',
      message: 'Il cessera de fonctionner immédiatement. Les fiches déjà reçues sont conservées.',
      confirmLabel: 'Retirer',
      danger: true,
    }))) return
    try {
      await revoquerToken(id)
      onChange()
    } catch (err) {
      notify.error('Retrait : ' + (err?.message || err))
    }
  }

  // Personne à relancer : ceux qui ne sont pas des postes à pourvoir.
  const gens = embauches.filter((e) => !estAPourvoir(e))

  return (
    <div
      className="rounded-xl p-4"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <h3 className="text-sm font-bold" style={{ color: 'var(--txt)' }}>
        Le lien à envoyer
      </h3>
      <p className="text-[11px] mt-0.5" style={{ color: 'var(--txt-3)' }}>
        La page ne montre rien de ce qui est déjà enregistré, elle ne sait que
        recevoir. Rien n’entre dans l’annuaire sans passer par vous.
      </p>

      {general ? (
        <div className="mt-3 flex items-center gap-2">
          <code
            className="flex-1 text-[11px] px-3 py-2 rounded-lg truncate"
            style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
          >
            {urlFiche(general.token)}
          </code>
          <button
            type="button"
            onClick={() => copier(urlFiche(general.token), 'Lien copié.')}
            className="px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5"
            style={{ background: 'var(--blue-solid)', color: '#fff' }}
          >
            <Copy className="w-3.5 h-3.5" />
            Copier
          </button>
          <button
            type="button"
            onClick={() => revoquer(general.id)}
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ color: 'var(--txt-3)' }}
            aria-label="Retirer le lien général"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={travail}
          onClick={() => creer(null)}
          className="mt-3 px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          style={{ background: 'var(--blue-solid)', color: '#fff' }}
        >
          {travail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
          Créer le lien du dossier
        </button>
      )}

      {general && (
        <p className="text-[10px] mt-2" style={{ color: 'var(--txt-3)' }}>
          Valable jusqu’au {new Date(general.expires_at).toLocaleDateString('fr-FR')} ·{' '}
          {general.usage_count} fiche{general.usage_count > 1 ? 's' : ''} reçue
          {general.usage_count > 1 ? 's' : ''}
        </p>
      )}

      {gens.length > 0 && (
        <details className="mt-3">
          <summary
            className="text-[11px] cursor-pointer select-none"
            style={{ color: 'var(--txt-3)' }}
          >
            Un lien pour quelqu’un en particulier ({gens.length})
          </summary>
          <ul className="mt-2 space-y-1">
            {gens.map((e) => {
              const t = parEmbauche.get(e.id)
              return (
                <li key={e.id} className="flex items-center gap-2 text-xs">
                  <span className="flex-1 truncate" style={{ color: 'var(--txt-2)' }}>
                    {nomEmbauche(e)}
                  </span>
                  {t ? (
                    <button
                      type="button"
                      onClick={() => copier(urlFiche(t.token), `Lien de ${nomEmbauche(e)} copié.`)}
                      className="px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1"
                      style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
                    >
                      <Copy className="w-3 h-3" />
                      Copier
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={travail}
                      onClick={() => creer(e.id)}
                      className="px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 disabled:opacity-50"
                      style={{ color: 'var(--blue)' }}
                    >
                      <Plus className="w-3 h-3" />
                      Créer
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </details>
      )}
    </div>
  )
}

// ─── Une fiche reçue ────────────────────────────────────────────────────────

function Fiche({ fiche, orgId, embauches, onTraitee }) {
  const [candidats, setCandidats] = useState([])
  const [contactId, setContactId] = useState(fiche.contact_id || null)
  const [retenus, setRetenus] = useState(null) // Set, null tant qu'on compare
  const [travail, setTravail] = useState(false)

  const contact = candidats.find((c) => c.contact.id === contactId)?.contact || null

  // Le rapprochement d'abord : sans lui, on ne sait pas si un champ est un
  // trou qu'on remplit ou une valeur qu'on écrase.
  useEffect(() => {
    let vivant = true
    rapprocher(fiche, orgId).then((liste) => {
      if (!vivant) return
      setCandidats(liste)
      // Le lien personnel a déjà tranché ; sinon l'email, et lui seul.
      const parLien = fiche.embauche_id
        ? embauches.find((e) => e.id === fiche.embauche_id)?.contact_id
        : null
      const sur = parLien || liste.find((c) => c.parEmail)?.contact?.id || null
      setContactId((prev) => prev || sur)
    })
    return () => {
      vivant = false
    }
  }, [fiche, orgId, embauches])

  const champs = useMemo(() => comparerFiche(fiche, contact), [fiche, contact])

  // Ce qui ne contredit rien est coché d'office : il n'y a pas de décision à
  // prendre sur un trou qu'on remplit.
  useEffect(() => {
    setRetenus(new Set(champs.filter((c) => c.etat !== 'conflit').map((c) => c.key)))
  }, [champs])

  const conflits = champs.filter((c) => c.etat === 'conflit').length

  async function appliquer() {
    setTravail(true)
    try {
      let cible = contactId
      if (!cible) {
        const nouveau = await createContactQuick(orgId, {
          nom: fiche.nom,
          prenom: fiche.prenom,
          email: fiche.email,
          telephone: fiche.telephone,
        })
        cible = nouveau.id
      }
      await appliquerFiche(fiche.id, cible, [...(retenus || [])])
      notify.success('Fiche appliquée.')
      onTraitee()
    } catch (err) {
      console.error('[fiches] appliquer:', err)
      notify.error('Application : ' + (err?.message || err))
    } finally {
      setTravail(false)
    }
  }

  async function supprimer() {
    if (!(await confirm({
      title: 'Supprimer cette fiche ?',
      message:
        'Elle disparaîtra avec ses pièces jointes, sans trace. Pour la mettre de '
        + 'côté sans l’effacer, utilisez « Ignorer ».',
      confirmLabel: 'Supprimer',
      danger: true,
    }))) return
    try {
      await supprimerFiche(fiche)
      onTraitee()
    } catch (err) {
      notify.error('Suppression : ' + (err?.message || err))
    }
  }

  async function ignorer() {
    if (!(await confirm({
      title: 'Ignorer cette fiche ?',
      message: 'Elle reste consultable mais n’alimentera pas l’annuaire.',
      confirmLabel: 'Ignorer',
    }))) return
    try {
      await ignorerFiche(fiche.id)
      onTraitee()
    } catch (err) {
      notify.error('Enregistrement : ' + (err?.message || err))
    }
  }

  async function ouvrirPiece(p) {
    try {
      const url = await urlPiece(p.path)
      if (url) window.open(url, '_blank', 'noopener')
    } catch (err) {
      notify.error('Ouverture : ' + (err?.message || err))
    }
  }

  return (
    <div
      className="rounded-xl p-4"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate" style={{ color: 'var(--txt)' }}>
            {[fiche.prenom, fiche.nom].filter(Boolean).join(' ')}
          </p>
          <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
            {fiche.email || 'sans email'} · reçue le {dateFr(fiche.created_at)}
            {fiche.embauche_id ? ' · lien personnel' : ' · lien du dossier'}
          </p>
        </div>
        {conflits > 0 && (
          <span
            className="flex items-center gap-1 text-[11px] font-medium"
            style={{ color: 'var(--amber)' }}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            {conflits} valeur{conflits > 1 ? 's' : ''} différente{conflits > 1 ? 's' : ''}
          </span>
        )}
      </div>

      {/* Qui est-ce ? */}
      <div className="mt-3">
        <span className="block text-[10px] uppercase tracking-wide mb-1" style={{ color: 'var(--txt-3)' }}>
          Rattacher à
        </span>
        <div className="flex flex-wrap gap-1.5">
          {candidats.map(({ contact: c, parEmail }) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setContactId(c.id)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium"
              style={{
                background: contactId === c.id ? 'var(--blue-bg)' : 'var(--bg-elev)',
                color: contactId === c.id ? 'var(--blue)' : 'var(--txt-2)',
              }}
              title={parEmail ? 'Même email' : 'Même nom'}
            >
              {[c.prenom, c.nom].filter(Boolean).join(' ')}
              {parEmail && ' ·'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setContactId(null)}
            className="px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1"
            style={{
              background: contactId === null ? 'var(--blue-bg)' : 'var(--bg-elev)',
              color: contactId === null ? 'var(--blue)' : 'var(--txt-2)',
            }}
          >
            <UserPlus className="w-3 h-3" />
            Nouvelle fiche annuaire
          </button>
        </div>
      </div>

      {/* Champ par champ */}
      {champs.length > 0 && (
        <ul className="mt-3 space-y-1">
          {champs.map((c) => {
            const coche = retenus?.has(c.key) ?? false
            return (
              <li key={c.key} className="flex items-start gap-2 text-xs">
                <span className="mt-0.5 shrink-0">
                  <Case
                    actif={coche}
                    label={`Retenir ${c.label}`}
                    onChange={() =>
                      setRetenus((prev) => {
                        const s = new Set(prev)
                        if (s.has(c.key)) s.delete(c.key)
                        else s.add(c.key)
                        return s
                      })
                    }
                  />
                </span>
                <span className="w-40 shrink-0 truncate" style={{ color: 'var(--txt-3)' }}>
                  {c.label}
                </span>
                <span className="flex-1 min-w-0">
                  {/* Ce qui est déjà identique n'apporte rien à la décision :
                      il reste lisible mais ne tire pas l'œil. */}
                  <span
                    className="break-words"
                    style={{ color: c.etat === 'identique' ? 'var(--txt-3)' : 'var(--txt)' }}
                  >
                    {c.propose}
                  </span>
                  {c.etat === 'conflit' && (
                    <span className="block text-[11px]" style={{ color: 'var(--amber)' }}>
                      remplace « {c.actuel} »
                    </span>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}

      {(fiche.pieces || []).length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {fiche.pieces.map((p) => (
            <button
              key={p.path}
              type="button"
              onClick={() => ouvrirPiece(p)}
              className="px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1.5"
              style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
            >
              <Paperclip className="w-3 h-3" />
              {/* Le formulaire fait nommer la place, donc on sait lequel des
                  fichiers est le RIB sans avoir à l'ouvrir. */}
              {ROLE_PIECE[p.role] && (
                <span className="font-semibold" style={{ color: 'var(--txt)' }}>
                  {ROLE_PIECE[p.role]}
                </span>
              )}
              <span className="truncate max-w-[160px]">{p.nom}</span>
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          disabled={travail || (retenus?.size ?? 0) === 0}
          onClick={appliquer}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"
          style={{ background: 'var(--blue-solid)', color: '#fff' }}
        >
          {travail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          {contactId ? 'Appliquer' : 'Créer et appliquer'}
        </button>
        <button
          type="button"
          onClick={ignorer}
          className="px-3 py-1.5 rounded-lg text-xs font-medium"
          style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
        >
          Ignorer
        </button>
        <button
          type="button"
          onClick={supprimer}
          className="ml-auto w-7 h-7 rounded-lg flex items-center justify-center"
          style={{ color: 'var(--txt-3)' }}
          title="Supprimer la fiche et ses pièces"
          aria-label="Supprimer la fiche"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}

// ─── Le panneau ─────────────────────────────────────────────────────────────

export default function FichesRecues({ dossier, orgId, embauches = [], onClose, onApplique }) {
  const [tokens, setTokens] = useState([])
  const [fiches, setFiches] = useState([])
  const [chargement, setChargement] = useState(true)

  const charger = useCallback(async () => {
    setChargement(true)
    const [t, f] = await Promise.all([listTokens(dossier.id), listFiches(dossier.id)])
    setTokens(t)
    setFiches(f)
    setChargement(false)
  }, [dossier.id])

  useEffect(() => {
    charger()
  }, [charger])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Appliquée ou ignorée, une fiche reste dans la liste. Pour une fiche de
  // test ou un doublon, ce n'est pas une trace, c'est un résidu.
  async function effacer(f) {
    if (!(await confirm({
      title: 'Supprimer cette fiche ?',
      message: 'Elle disparaîtra avec ses pièces jointes, sans trace.',
      confirmLabel: 'Supprimer',
      danger: true,
    }))) return
    try {
      await supprimerFiche(f)
      charger()
    } catch (err) {
      notify.error('Suppression : ' + (err?.message || err))
    }
  }

  const attente = fiches.filter((f) => f.statut === 'en_attente')
  const traitees = fiches.filter((f) => f.statut !== 'en_attente')

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 sm:p-8 overflow-y-auto"
      style={{ background: 'rgba(0,0,0,.5)' }}
      onClick={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div
        className="w-full max-w-2xl rounded-2xl p-5 space-y-4"
        style={{ background: 'var(--bg)', border: '1px solid var(--brd)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--txt)' }}>
              Fiches intermittents
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
              {dossier.nom}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <BlocLien
          dossier={dossier}
          orgId={orgId}
          embauches={embauches}
          tokens={tokens}
          onChange={charger}
        />

        {chargement ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--txt-3)' }} />
          </div>
        ) : (
          <>
            {attente.length === 0 && (
              <p className="text-xs py-6 text-center" style={{ color: 'var(--txt-3)' }}>
                Aucune fiche en attente.
              </p>
            )}
            {attente.map((f) => (
              <Fiche
                key={f.id}
                fiche={f}
                orgId={orgId}
                embauches={embauches}
                onTraitee={() => {
                  charger()
                  onApplique?.()
                }}
              />
            ))}

            {traitees.length > 0 && (
              <details>
                <summary
                  className="text-[11px] cursor-pointer select-none"
                  style={{ color: 'var(--txt-3)' }}
                >
                  Déjà traitées ({traitees.length})
                </summary>
                <ul className="mt-2 space-y-1">
                  {traitees.map((f) => (
                    <li key={f.id} className="text-xs flex items-center gap-2">
                      <span className="flex-1 truncate" style={{ color: 'var(--txt-2)' }}>
                        {[f.prenom, f.nom].filter(Boolean).join(' ')}
                      </span>
                      <span style={{ color: 'var(--txt-3)' }}>
                        {f.statut === 'appliquee' ? 'appliquée' : 'ignorée'} le{' '}
                        {dateFr(f.traite_le)}
                      </span>
                      <button
                        type="button"
                        onClick={() => effacer(f)}
                        className="w-6 h-6 rounded flex items-center justify-center shrink-0"
                        style={{ color: 'var(--txt-3)' }}
                        aria-label={`Supprimer la fiche de ${f.nom}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  )
}
