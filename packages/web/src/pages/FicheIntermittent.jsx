// ════════════════════════════════════════════════════════════════════════════
// FicheIntermittent — /fiche/:token, la page que remplit l'intermittent
// ════════════════════════════════════════════════════════════════════════════
//
// Page publique, sans compte. Elle n'existe que pour ÉCRIRE : elle ne relit
// jamais l'annuaire, n'affiche jamais ce qui y est déjà enregistré, et ne
// dit pas si l'email saisi y est connu. Un lien qui circule au-delà du
// groupe auquel il était destiné ne donne donc accès à rien.
//
// Deux liens arrivent ici :
//   · général   — diffusable, la personne se nomme elle-même ;
//   · personnel — le nom est déjà connu, elle n'a plus qu'à compléter.
//
// Ce qui est tapé n'entre pas dans l'annuaire : la production reçoit la
// fiche et l'applique. Le dire à l'écran évite la question.
// ════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  AlertCircle, Check, FileUp, Loader2, Lock, Paperclip, Send, X,
} from 'lucide-react'
import { ficheContexte, ficheSoumettre, ficheUpload } from '../lib/embauchesFiches'
import { pickOrgLogo } from '../lib/branding'
import SharePageFooter from '../components/share/SharePageFooter'

const MAX_PIECES = 6

const champStyle = {
  background: 'var(--bg)',
  border: '1px solid var(--brd)',
  color: 'var(--txt)',
}

function Champ({ label, aide, obligatoire, children }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-medium mb-1" style={{ color: 'var(--txt-2)' }}>
        {label}
        {obligatoire && <span style={{ color: 'var(--red)' }}> *</span>}
      </span>
      {children}
      {aide && (
        <span className="block text-[10px] mt-1" style={{ color: 'var(--txt-3)' }}>
          {aide}
        </span>
      )}
    </label>
  )
}

function Texte({ valeur, onChange, type = 'text', ...rest }) {
  return (
    <input
      type={type}
      value={valeur || ''}
      onChange={(e) => onChange(e.target.value)}
      className="w-full text-sm px-3 py-2 rounded-lg outline-none"
      style={champStyle}
      {...rest}
    />
  )
}

function Section({ titre, sous, children }) {
  return (
    <section
      className="rounded-xl p-4 sm:p-5"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <h2 className="text-sm font-bold" style={{ color: 'var(--txt)' }}>
        {titre}
      </h2>
      {sous && (
        <p className="text-[11px] mt-0.5 mb-3" style={{ color: 'var(--txt-3)' }}>
          {sous}
        </p>
      )}
      <div className={`grid gap-3 sm:grid-cols-2 ${sous ? '' : 'mt-3'}`}>{children}</div>
    </section>
  )
}

/** Un numéro de sécu français fait 13 chiffres plus 2 de clé. */
function secuDouteux(v) {
  if (!v) return false
  const net = v.replace(/\s/g, '').toUpperCase()
  return !/^[12]\d{2}(0\d|1[0-2]|[2-9]\d)(\d{2}|2[AB])\d{6}(\d{2})?$/.test(net)
}

function ibanDouteux(v) {
  if (!v) return false
  const net = v.replace(/\s/g, '').toUpperCase()
  return !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(net)
}

export default function FicheIntermittent() {
  const { token } = useParams()
  const [ctx, setCtx] = useState(null)
  const [erreur, setErreur] = useState(null)
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [envoyee, setEnvoyee] = useState(false)
  const [pieces, setPieces] = useState([])
  const [televersement, setTeleversement] = useState(false)
  const fileRef = useRef(null)

  // Le pays n'était qu'un placeholder : il avait l'air rempli et ne partait
  // jamais. Une valeur, modifiable.
  const [f, setF] = useState({ pays: 'France' })
  const set = (k, v) => setF((prev) => ({ ...prev, [k]: v }))

  useEffect(() => {
    let vivant = true
    ficheContexte(token)
      .then((data) => {
        if (!vivant) return
        setCtx(data)
        setErreur(null)
        // Lien personnel : le nom est déjà connu, autant ne pas le refaire
        // taper. Il reste modifiable, un prénom d'usage n'est pas un état civil.
        if (data?.destinataire) {
          const bouts = data.destinataire.trim().split(/\s+/)
          setF((prev) => ({
            ...prev,
            prenom: bouts.length > 1 ? bouts[0] : '',
            nom: bouts.length > 1 ? bouts.slice(1).join(' ') : data.destinataire,
          }))
        }
      })
      .catch((err) => {
        if (vivant) setErreur(err?.message || String(err))
      })
      .finally(() => {
        if (vivant) setChargement(false)
      })
    return () => {
      vivant = false
    }
  }, [token])

  const ajouterPieces = useCallback(
    async (liste) => {
      const restants = MAX_PIECES - pieces.length
      const fichiers = [...liste].slice(0, Math.max(0, restants))
      if (fichiers.length === 0) return
      setTeleversement(true)
      try {
        const ajoutees = []
        for (const file of fichiers) {
          ajoutees.push(await ficheUpload(ctx.token_id, file))
        }
        setPieces((prev) => [...prev, ...ajoutees])
      } catch (err) {
        setErreur(`Envoi du fichier : ${err?.message || err}`)
      } finally {
        setTeleversement(false)
        if (fileRef.current) fileRef.current.value = ''
      }
    },
    [ctx, pieces.length],
  )

  async function envoyer(e) {
    e.preventDefault()
    if (envoi) return
    if (!f.nom?.trim()) {
      setErreur('Il faut au moins un nom.')
      return
    }
    setErreur(null)
    setEnvoi(true)
    try {
      await ficheSoumettre(token, { ...f, pieces })
      setEnvoyee(true)
    } catch (err) {
      setErreur(err?.message || String(err))
    } finally {
      setEnvoi(false)
    }
  }

  if (chargement) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--txt-3)' }} />
      </div>
    )
  }

  if (!ctx) {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-6"
        style={{ background: 'var(--bg)', color: 'var(--txt)' }}
      >
        <div className="max-w-md text-center">
          <AlertCircle className="w-8 h-8 mx-auto mb-3" style={{ color: 'var(--amber)' }} />
          <p className="text-sm font-semibold">Ce lien n’est plus valable</p>
          <p className="text-xs mt-2" style={{ color: 'var(--txt-3)' }}>
            Il a expiré ou il a été retiré. Demandez-en un nouveau à la production.
          </p>
        </div>
      </div>
    )
  }

  const org = ctx.org || {}
  const logo = pickOrgLogo(org, 'banner')
  const pour = ctx.projet?.nom || ctx.dossier?.nom

  if (envoyee) {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-6"
        style={{ background: 'var(--bg)', color: 'var(--txt)' }}
      >
        <div className="max-w-md text-center">
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4"
            style={{ background: 'rgba(0,200,117,.12)' }}
          >
            <Check className="w-6 h-6" style={{ color: 'var(--green)' }} />
          </div>
          <p className="text-base font-bold">C’est envoyé</p>
          <p className="text-xs mt-2 leading-relaxed" style={{ color: 'var(--txt-3)' }}>
            {org.display_name || org.legal_name || 'La production'} a reçu votre fiche.
            Vous n’avez rien d’autre à faire. Si vous vous êtes trompé, remplissez-la
            à nouveau avec le même lien : c’est la dernière qui compte.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)', color: 'var(--txt)' }}>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        {logo ? (
          <img src={logo} alt={org.display_name || ''} className="h-7 mb-6 object-contain" />
        ) : (
          <p className="text-sm font-bold mb-6">{org.display_name || org.legal_name}</p>
        )}

        <h1 className="text-xl sm:text-2xl font-bold">Fiche intermittent</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--txt-2)' }}>
          {pour ? `Pour ${pour}` : 'Pour votre prochain contrat'}
          {ctx.destinataire ? ` · ${ctx.destinataire}` : ''}
        </p>

        <div
          className="mt-5 rounded-xl px-4 py-3 text-xs leading-relaxed flex gap-2.5"
          style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--txt-3)' }} />
          <span style={{ color: 'var(--txt-2)' }}>
            Ces informations servent à établir votre contrat et votre paie. Elles
            partent directement à {org.display_name || org.legal_name || 'la production'} et
            ne sont visibles de personne d’autre. Cette page n’affiche rien de ce qui
            est déjà enregistré : elle ne sait que recevoir.
          </span>
        </div>

        {erreur && (
          <div
            className="mt-4 rounded-xl px-4 py-3 text-xs flex items-center gap-2"
            style={{ background: 'rgba(255,69,58,.1)', color: 'var(--red)' }}
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            {erreur}
          </div>
        )}

        <form onSubmit={envoyer} className="mt-5 space-y-4">
          <Section titre="Qui vous êtes">
            <Champ label="Nom" obligatoire>
              <Texte valeur={f.nom} onChange={(v) => set('nom', v)} autoComplete="family-name" />
            </Champ>
            <Champ label="Prénom">
              <Texte valeur={f.prenom} onChange={(v) => set('prenom', v)} autoComplete="given-name" />
            </Champ>
            <Champ label="Email" aide="C’est ce qui permet de vous reconnaître d’un projet à l’autre.">
              <Texte type="email" valeur={f.email} onChange={(v) => set('email', v)} autoComplete="email" />
            </Champ>
            <Champ label="Téléphone">
              <Texte type="tel" valeur={f.telephone} onChange={(v) => set('telephone', v)} autoComplete="tel" />
            </Champ>
          </Section>

          <Section
            titre="État civil"
            sous="Tel qu’il figure sur votre pièce d’identité : c’est ce que demande la déclaration d’embauche."
          >
            <Champ label="Nom de naissance" aide="Seulement s’il diffère de votre nom d’usage.">
              <Texte valeur={f.nom_naissance} onChange={(v) => set('nom_naissance', v)} />
            </Champ>
            <Champ label="Prénoms d’état civil" aide="Tous, dans l’ordre.">
              <Texte valeur={f.prenoms} onChange={(v) => set('prenoms', v)} />
            </Champ>
            <Champ label="Date de naissance">
              <Texte type="date" valeur={f.date_naissance} onChange={(v) => set('date_naissance', v)} />
            </Champ>
            <Champ label="Nationalité">
              <Texte valeur={f.nationalite} onChange={(v) => set('nationalite', v)} />
            </Champ>
            <Champ label="Commune de naissance">
              <Texte valeur={f.lieu_naissance} onChange={(v) => set('lieu_naissance', v)} />
            </Champ>
            <Champ label="Pays de naissance">
              <Texte valeur={f.pays_naissance} onChange={(v) => set('pays_naissance', v)} />
            </Champ>
            <div className="sm:col-span-2">
              <Champ
                label="Numéro de sécurité sociale"
                aide={
                  secuDouteux(f.num_secu)
                    ? 'Ce numéro ne ressemble pas à un numéro français. Vérifiez, ou laissez tel quel si le vôtre est étranger.'
                    : '15 chiffres, clé comprise.'
                }
              >
                <Texte
                  valeur={f.num_secu}
                  onChange={(v) => set('num_secu', v)}
                  inputMode="numeric"
                />
              </Champ>
            </div>
          </Section>

          <Section titre="Adresse">
            <div className="sm:col-span-2">
              <Champ label="Rue">
                <Texte valeur={f.adresse} onChange={(v) => set('adresse', v)} autoComplete="street-address" />
              </Champ>
            </div>
            <Champ label="Code postal">
              <Texte valeur={f.code_postal} onChange={(v) => set('code_postal', v)} autoComplete="postal-code" />
            </Champ>
            <Champ label="Ville">
              <Texte valeur={f.ville} onChange={(v) => set('ville', v)} />
            </Champ>
            <Champ label="Pays">
              <Texte valeur={f.pays} onChange={(v) => set('pays', v)} />
            </Champ>
          </Section>

          <Section titre="Virement" sous="C’est sur ce compte que partira votre salaire net.">
            <div className="sm:col-span-2">
              <Champ
                label="IBAN"
                aide={ibanDouteux(f.iban) ? 'Cet IBAN semble incomplet.' : null}
              >
                <Texte valeur={f.iban} onChange={(v) => set('iban', v)} placeholder="FR76 …" />
              </Champ>
            </div>
            <Champ label="BIC">
              <Texte valeur={f.bic} onChange={(v) => set('bic', v)} />
            </Champ>
          </Section>

          <section
            className="rounded-xl p-4 sm:p-5"
            style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
          >
            <h2 className="text-sm font-bold" style={{ color: 'var(--txt)' }}>
              Pièces
            </h2>
            <p className="text-[11px] mt-0.5 mb-3" style={{ color: 'var(--txt-3)' }}>
              Pièce d’identité, carte vitale, RIB. Photo ou PDF, {MAX_PIECES} au plus.
              Elles sont effacées dès que votre contrat est signé.
            </p>

            {pieces.length > 0 && (
              <ul className="space-y-1.5 mb-3">
                {pieces.map((p) => (
                  <li
                    key={p.path}
                    className="flex items-center gap-2 text-xs px-3 py-2 rounded-lg"
                    style={{ background: 'var(--bg-elev)' }}
                  >
                    <Paperclip className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--txt-3)' }} />
                    <span className="truncate flex-1">{p.nom}</span>
                    <button
                      type="button"
                      onClick={() => setPieces((prev) => prev.filter((x) => x.path !== p.path))}
                      aria-label={`Retirer ${p.nom}`}
                      style={{ color: 'var(--txt-3)' }}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {pieces.length < MAX_PIECES && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/heic,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => ajouterPieces(e.target.files)}
                />
                <button
                  type="button"
                  disabled={televersement}
                  onClick={() => fileRef.current?.click()}
                  className="px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                  style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
                >
                  {televersement ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileUp className="w-3.5 h-3.5" />
                  )}
                  Ajouter un fichier
                </button>
              </>
            )}
          </section>

          <button
            type="submit"
            disabled={envoi}
            className="w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
            style={{ background: org.brand_color || 'var(--blue)', color: '#fff' }}
          >
            {envoi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Envoyer ma fiche
          </button>
          <p className="text-[10px] text-center" style={{ color: 'var(--txt-3)' }}>
            Vous pourrez la renvoyer avec le même lien si vous vous êtes trompé.
          </p>
        </form>

        <SharePageFooter />
      </div>
    </div>
  )
}
