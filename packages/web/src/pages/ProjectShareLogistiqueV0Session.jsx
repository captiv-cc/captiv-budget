// ════════════════════════════════════════════════════════════════════════════
// ProjectShareLogistiqueV0Session — Sous-page /share/projet/:token/logistique_v0
// ════════════════════════════════════════════════════════════════════════════
//
// Vue READ-ONLY de la logistique V0 d'un projet, partagée via le portail
// public. Affiche les entries (transport / hébergement / repas + docs) en
// réutilisant LogistiqueEntryCard avec readOnly=true — pas de duplication
// de code de rendu.
//
// Sécurité :
//   - RPC share_projet_logistique_v0_fetch (SECURITY DEFINER) filtre par
//     token avec required page = 'logistique_v0'.
//   - Storage policy SELECT anon (configurée dans logistique_v0_schema.sql)
//     autorise createSignedUrl pour les utilisateurs anon tant qu'un
//     project_share_token actif existe avec logistique_v0 dans enabled_pages.
//
// Pattern aligné sur ProjectShareDerouleSession.jsx.
// ════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, Loader2, Truck } from 'lucide-react'
import { useProjectShareLogistiqueV0 } from '../hooks/useProjectShareSession'
import { PROJECT_SHARE_THEME_KEY } from './ProjectShareSession'
import ProjectSharePasswordGate from '../components/share/ProjectSharePasswordGate'
import SharePageHeader from '../components/share/SharePageHeader'
import SharePageFooter from '../components/share/SharePageFooter'
import LogistiqueEntryCard from '../features/logistique/LogistiqueEntryCard'
import LogistiqueGlobalCard from '../features/logistique/LogistiqueGlobalCard'
import LogistiqueShareOverview from '../features/logistique/LogistiqueShareOverview'
import LogistiqueSyntheseSections from '../features/logistique/LogistiqueSyntheseSections'
import LogistiqueStructuredSection from '../features/logistique/LogistiqueStructuredSection'
import LogistiqueSharePersonnes from '../features/logistique/LogistiqueSharePersonnes'
import { computeSynthese } from '../features/logistique/logistiqueSynthese'
import { listTechlistRows } from '../lib/crew'

const THEME_STORAGE_KEY = PROJECT_SHARE_THEME_KEY

export default function ProjectShareLogistiqueV0Session() {
  const { token } = useParams()
  const {
    payload,
    loading,
    error,
    requirePassword,
    passwordHint,
    passwordKind,
    submitPassword,
  } = useProjectShareLogistiqueV0(token)

  // Thème partagé avec le hub.
  const [theme, setTheme] = useState(() => {
    if (typeof localStorage === 'undefined') return 'dark'
    return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
  })
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'light') root.dataset.checkTheme = 'light'
    else delete root.dataset.checkTheme
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    }
    return () => {
      delete root.dataset.checkTheme
    }
  }, [theme])

  if (requirePassword) {
    return (
      <ProjectSharePasswordGate
        kind={passwordKind || 'missing'}
        hint={passwordHint}
        onSubmit={submitPassword}
        pageLabel="la logistique & VHR"
      />
    )
  }
  if (loading) {
    return (
      <FullScreenStatus
        icon={<Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--txt-3)' }} />}
      >
        Chargement de la logistique…
      </FullScreenStatus>
    )
  }
  if (error || !payload) {
    return <ErrorState error={error} token={token} />
  }

  return (
    <div style={{ background: 'var(--bg)' }}>
      <BackToHubLink token={token} />
      <LogistiqueShareView payload={payload} theme={theme} setTheme={setTheme} />
    </div>
  )
}

// ─── Vue read-only réutilisable ────────────────────────────────────────────
// On la nomme exported pour permettre une réutilisation future si besoin
// (par exemple dans un mode preview admin du share).

export function LogistiqueShareView({ payload, theme, setTheme }) {
  const share = payload.share || {}
  const project = payload.project || {}
  const org = payload.org || null
  const entries = useMemo(() => payload.entries || [], [payload.entries])
  const documents = useMemo(() => payload.documents || [], [payload.documents])
  const membres = useMemo(() => payload.membres || [], [payload.membres])
  const globalRow = payload.global || null
  const globalDocuments = useMemo(
    () => payload.global_documents || [],
    [payload.global_documents],
  )

  // ── LOGI-V1 P4 : vision d'ensemble + synthèse depuis le payload enrichi.
  // Les payloads d'avant-migration (sans participations/repas/nuits) tombent
  // proprement sur les listes vides → seules les fiches s'affichent.
  const techRows = useMemo(
    () =>
      listTechlistRows(
        membres.map((m) => ({
          ...m,
          devis_line: m.produit ? { produit: m.produit } : null,
        })),
      ),
    [membres],
  )
  const participations = useMemo(() => payload.participations || [], [payload.participations])
  const logi = useMemo(
    () => ({
      hebergements: payload.hebergements || [],
      hebergementMembres: payload.hebergement_membres || [],
      trajets: payload.trajets || [],
      repas: payload.repas || [],
      nuits: payload.nuits || [],
      // Docs V1 (billets, résas) — payloads d'avant la migration 20260730d :
      // clé absente → chips masquées.
      docs: payload.logistique_docs || [],
    }),
    [payload],
  )
  const synthese = useMemo(
    () => computeSynthese({ techRows, participations, logi }),
    [techRows, participations, logi],
  )
  const hasV1Data =
    participations.length > 0 ||
    logi.repas.length > 0 ||
    logi.nuits.length > 0 ||
    logi.trajets.length > 0

  // Config du lien (toggles admin de la modale de partage) — un payload
  // d'avant-migration n'a pas 'config' → tout visible par défaut.
  const cfg = payload.config || {}
  const showOverview = cfg.show_overview !== false
  const showSynthese = cfg.show_synthese !== false
  const showPersonnes = cfg.show_personnes !== false

  // Fiches par personne : rows principales AVEC données (structurées ou
  // notes V0) — même périmètre que la vue interne « Par personne ».
  const personRows = useMemo(() => {
    if (!showPersonnes) return []
    return techRows.filter((m) => {
      if (entries.some((e) => e.membre_id === m.id)) return true
      if (participations.some((p) => p.membre_id === m.id && (p.presence_days || []).length)) return true
      if (logi.trajets.some((t) => t.membre_id === m.id)) return true
      if (logi.nuits.some((n) => n.membre_id === m.id)) return true
      return false
    })
  }, [showPersonnes, techRows, entries, participations, logi])

  // Map<entry_id, Map<kind, Array<doc>>> pour le rendu des cards
  const documentsByEntry = useMemo(() => {
    const map = new Map()
    for (const doc of documents) {
      if (!map.has(doc.entry_id)) map.set(doc.entry_id, new Map())
      const byKind = map.get(doc.entry_id)
      if (!byKind.has(doc.kind)) byKind.set(doc.kind, [])
      byKind.get(doc.kind).push(doc)
    }
    return map
  }, [documents])

  // Ordre des catégories crew défini dans l'Équipe (payload : migration
  // 20260818c). Absent d'un payload plus ancien → ordre du RPC.
  const categoryOrder = useMemo(
    () => (Array.isArray(payload.category_order) ? payload.category_order : []),
    [payload.category_order],
  )

  const hasInfos = Boolean(globalRow?.text) || globalDocuments.length > 0

  // Header meta items
  const metaItems = []
  if (project.ref_projet) metaItems.push({ type: 'ref', value: project.ref_projet })
  if (share.label) metaItems.push({ type: 'label', value: share.label })
  if (payload.generated_at) metaItems.push({ type: 'date', value: payload.generated_at })

  return (
    <div
      className="min-h-screen share-theme-transition"
      style={{ background: 'var(--bg)', color: 'var(--txt)' }}
    >
      <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-6 sm:py-8 share-fade-in">
        <SharePageHeader
          pageTitle="Logistique & VHR"
          project={project}
          org={org}
          metaItems={metaItems}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        />

        {/* Barre de navigation : sur mobile la page est longue, on doit
            pouvoir sauter à sa fiche ou à la synthèse sans scroller. */}
        <ShareNav
          items={[
            personRows.length > 0 && { id: 'ma-fiche', label: 'Ma fiche' },
            hasInfos && { id: 'infos', label: 'Infos' },
            personRows.length > 1 && { id: 'equipe', label: 'Équipe' },
            showSynthese && hasV1Data && { id: 'synthese', label: 'Synthèse' },
            showOverview && hasV1Data && { id: 'vue-ensemble', label: 'Vue d’ensemble' },
          ].filter(Boolean)}
        />

        {/* ── Ma fiche + équipe repliée : ce que le terrain vient chercher,
            donc en tête. Les vues collectives suivent. ── */}
        {personRows.length > 0 && (
          <div className="mt-5">
            <LogistiqueSharePersonnes
              projectId={project.id}
              personRows={personRows}
              logi={logi}
              between={
                hasInfos ? (
                  <div className="scroll-mt-20" id="infos">
                    <LogistiqueGlobalCard
                      text={globalRow?.text}
                      documents={globalDocuments}
                      readOnly={true}
                    />
                  </div>
                ) : null
              }
              renderCard={(membre) => {
                const entry = entries.find((e) => e.membre_id === membre.id) || null
                const structured = hasV1Data
                  ? {
                      trajets: logi.trajets.filter((t) => t.membre_id === membre.id),
                      hebergements: logi.hebergements,
                      hebergementMembres: logi.hebergementMembres.filter(
                        (hm) => hm.membre_id === membre.id,
                      ),
                      nuits: logi.nuits.filter((n) => n.membre_id === membre.id),
                      repas: logi.repas.filter((r) => r.membre_id === membre.id),
                      docs: logi.docs,
                    }
                  : null
                if (entry) {
                  return (
                    <LogistiqueEntryCard
                      entry={entry}
                      membre={membre}
                      documentsByKind={documentsByEntry.get(entry.id)}
                      readOnly={true}
                      structured={structured}
                      bare
                    />
                  )
                }
                return structured ? (
                  <LogistiqueStructuredSection {...structured} readOnly />
                ) : null
              }}
            />
          </div>
        )}

        {/* Infos générales quand il n'y a aucune fiche personne : le slot
            `between` ci-dessus ne s'affiche pas, on les rend ici. */}
        {hasInfos && personRows.length === 0 && (
          <div className="mt-6 scroll-mt-20" id="infos">
            <LogistiqueGlobalCard
              text={globalRow?.text}
              documents={globalDocuments}
              readOnly={true}
            />
          </div>
        )}

        {/* ── Synthèse (repas, hébergements, arrivées/départs) ── */}
        {showSynthese && hasV1Data && (
          <div className="mt-6 flex flex-col gap-4 scroll-mt-20" id="synthese">
            <SectionTitle>Synthèse</SectionTitle>
            <LogistiqueSyntheseSections synthese={synthese} showNuitsSansHebNote={false} />
          </div>
        )}

        {/* ── Vision d'ensemble : la grille RO, outil de coordination —
            large, elle se lit au calme, donc après les infos perso. ── */}
        {showOverview && hasV1Data && (
          <div className="mt-6 scroll-mt-20" id="vue-ensemble">
            <SectionTitle>Vue d&apos;ensemble</SectionTitle>
            <LogistiqueShareOverview
              techRows={techRows}
              participations={participations}
              logi={logi}
              categoryOrder={categoryOrder}
            />
          </div>
        )}

        {entries.length === 0 &&
          !globalRow &&
          globalDocuments.length === 0 &&
          !hasV1Data && <EmptyState />}

        <SharePageFooter />
      </div>
    </div>
  )
}

// ─── Barre de navigation collante ──────────────────────────────────────────
// Ancres natives (scroll-mt-20 sur les sections pour ne pas passer sous la
// barre). Pas de state, pas de router : ça survit au rechargement et on peut
// partager un lien vers une section.
function ShareNav({ items }) {
  if (items.length < 2) return null
  return (
    <nav
      className="sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 py-2 mt-4 overflow-x-auto"
      style={{
        background: 'var(--bg)',
        borderBottom: '1px solid var(--brd-sub)',
      }}
    >
      <div className="flex items-center gap-1.5 w-max">
        {items.map((it) => (
          <a
            key={it.id}
            href={`#${it.id}`}
            className="cible-tactile inline-flex items-center text-[11px] font-semibold px-2.5 py-1.5 rounded-lg whitespace-nowrap"
            style={{
              background: 'var(--bg-surf)',
              color: 'var(--txt-2)',
              border: '1px solid var(--brd-sub)',
            }}
          >
            {it.label}
          </a>
        ))}
      </div>
    </nav>
  )
}

// ─── Titre de section de page ──────────────────────────────────────────────
function SectionTitle({ children }) {
  return (
    <h2
      className="text-[11px] font-bold uppercase tracking-wider mb-2.5"
      style={{ color: 'var(--txt-3)', letterSpacing: '0.1em' }}
    >
      {children}
    </h2>
  )
}

// ─── Lien retour vers le hub portail ───────────────────────────────────────
function BackToHubLink({ token }) {
  return (
    <div
      className="max-w-screen-2xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6"
      style={{ background: 'var(--bg)' }}
    >
      <Link
        to={`/share/projet/${encodeURIComponent(token)}`}
        className="cible-tactile inline-flex items-center gap-1.5 text-xs font-semibold transition-colors"
        style={{ color: 'var(--txt-3)' }}
        onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--txt)')}
        onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Portail projet
      </Link>
    </div>
  )
}

// ─── Empty / Status ────────────────────────────────────────────────────────
function EmptyState() {
  return (
    <div
      className="mt-6 rounded-xl p-12 text-center"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <Truck
        className="w-10 h-10 mx-auto mb-3"
        style={{ color: 'var(--txt-3)', opacity: 0.4 }}
      />
      <p className="text-sm" style={{ color: 'var(--txt-3)' }}>
        Aucune information logistique renseignée pour ce projet.
      </p>
    </div>
  )
}

function FullScreenStatus({ icon, children }) {
  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{ background: 'var(--bg)', color: 'var(--txt)' }}
    >
      <div className="flex flex-col items-center gap-3">
        {icon}
        <p className="text-sm" style={{ color: 'var(--txt-2)' }}>
          {children}
        </p>
      </div>
    </div>
  )
}

function ErrorState({ error, token }) {
  const msg = error?.message || 'Erreur inconnue'
  const lower = msg.toLowerCase()
  const isInvalid = lower.includes('invalid') || lower.includes('expired')
  const isNotEnabled = lower.includes('non activée') || lower.includes('not enabled')
  return (
    <div
      className="min-h-screen flex items-center justify-center px-4"
      style={{ background: 'var(--bg)', color: 'var(--txt)' }}
    >
      <div
        className="max-w-md w-full text-center p-6 sm:p-8 rounded-2xl"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
      >
        <AlertCircle
          className="w-10 h-10 mx-auto mb-3"
          style={{ color: 'var(--red)', opacity: 0.7 }}
        />
        <h1 className="text-base font-bold mb-2" style={{ color: 'var(--txt)' }}>
          {isInvalid
            ? 'Lien invalide'
            : isNotEnabled
              ? 'Page non activée'
              : 'Page inaccessible'}
        </h1>
        <p className="text-sm leading-relaxed mb-4" style={{ color: 'var(--txt-2)' }}>
          {isInvalid
            ? "Ce lien n'est plus valide. Il a peut-être été révoqué ou a expiré."
            : isNotEnabled
              ? "La page Logistique n'est pas activée pour ce portail."
              : 'Impossible de charger la logistique pour le moment. Réessayez dans quelques instants.'}
        </p>
        {token && (
          <Link
            to={`/share/projet/${encodeURIComponent(token)}`}
            className="cible-tactile inline-flex items-center gap-1.5 text-xs font-semibold"
            style={{ color: 'var(--blue)' }}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Retour au portail
          </Link>
        )}
      </div>
    </div>
  )
}
