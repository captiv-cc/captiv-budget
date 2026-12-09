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

const PLACES = [
  { role: 'rib', label: 'Votre RIB', un: true },
  { role: 'identite', label: 'Pièce d’identité', aide: 'CNI ou passeport', un: true },
  { role: 'autre', label: 'Autre document', aide: 'copie CMB, attestation…' },
]

/**
 * Un numéro de sécu à quinze chiffres collés est illisible : impossible de
 * relire ce qu'on vient de taper, donc impossible de voir sa faute. On le
 * groupe à la saisie comme sur la carte vitale. La base le recolle, donc ça
 * ne change rien à ce qui est stocké.
 */
function formatSecu(v) {
  const n = (v || '').toUpperCase().replace(/[^0-9AB]/g, '').slice(0, 15)
  const bouts = [n.slice(0, 1), n.slice(1, 3), n.slice(3, 5), n.slice(5, 7), n.slice(7, 10), n.slice(10, 13), n.slice(13, 15)]
  return bouts.filter(Boolean).join(' ')
}

/** Même raison, par groupes de quatre comme sur un RIB. */
function formatIban(v) {
  const n = (v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 34)
  return n.replace(/(.{4})/g, '$1 ').trim()
}

/**
 * Le bouton principal prend la couleur de l'organisation. Quand cette couleur
 * est presque noire (ou presque blanche), le bouton disparaît dans la page ou
 * avale son propre texte. On ne fait confiance à une couleur qu'après l'avoir
 * mesurée.
 */
function accent(couleur) {
  const m = /^#?([0-9a-f]{6})$/i.exec((couleur || '').trim())
  if (!m) return { fond: 'var(--blue)', texte: '#fff' }
  const n = parseInt(m[1], 16)
  const canal = (c) => {
    const x = c / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  const L =
    0.2126 * canal((n >> 16) & 255) +
    0.7152 * canal((n >> 8) & 255) +
    0.0722 * canal(n & 255)
  if (L < 0.06) return { fond: 'var(--blue)', texte: '#fff' }
  return { fond: `#${m[1]}`, texte: L > 0.45 ? '#111' : '#fff' }
}

/** « du 24 au 30 novembre », « le 12 janvier 2027 » si l'année n'est pas celle-ci. */
function periodeFr(debut, fin) {
  if (!debut) return null
  const d = new Date(debut)
  const f = fin ? new Date(fin) : null
  const memeAn = d.getFullYear() === new Date().getFullYear()
  const opts = { day: 'numeric', month: 'long', ...(memeAn ? {} : { year: 'numeric' }) }
  const jour = (x) => x.toLocaleDateString('fr-FR', opts)
  if (!f || jour(f) === jour(d)) return `le ${jour(d)}`
  return `du ${d.toLocaleDateString('fr-FR', { day: 'numeric', ...(d.getMonth() === f.getMonth() ? {} : { month: 'long' }) })} au ${jour(f)}`
}

/** Ce qu'on compte pour la barre d'avancement : ce qui sert vraiment. */
const SUIVIS = [
  'nom', 'prenom', 'email', 'telephone', 'date_naissance', 'lieu_naissance',
  'genre', 'adresse', 'code_postal', 'ville', 'numero_secu', 'iban',
]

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
        <span className="block text-[11px] mt-1" style={{ color: 'var(--txt-2)', opacity: 0.8 }}>
          {aide}
        </span>
      )}
    </label>
  )
}

/**
 * `etat` colore la bordure sans jamais bloquer : 'doute' quand la valeur ne
 * ressemble pas à ce qu'on attend, 'ok' quand elle y ressemble. Un numéro
 * étranger reste saisissable, il est juste signalé.
 */
function Texte({ valeur, onChange, type = 'text', etat, ...rest }) {
  const bordure =
    etat === 'doute' ? 'var(--amber)' : etat === 'ok' ? 'var(--green)' : 'var(--brd)'
  return (
    <div className="relative">
      <input
        type={type}
        value={valeur || ''}
        onChange={(e) => onChange(e.target.value)}
        className="w-full text-sm px-3 py-2 rounded-lg outline-none transition-colors focus:border-[var(--blue)]"
        style={{ ...champStyle, border: `1px solid ${bordure}`, paddingRight: etat ? 32 : undefined }}
        {...rest}
      />
      {etat === 'ok' && (
        <Check
          className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ color: 'var(--green)' }}
        />
      )}
    </div>
  )
}

function Choix({ valeur, onChange, options, vide = 'Non renseigné' }) {
  return (
    <select
      value={valeur || ''}
      onChange={(e) => onChange(e.target.value || null)}
      className="w-full text-sm px-3 py-2 rounded-lg outline-none"
      style={{ ...champStyle, color: valeur ? 'var(--txt)' : 'var(--txt-3)' }}
    >
      <option value="">{vide}</option>
      {options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  )
}

/**
 * Oui / Non à trois états : tant qu'on n'a pas répondu, ce n'est pas « non ».
 * La production doit pouvoir distinguer un refus d'une question sautée.
 */
function OuiNon({ valeur, onChange }) {
  return (
    <div className="flex gap-2">
      {[[true, 'Oui'], [false, 'Non']].map(([v, label]) => {
        const actif = valeur === v
        return (
          <button
            key={label}
            type="button"
            onClick={() => onChange(actif ? null : v)}
            aria-pressed={actif}
            className="px-4 py-2 rounded-lg text-sm font-medium flex-1"
            style={{
              background: actif ? 'var(--blue-bg, rgba(10,132,255,.15))' : 'var(--bg)',
              border: `1px solid ${actif ? 'var(--blue)' : 'var(--brd)'}`,
              color: actif ? 'var(--blue)' : 'var(--txt-2)',
            }}
          >
            {label}
          </button>
        )
      })}
    </div>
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
        <p className="text-[11px] mt-0.5 mb-3" style={{ color: 'var(--txt-2)', opacity: 0.8 }}>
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

/**
 * Ce sans quoi la production ne peut rien faire : déclarer (sécu), payer
 * (IBAN), ou simplement reconnaître la personne d'un projet à l'autre (email).
 *
 * On ne bloque pas pour autant : quelqu'un dans un train n'a pas son RIB sous
 * les yeux, et un formulaire qui refuse de partir ne revient jamais. On le dit
 * une fois, au moment où ça compte, puis on laisse envoyer.
 */
const ESSENTIELS = [
  { test: (f) => !f.email?.trim(), quoi: 'votre email', pourquoi: 'pour vous retrouver d’un projet à l’autre' },
  { test: (f) => !f.numero_secu?.trim(), quoi: 'votre numéro de sécurité sociale', pourquoi: 'pour vous déclarer' },
  { test: (f) => !f.iban?.trim(), quoi: 'votre IBAN', pourquoi: 'pour vous payer' },
  { test: (f, pieces) => !pieces.some((p) => p.role === 'identite'), quoi: 'votre pièce d’identité', pourquoi: 'pour établir le contrat' },
]

function listeFr(items) {
  if (items.length <= 1) return items[0] || ''
  return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`
}

export default function FicheIntermittent() {
  const { token } = useParams()
  const [ctx, setCtx] = useState(null)
  const [erreur, setErreur] = useState(null)
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [envoyee, setEnvoyee] = useState(false)
  const [pieces, setPieces] = useState([])
  const [force, setForce] = useState(false)
  // Porte le rôle en cours de téléversement, pour n'animer que sa place.
  const [televersement, setTeleversement] = useState(null)
  const [erreurPiece, setErreurPiece] = useState(null)
  const [survol, setSurvol] = useState(null)
  const refs = useRef({})

  // Le pays n'était qu'un placeholder : il avait l'air rempli et ne partait
  // jamais. Une valeur, modifiable.
  const [f, setF] = useState({ pays: 'France' })
  const set = (k, v) => setF((prev) => ({ ...prev, [k]: v }))

  const manquants = ESSENTIELS.filter((e) => e.test(f, pieces))
  const remplis = SUIVIS.filter((k) => String(f[k] ?? '').trim() !== '').length
  const avancement = Math.round((remplis / SUIVIS.length) * 100)
  // Corriger ce qu'on vient de signaler doit faire disparaître l'avertissement
  // tout seul, sans redemander un clic pour rien.
  useEffect(() => {
    if (manquants.length === 0) setForce(false)
  }, [manquants.length])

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
    async (liste, role = 'autre') => {
      const restants = MAX_PIECES - pieces.length
      // Une place « un seul fichier » remplace ce qu'elle contenait : renvoyer
      // son RIB parce qu'on s'est trompé ne doit pas en laisser deux.
      const unique = PLACES.find((pl) => pl.role === role)?.un
      const fichiers = [...liste].slice(0, unique ? 1 : Math.max(0, restants))
      if (fichiers.length === 0) {
        setErreurPiece('Six fichiers au plus. Retirez-en un pour en ajouter un autre.')
        return
      }
      setTeleversement(role)
      setErreurPiece(null)
      try {
        const ajoutees = []
        for (const file of fichiers) {
          ajoutees.push({ ...(await ficheUpload(ctx.token_id, file)), role })
        }
        setPieces((prev) => [...(unique ? prev.filter((x) => x.role !== role) : prev), ...ajoutees])
      } catch (err) {
        // Dit sur place, pas en haut de page : c'est ici qu'on regarde.
        setErreurPiece(err?.message || String(err))
      } finally {
        setTeleversement(null)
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
    // Un seul avertissement : au deuxième clic, la fiche part telle quelle.
    if (!force && manquants.length > 0) {
      setForce(true)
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
  // La page est sombre, donc c'est la variante pour fond sombre qu'il faut,
  // pas le lockup banner (pensé pour les PDF blancs) qui s'affichait en noir
  // sur noir. Même choix que SharePageHeader, et comme lui : pas de repli sur
  // le logo Captiv, l'identité affichée reste celle de l'organisation.
  const aUnLogo = Boolean(org.logo_url_sombre || org.logo_url_clair || org.logo_banner_url)
  const logo = aUnLogo ? pickOrgLogo(org, 'dark') : null
  const pour = ctx.projet?.nom || ctx.dossier?.nom
  const couleurs = accent(org.brand_color)
  // Les dates du dossier étaient déjà là et ne servaient à rien : elles disent
  // de quel contrat on parle, à quelqu'un qui en a peut-être trois en cours.
  const periode = periodeFr(ctx.dossier?.date_debut, ctx.dossier?.date_fin)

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
            {org.display_name || org.legal_name || 'La production'} a reçu votre fiche
            {pieces.length > 0
              ? ` et ${pieces.length} pièce${pieces.length > 1 ? 's' : ''}`
              : ''}
            . Vous n’avez rien d’autre à faire. Si vous vous êtes trompé,
            remplissez-la à nouveau avec le même lien : c’est la dernière qui compte.
          </p>
          {manquants.length > 0 && (
            <p
              className="text-[11px] mt-3 px-3 py-2 rounded-lg inline-block"
              style={{ background: 'rgba(255,159,10,.12)', color: 'var(--amber)' }}
            >
              Il manquait {listeFr(manquants.map((m) => m.quoi))}. Rouvrez le lien
              quand vous l’aurez sous la main.
            </p>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)', color: 'var(--txt)' }}>
      {/* Trois pixels en haut de l'écran : la seule chose qui dise, sans un
          mot et sans prendre de place, qu'on approche de la fin. */}
      <div className="fixed top-0 left-0 right-0 h-[3px] z-20" style={{ background: 'var(--bg-elev)' }}>
        <div
          className="h-full transition-[width] duration-300"
          style={{ width: `${avancement}%`, background: couleurs.fond }}
        />
      </div>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 pb-28 sm:pb-8">
        {logo ? (
          <img src={logo} alt={org.display_name || ''} className="h-7 mb-6 object-contain" />
        ) : (
          <p className="text-sm font-bold mb-6">{org.display_name || org.legal_name}</p>
        )}

        <h1 className="text-xl sm:text-2xl font-bold">Fiche intermittent</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--txt-2)' }}>
          {pour ? `Pour ${pour}` : 'Pour votre prochain contrat'}
          {periode ? ` · ${periode}` : ''}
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
            <Champ label="Date de naissance">
              <Texte
                type="date"
                valeur={f.date_naissance}
                onChange={(v) => set('date_naissance', v)}
                autoComplete="bday"
                max={new Date().toISOString().slice(0, 10)}
              />
            </Champ>
            <Champ label="Genre">
              <Choix
                valeur={f.genre}
                onChange={(v) => set('genre', v)}
                options={[['Femme', 'Femme'], ['Homme', 'Homme'], ['Autre', 'Autre']]}
              />
            </Champ>
            <div className="sm:col-span-2">
              <Champ label="Lieu de naissance" aide="Commune, et pays s’il n’est pas la France.">
                <Texte valeur={f.lieu_naissance} onChange={(v) => set('lieu_naissance', v)} />
              </Champ>
            </div>
          </Section>

          <Section titre="Adresse de résidence">
            <div className="sm:col-span-2">
              <Champ label="Rue">
                <Texte valeur={f.adresse} onChange={(v) => set('adresse', v)} autoComplete="street-address" />
              </Champ>
            </div>
            <Champ label="Code postal">
              <Texte
                valeur={f.code_postal}
                onChange={(v) => set('code_postal', v)}
                autoComplete="postal-code"
                inputMode="numeric"
              />
            </Champ>
            <Champ label="Ville">
              <Texte valeur={f.ville} onChange={(v) => set('ville', v)} autoComplete="address-level2" />
            </Champ>
            <Champ label="Pays">
              <Texte valeur={f.pays} onChange={(v) => set('pays', v)} autoComplete="country-name" />
            </Champ>
          </Section>

          <Section
            titre="Intermittence"
            sous="Ce que demande la déclaration d’embauche. Le numéro de sécurité sociale est le seul indispensable, le reste peut attendre."
          >
            <div className="sm:col-span-2">
              <Champ
                label="Numéro de sécurité sociale"
                aide={
                  secuDouteux(f.numero_secu)
                    ? 'Ce numéro ne ressemble pas à un numéro français. Vérifiez, ou laissez tel quel si le vôtre est étranger.'
                    : '15 chiffres, clé comprise.'
                }
              >
                <Texte
                  valeur={f.numero_secu}
                  onChange={(v) => set('numero_secu', formatSecu(v))}
                  inputMode="numeric"
                  placeholder="1 85 04 75 116 024 58"
                  etat={!f.numero_secu ? null : secuDouteux(f.numero_secu) ? 'doute' : 'ok'}
                />
              </Champ>
            </div>
            <Champ label="N° congés spectacles">
              <Texte
                valeur={f.numero_conges_spectacles}
                onChange={(v) => set('numero_conges_spectacles', v)}
              />
            </Champ>
            <Champ
              label="Dernière visite médicale"
              aide="Joignez la copie CMB dans les pièces si vous l’avez."
            >
              <Texte
                type="date"
                valeur={f.visite_medicale_le}
                onChange={(v) => set('visite_medicale_le', v)}
              />
            </Champ>
            <Champ label="Vous déclarez vos impôts">
              <Choix
                valeur={f.impots_pays}
                onChange={(v) => set('impots_pays', v)}
                options={[['france', 'En France'], ['etranger', 'À l’étranger']]}
              />
            </Champ>
            <Champ
              label="Abattement forfaitaire"
              aide="Il baisse vos cotisations, donc votre salaire net monte, mais vos droits (chômage, retraite) baissent d’autant. Si vous ne savez pas, laissez vide : la production vous le redemandera."
            >
              <OuiNon
                valeur={f.abattement_forfaitaire}
                onChange={(v) => set('abattement_forfaitaire', v)}
              />
            </Champ>
          </Section>

          <Section titre="Virement" sous="C’est sur ce compte que partira votre salaire net.">
            <div className="sm:col-span-2">
              <Champ
                label="IBAN"
                aide={ibanDouteux(f.iban) ? 'Cet IBAN semble incomplet.' : null}
              >
                <Texte
                  valeur={f.iban}
                  onChange={(v) => set('iban', formatIban(v))}
                  placeholder="FR76 1234 5678 9012 3456 7890 123"
                  etat={!f.iban ? null : ibanDouteux(f.iban) ? 'doute' : 'ok'}
                />
              </Champ>
            </div>
            <Champ label="BIC" aide="Sur le même RIB, parfois appelé SWIFT.">
              <Texte
                valeur={f.bic}
                onChange={(v) => set('bic', v.toUpperCase().replace(/\s/g, ''))}
                placeholder="BNPAFRPP"
              />
            </Champ>
          </Section>

          <section
            className="rounded-xl p-4 sm:p-5"
            style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
          >
            <h2 className="text-sm font-bold" style={{ color: 'var(--txt)' }}>
              Pièces
            </h2>
            <p className="text-[11px] mt-0.5 mb-3" style={{ color: 'var(--txt-2)', opacity: 0.8 }}>
              Photo ou PDF. Elles sont effacées dès que votre contrat est signé.
            </p>

            {erreurPiece && (
              <div
                className="mb-3 rounded-lg px-3 py-2 text-[11px] flex items-start gap-2"
                style={{ background: 'rgba(255,69,58,.1)', color: 'var(--red)' }}
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" />
                <span>
                  {erreurPiece} Si ça se reproduit, envoyez la fiche sans les pièces
                  et transmettez-les à la production autrement.
                </span>
              </div>
            )}

            <div className="grid gap-2.5 sm:grid-cols-3">
              {PLACES.map((place) => {
                const dedans = pieces.filter((x) => x.role === place.role)
                const occupe = place.un && dedans.length > 0
                const charge = televersement === place.role
                const vise = survol === place.role
                return (
                  <div key={place.role}>
                    <input
                      ref={(el) => {
                        refs.current[place.role] = el
                      }}
                      type="file"
                      multiple={!place.un}
                      accept="image/jpeg,image/png,image/heic,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        ajouterPieces(e.target.files, place.role)
                        e.target.value = ''
                      }}
                    />
                    {occupe ? (
                      <div
                        className="rounded-xl px-3 py-3 h-full flex items-center gap-2"
                        style={{
                          background: 'rgba(0,200,117,.08)',
                          border: '1px solid rgba(0,200,117,.35)',
                        }}
                      >
                        <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--green)' }} />
                        <span className="min-w-0 flex-1">
                          <span
                            className="block text-[11px] font-semibold"
                            style={{ color: 'var(--txt)' }}
                          >
                            {place.label}
                          </span>
                          <span className="block text-[10px] truncate" style={{ color: 'var(--txt-3)' }}>
                            {dedans[0].nom}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPieces((prev) => prev.filter((x) => x.path !== dedans[0].path))
                          }
                          aria-label={`Retirer ${dedans[0].nom}`}
                          style={{ color: 'var(--txt-3)' }}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      /* Toute la case est la cible : viser un petit bouton sur
                         un téléphone est le genre de détail qui fait abandonner. */
                      <button
                        type="button"
                        disabled={Boolean(televersement)}
                        onClick={() => refs.current[place.role]?.click()}
                        onDragOver={(e) => {
                          e.preventDefault()
                          setSurvol(place.role)
                        }}
                        onDragLeave={() => setSurvol(null)}
                        onDrop={(e) => {
                          e.preventDefault()
                          setSurvol(null)
                          ajouterPieces(e.dataTransfer.files, place.role)
                        }}
                        className="w-full rounded-xl px-3 py-3 h-full text-left flex items-center gap-2 disabled:opacity-50 transition-colors"
                        style={{
                          background: vise ? 'var(--bg-elev)' : 'transparent',
                          border: `1px dashed ${vise ? 'var(--blue)' : 'var(--brd)'}`,
                        }}
                      >
                        {charge ? (
                          <Loader2 className="w-4 h-4 shrink-0 animate-spin" style={{ color: 'var(--txt-3)' }} />
                        ) : (
                          <FileUp className="w-4 h-4 shrink-0" style={{ color: 'var(--txt-3)' }} />
                        )}
                        <span className="min-w-0">
                          <span className="block text-[11px] font-semibold" style={{ color: 'var(--txt-2)' }}>
                            {place.label}
                          </span>
                          <span className="block text-[10px]" style={{ color: 'var(--txt-3)' }}>
                            {place.aide || 'photo ou PDF'}
                          </span>
                        </span>
                      </button>
                    )}

                    {/* Les autres documents s'empilent sous leur case. */}
                    {!place.un && dedans.length > 0 && (
                      <ul className="mt-1.5 space-y-1">
                        {dedans.map((x) => (
                          <li
                            key={x.path}
                            className="flex items-center gap-1.5 text-[10px] px-2 py-1.5 rounded-lg"
                            style={{ background: 'var(--bg-elev)' }}
                          >
                            <Paperclip className="w-3 h-3 shrink-0" style={{ color: 'var(--txt-3)' }} />
                            <span className="truncate flex-1">{x.nom}</span>
                            <button
                              type="button"
                              onClick={() => setPieces((prev) => prev.filter((y) => y.path !== x.path))}
                              aria-label={`Retirer ${x.nom}`}
                              style={{ color: 'var(--txt-3)' }}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              })}
            </div>
          </section>

          {force && manquants.length > 0 && (
            <div
              className="rounded-xl px-4 py-3 text-xs flex items-start gap-2"
              style={{ background: 'rgba(255,159,10,.12)', color: 'var(--amber)' }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Il manque {listeFr(manquants.map((m) => m.quoi))}
                {manquants.length === 1 ? `, ${manquants[0].pourquoi}` : '.'} Vous pouvez
                envoyer quand même et compléter plus tard avec le même lien.
              </span>
            </div>
          )}

          {/* Sur un téléphone le bouton était à des écrans de distance dès
              qu'on remontait corriger quelque chose. Il reste maintenant sous
              le pouce ; sur grand écran rien ne change. */}
          <div
            className="fixed sm:static bottom-0 left-0 right-0 z-10 px-4 pt-10 pb-4 sm:p-0 pointer-events-none sm:pointer-events-auto"
            style={{
              // Le dégradé doit être assez haut pour que le champ qui passe
              // dessous s'efface au lieu d'être tranché net.
              background: 'linear-gradient(to top, var(--bg) 55%, transparent)',
            }}
          >
            <div className="max-w-3xl mx-auto sm:max-w-none pointer-events-auto">
              <button
                type="submit"
                disabled={envoi}
                className="w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[.99] transition-transform"
                style={{ background: couleurs.fond, color: couleurs.texte }}
              >
                {envoi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {force && manquants.length > 0 ? 'Envoyer quand même' : 'Envoyer ma fiche'}
              </button>
              <p className="text-[10px] text-center mt-2" style={{ color: 'var(--txt-3)' }}>
                Vous pourrez la renvoyer avec le même lien si vous vous êtes trompé.
              </p>
            </div>
          </div>
        </form>

        <SharePageFooter />
      </div>
    </div>
  )
}
