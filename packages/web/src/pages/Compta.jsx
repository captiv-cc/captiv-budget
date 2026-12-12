/**
 * Page Compta — Vue globale de toutes les factures
 *
 * Classement par urgence : retard (derive) → emise → planifiee → reglee →
 * annulee. Ce sont les quatre statuts de la base plus le retard calcule, et
 * non le vocabulaire que cette page s'etait ecrit (en_retard, en_attente,
 * envoyee, brouillon, reglee), dont un seul mot existait vraiment : la page
 * annonçait 0 € en attente sur 2 400 € dus et n'affichait que les reglees.
 *
 * Le vocabulaire vient de lib/factureStatuts, qui le tient de FacturesTab.
 *
 * Accessible uniquement aux roles finance (admin, charge_prod). Les factures
 * hors projet, elles, sont reservees aux admins par la RLS : un charge de
 * production ouvre cette page sans les voir.
 */
import { useState, useEffect, useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { notify } from '../lib/notify'
import { useAuth } from '../contexts/AuthContext'
import { fmtEur } from '../lib/cotisations'
import { lireToutesLesPages } from '../lib/pagination'
import { statutMeta, typeMeta, fmtDate, isLate, sortKey } from '../lib/factureStatuts'
import {
  CATEGORIES,
  ATTENTE,
  facturesDuFiltre,
  facturesFacturees,
  nomClient,
  libelleProjet,
} from '../lib/facturesListe'
import { peutCreerHorsProjet } from '../lib/facturesDroits'
import FactureHorsProjetModal from '../features/factures/FactureHorsProjetModal'
import StatutDropdown from '../features/factures/StatutDropdown'
import ConfirmSuppression from '../features/factures/ConfirmSuppression'
import { refusChangementStatut } from '../lib/factureLignes'
import { chargerLignes } from '../features/factures/lignesFactureData'
import {
  Plus,
  Pencil,
  Trash2,
  AlertTriangle,
  Clock,
  CheckCircle2,
  TrendingUp,
  Euro,
  ExternalLink,
  Receipt,
  RefreshCw,
  Filter,
} from 'lucide-react'

// ─── Badges ───────────────────────────────────────────────────────────────────
// ─── KPI Card ────────────────────────────────────────────────────────────────
function KpiCard({ label, value, sub, icon: Icon, color, onClick, active }) {
  return (
    <button
      onClick={onClick}
      className="rounded-xl p-4 flex items-center gap-3 text-left w-full transition-all"
      style={{
        background: active ? color?.activeBg || color?.bg : 'var(--bg-surf)',
        border: `1px solid ${active ? color?.txt || 'var(--brd)' : 'var(--brd)'}`,
        opacity: active ? 1 : 0.9,
      }}
    >
      <div
        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
        style={{ background: color?.bg || 'var(--bg-elev)' }}
      >
        <Icon className="w-4 h-4" style={{ color: color?.txt || 'var(--txt-2)' }} />
      </div>
      <div className="min-w-0">
        <p
          className="text-[11px] uppercase tracking-wide truncate"
          style={{ color: 'var(--txt-3)' }}
        >
          {label}
        </p>
        <p className="text-base font-bold leading-tight" style={{ color: 'var(--txt)' }}>
          {value}
        </p>
        {sub && (
          <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
            {sub}
          </p>
        )}
      </div>
    </button>
  )
}

// ─── Ligne de facture ─────────────────────────────────────────────────────────
function FactureLine({ facture, onEdit, onStatut, onDelete }) {
  const ech = facture.date_echeance
  // Le retard est derive, jamais lu dans statut : la base ne le stocke pas.
  const isRetard = isLate(facture)
  const lienProjet = facture.project_id ? `/projets/${facture.project_id}/factures` : null

  return (
    <div
      className="grid items-center gap-3 px-4 py-3 text-sm transition-colors"
      style={{
        // La derniere colonne porte desormais le statut, le lien ET la corbeille :
        // 110 px les tassaient, et la colonne du projet payait la difference.
        gridTemplateColumns: '2fr 1fr 120px 110px 110px 170px',
        borderTop: '1px solid var(--brd-sub)',
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elev)')}
      onMouseLeave={(e) => (e.currentTarget.style.background = '')}
    >
      {/* Projet + objet */}
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          {lienProjet ? (
            <Link
              to={lienProjet}
              className="text-xs font-semibold truncate hover:underline"
              style={{ color: 'var(--blue)' }}
            >
              {libelleProjet(facture)}
            </Link>
          ) : (
            <span className="text-xs font-semibold truncate" style={{ color: 'var(--txt-2)' }}>
              {libelleProjet(facture)}
            </span>
          )}
          {nomClient(facture) && (
            <span className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
              · {nomClient(facture)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-0.5">
          <p className="text-xs truncate" style={{ color: 'var(--txt-2)' }}>
            {facture.objet || typeMeta(facture.type).label}
          </p>
          {facture.numero && (
            <span className="text-[10px] font-mono shrink-0" style={{ color: 'var(--txt-3)' }}>
              {facture.numero}
            </span>
          )}
        </div>
      </div>

      {/* Type */}
      <div>
        <span
          className="text-[11px] px-2 py-0.5 rounded font-medium"
          style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
        >
          {typeMeta(facture.type).label}
        </span>
      </div>

      {/* Montant TTC */}
      <div className="text-right">
        <p className="font-semibold text-sm" style={{ color: 'var(--txt)' }}>
          {fmtEur(facture.montant_ttc || 0)}
        </p>
        <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
          {fmtEur(facture.montant_ht)} HT
        </p>
      </div>

      {/* Émission */}
      <div className="text-center">
        <p className="text-xs" style={{ color: 'var(--txt-2)' }}>
          {fmtDate(facture.date_emission)}
        </p>
        <p className="text-[10px]" style={{ color: 'var(--txt-3)' }}>
          émission
        </p>
      </div>

      {/* Échéance */}
      <div className="text-center">
        <p className="text-xs" style={{ color: isRetard ? 'var(--red)' : 'var(--txt-2)' }}>
          {fmtDate(ech)}
          {isRetard && <AlertTriangle className="w-3 h-3 inline ml-1" />}
        </p>
        <p className="text-[10px]" style={{ color: 'var(--txt-3)' }}>
          échéance
        </p>
      </div>

      {/* Statut + lien */}
      <div className="flex items-center justify-end gap-2">
        {/* Modifiable ici : une facture hors projet n'a pas d'autre endroit
            ou passer en « Réglée » depuis que la modale ne porte plus le
            statut. */}
        <StatutDropdown
          statut={facture.statut}
          onSelect={(st) => onStatut?.(facture, st)}
          disabled={!onStatut}
        />
        {lienProjet ? (
          <Link
            to={lienProjet}
            className="p-1 rounded transition-colors"
            title="Voir dans le projet"
            style={{ color: 'var(--txt-3)' }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--txt)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        ) : (
          // Une facture hors projet n'a pas d'onglet projet ou la reprendre :
          // sans ce bouton, elle ne serait plus modifiable apres sa creation.
          onEdit && (
            <button
              onClick={() => onEdit(facture)}
              className="p-1 rounded transition-colors"
              title="Modifier cette facture"
              style={{ color: 'var(--txt-3)' }}
              onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--txt)')}
              onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )
        )}
        {/* La corbeille sur toutes les lignes, projet compris, et seulement
            pour les admins : supprimer une facture emise est la demande de
            Hugo, mais elle ne doit pas etre a portee de tous. */}
        {onDelete && (
          <button
            onClick={() => onDelete(facture)}
            className="p-1 rounded transition-colors"
            title="Supprimer cette facture"
            style={{ color: 'var(--txt-3)' }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--red)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}

// ─── Composant principal ──────────────────────────────────────────────────────
export default function Compta() {
  const { canSeeFinance, role } = useAuth()
  // La page est ouverte aux roles finance, admin ET charge de production.
  // Creer une facture hors projet ne l'est qu'aux admins, comme la RLS : la
  // proposer a un charge de production lui ferait saisir une facture que la
  // base refuserait, sans erreur lisible.
  const peutCreer = peutCreerHorsProjet(role)
  const [modale, setModale] = useState(null) // null | 'nouvelle' | la facture
  const [factures, setFactures] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all') // 'all' | statut key
  // La facture dont on demande la suppression, le temps de la confirmation.
  const [aSupprimer, setASupprimer] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      // Paginee : PostgREST tronque a 1 000 lignes sans le dire. Et triee sur
      // id, qui est unique : date_echeance est nullable et non unique, donc
      // des lignes passeraient d'une page a l'autre, avec doublons et trous.
      //
      // Les deux sources de client : une facture hors projet porte le sien,
      // une facture de projet le tient du projet.
      const facs = await lireToutesLesPages((de, a) =>
        supabase
          .from('factures')
          .select(
            `*, projects ( id, title, clients ( nom_commercial ) ), clients ( nom_commercial )`,
          )
          .order('id')
          .range(de, a),
      )

      // Classement par urgence, puis par echeance. sortKey est celui de
      // l'onglet Factures d'un projet : les deux ecrans classent pareil.
      const mapped = [...facs].sort((a, b) => {
        const pa = sortKey(a)
        const pb = sortKey(b)
        if (pa !== pb) return pa - pb
        if (!a.date_echeance) return 1
        if (!b.date_echeance) return -1
        return a.date_echeance.localeCompare(b.date_echeance)
      })

      setFactures(mapped)
    } catch (e) {
      // lireToutesLesPages leve, la ou `const { data }` ne levait jamais :
      // sans ce rattrapage, setLoading(false) n'etait pas atteint et la page
      // restait sur « Chargement… » avec quatre tuiles a 0,00 €, sans rien
      // dire que les chiffres etaient faux plutot qu'a zero.
      notify.error(e?.message || "Les factures n'ont pas pu être lues")
    } finally {
      setLoading(false)
    }
  }, [])

  // Classees une fois par chargement, et non a chaque rendu : les quatre
  // tuiles, les six pastilles et les cinq sections appelaient la fonction
  // quatorze fois, et chaque passe allouait une Date par facture.
  const categories = useMemo(() => {
    const parCle = {}
    for (const { key } of CATEGORIES) parCle[key] = facturesDuFiltre(factures, key)
    return parCle
  }, [factures])

  useEffect(() => {
    load()
  }, [load])

  /**
   * Changer le statut depuis cette page. La date de reglement suit le
   * statut, comme dans l'onglet d'un projet : une facture qu'on passe en
   * « Réglée » sans date n'apparaitrait nulle part dans l'encaisse.
   */
  async function changerStatut(facture, statut) {
    // Le meme garde-fou que l'onglet du projet. Sans lui, cette page offrait
    // le contournement exact de ce que la modale verrouille : une globale
    // dont les lignes ne tombent pas juste se voyait refuser « Émise » dans
    // le projet et l'obtenait ici.
    //
    // Les lignes ne sont pas en memoire sur cette page, on va les lire. La
    // synthese du devis, elle, n'y est pas : baseEgalite retombe alors sur
    // le montant de la facture, ce qui controle toujours que les lignes la
    // totalisent.
    if (statut === 'emise' || statut === 'reglee') {
      const lignes = await chargerLignes(facture.id).catch(() => null)
      const refus = refusChangementStatut(facture, lignes, null, statut)
      if (refus) {
        notify.error(`${refus} Corrigez-les depuis la facture.`)
        return
      }
    }
    const patch = { statut }
    if (statut === 'reglee' && !facture.date_reglement) {
      patch.date_reglement = new Date().toISOString().slice(0, 10)
    }
    const { data, error } = await supabase
      .from('factures')
      .update(patch)
      .eq('id', facture.id)
      .select('id')
    // Zero ligne sans erreur : la RLS a refuse en silence.
    if (error || !data?.length) {
      notify.error(error?.message || "Le statut n'a pas pu être changé")
      return
    }
    setFactures((fs) => fs.map((f) => (f.id === facture.id ? { ...f, ...patch } : f)))
  }

  async function supprimer(facture) {
    const { data, error } = await supabase
      .from('factures')
      .delete()
      .eq('id', facture.id)
      .select('id')
    setASupprimer(null)
    if (error || !data?.length) {
      notify.error(error?.message || "La facture n'a pas pu être supprimée")
      return
    }
    setFactures((fs) => fs.filter((f) => f.id !== facture.id))
    notify.success('Facture supprimée du Desk')
  }

  if (!canSeeFinance) {
    return (
      <div
        className="flex items-center justify-center h-64 gap-2"
        style={{ color: 'var(--txt-3)' }}
      >
        <Receipt className="w-5 h-5" />
        <p className="text-sm">Accès réservé à l&apos;équipe de production</p>
      </div>
    )
  }

  // ── KPIs globaux ──────────────────────────────────────────────────────────
  // Une facture annulee ne compte dans aucun total : elle n'est plus due.
  // La tuile qui compte et le filtre qui affiche passent par la meme
  // fonction : « En attente » comptait emise + retard quand le clic filtrait
  // sur la seule emise, donc elle annonçait trois factures et en montrait une.
  //
  const parCategorie = (cle) => categories[cle] || []
  const somme = (liste) => liste.reduce((s, f) => s + Number(f.montant_ttc || 0), 0)

  // Facturees = parties chez le client. Une planifiee ne l'est pas, donc
  // l'annoncer dans « Total facturé » gonflait le chiffre.
  const facturees = facturesFacturees(factures)
  const reglees = parCategorie('reglee')
  // « En attente » : emise et pas encore echue. Le retard a sa propre tuile,
  // comme dans l'onglet Factures d'un projet, qui compte le seul statut emise.
  // Tout ce que le client doit, echu ou pas, comme l'onglet Factures d'un
  // projet : une facture echue reste due. Le retard garde sa tuile, qui en
  // est un sous-ensemble.
  const enAttente = facturesDuFiltre(factures, ATTENTE)
  const enRetard = parCategorie('retard')

  const totalTTC = somme(facturees)
  const totalRegle = somme(reglees)
  const totalAttente = somme(enAttente)
  const totalRetard = somme(enRetard)

  // ── Filtrage ──────────────────────────────────────────────────────────────
  const displayed = facturesDuFiltre(factures, filter)

  // Grouper par section quand rien n'est filtre, dans l'ordre de CATEGORIES,
  // qui est celui de l'urgence.
  const sections =
    filter === 'all'
      ? CATEGORIES.map((c) => ({
          key: c.key,
          label: c.label,
          items: parCategorie(c.key),
        })).filter((s) => s.items.length > 0)
      : null

  return (
    <div className="p-6 space-y-5 max-w-6xl mx-auto">
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--txt)' }}>
            Comptabilité
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--txt-3)' }}>
            Suivi global des factures · tous projets confondus
          </p>
        </div>
        <div className="flex items-center gap-2">
          {peutCreer && (
            <button
              onClick={() => setModale('nouvelle')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
              style={{ background: 'var(--blue-solid)', color: 'white' }}
            >
              <Plus className="w-3.5 h-3.5" />
              Nouvelle facture hors projet
            </button>
          )}
          <button
            onClick={load}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors"
            style={{
              background: 'var(--bg-surf)',
              border: '1px solid var(--brd)',
              color: 'var(--txt-2)',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elev)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--bg-surf)')}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualiser
          </button>
        </div>
      </div>

      <FactureHorsProjetModal
        open={modale !== null}
        facture={modale === 'nouvelle' ? null : modale}
        onClose={() => setModale(null)}
        onSave={() => {
          setModale(null)
          load()
        }}
      />

      {aSupprimer && (
        <ConfirmSuppression
          facture={aSupprimer}
          onConfirm={() => supprimer(aSupprimer)}
          onCancel={() => setASupprimer(null)}
        />
      )}

      {/* ── KPIs (cliquables pour filtrer) ─────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard
          label="Total facturé"
          value={fmtEur(totalTTC)}
          icon={Euro}
          color={{
            bg: 'rgba(59,130,246,.12)',
            txt: 'var(--blue)',
            activeBg: 'rgba(59,130,246,.18)',
          }}
          onClick={() => setFilter((f) => (f === 'all' ? 'all' : 'all'))}
          active={filter === 'all'}
        />
        <KpiCard
          label={`Encaissé (${reglees.length} fact.)`}
          value={fmtEur(totalRegle)}
          icon={CheckCircle2}
          color={{ bg: 'rgba(0,200,117,.12)', txt: 'var(--green)', activeBg: 'rgba(0,200,117,.2)' }}
          onClick={() => setFilter((f) => (f === 'reglee' ? 'all' : 'reglee'))}
          active={filter === 'reglee'}
        />
        <KpiCard
          label={`En attente (${enAttente.length} fact.)`}
          value={fmtEur(totalAttente)}
          icon={Clock}
          color={{
            bg: 'rgba(245,158,11,.12)',
            txt: 'var(--amber)',
            activeBg: 'rgba(245,158,11,.2)',
          }}
          onClick={() => setFilter((f) => (f === ATTENTE ? 'all' : ATTENTE))}
          active={filter === ATTENTE}
        />
        <KpiCard
          label={`En retard (${enRetard.length} fact.)`}
          value={enRetard.length > 0 ? fmtEur(totalRetard) : 'Aucun retard'}
          icon={enRetard.length > 0 ? AlertTriangle : TrendingUp}
          color={
            enRetard.length > 0
              ? { bg: 'rgba(239,68,68,.12)', txt: 'var(--red)', activeBg: 'rgba(239,68,68,.2)' }
              : { bg: 'rgba(0,200,117,.08)', txt: 'var(--green)' }
          }
          onClick={() => setFilter((f) => (f === 'retard' ? 'all' : 'retard'))}
          active={filter === 'retard'}
        />
      </div>

      {/* ── Filtres pills ───────────────────────────────────────────────────── */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--txt-3)' }}>
          <Filter className="w-3.5 h-3.5" />
          Filtrer :
        </span>
        {[
          { key: 'all', label: `Toutes (${factures.length})` },
          ...CATEGORIES.map((c) => ({
            key: c.key,
            label: `${c.label} (${parCategorie(c.key).length})`,
          })),
        ].map((p) => (
          <button
            key={p.key}
            onClick={() => setFilter(p.key)}
            className="px-3 py-1 rounded-full text-xs font-medium transition-all"
            style={
              filter === p.key
                ? { background: 'var(--blue-solid)', color: 'white' }
                : {
                    background: 'var(--bg-elev)',
                    color: 'var(--txt-3)',
                    border: '1px solid var(--brd-sub)',
                  }
            }
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* ── Tableau ─────────────────────────────────────────────────────────── */}
      {loading ? (
        <div
          className="flex items-center justify-center py-20 gap-2"
          style={{ color: 'var(--txt-3)' }}
        >
          <div
            className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: 'var(--blue)', borderTopColor: 'transparent' }}
          />
          <span className="text-sm">Chargement…</span>
        </div>
      ) : factures.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center"
            style={{ background: 'var(--bg-elev)' }}
          >
            <Receipt className="w-6 h-6" style={{ color: 'var(--txt-3)' }} />
          </div>
          <p className="text-sm" style={{ color: 'var(--txt-2)' }}>
            Aucune facture enregistrée
          </p>
          <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
            Ajoutez des factures depuis les onglets projet
          </p>
        </div>
      ) : sections ? (
        /* Vue groupée par statut */
        <div className="space-y-4">
          {sections.map((sec) => (
            <div
              key={sec.key}
              className="rounded-xl overflow-hidden"
              style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
            >
              {/* Titre de section */}
              <div
                className="flex items-center justify-between px-4 py-2.5"
                style={{ background: 'var(--bg-elev)', borderBottom: '1px solid var(--brd)' }}
              >
                <span className="text-xs font-semibold" style={{ color: 'var(--txt-2)' }}>
                  {sec.label}
                </span>
                <span className="text-xs" style={{ color: 'var(--txt-3)' }}>
                  {fmtEur(sec.items.reduce((s, f) => s + Number(f.montant_ttc || 0), 0))} TTC
                </span>
              </div>
              {/* En-tête colonnes */}
              <div
                className="grid px-4 py-2 text-[10px] font-bold uppercase tracking-wider"
                style={{
                  // La derniere colonne porte desormais le statut, le lien ET la corbeille :
        // 110 px les tassaient, et la colonne du projet payait la difference.
        gridTemplateColumns: '2fr 1fr 120px 110px 110px 170px',
                  borderBottom: '1px solid var(--brd-sub)',
                  color: 'var(--txt-3)',
                }}
              >
                <span>Projet · Facture</span>
                <span>Type</span>
                <span className="text-right">Montant TTC</span>
                <span className="text-center">Émission</span>
                <span className="text-center">Échéance</span>
                <span className="text-right">Statut</span>
              </div>
              {sec.items.map((f) => (
                <FactureLine
                  key={f.id}
                  facture={f}
                  onEdit={peutCreer ? setModale : null}
                  onStatut={changerStatut}
                  onDelete={peutCreer ? setASupprimer : null}
                />
              ))}
            </div>
          ))}
        </div>
      ) : (
        /* Vue filtrée (liste plate) */
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
        >
          <div
            className="grid px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider"
            style={{
              // La derniere colonne porte desormais le statut, le lien ET la corbeille :
        // 110 px les tassaient, et la colonne du projet payait la difference.
        gridTemplateColumns: '2fr 1fr 120px 110px 110px 170px',
              background: 'var(--bg-elev)',
              borderBottom: '1px solid var(--brd)',
              color: 'var(--txt-3)',
            }}
          >
            <span>Projet · Facture</span>
            <span>Type</span>
            <span className="text-right">Montant TTC</span>
            <span className="text-center">Émission</span>
            <span className="text-center">Échéance</span>
            <span className="text-right">Statut</span>
          </div>
          {displayed.length === 0 ? (
            <p className="text-center py-8 text-sm" style={{ color: 'var(--txt-3)' }}>
              Aucune facture dans cette catégorie
            </p>
          ) : (
            displayed.map((f) => (
              <FactureLine
                  key={f.id}
                  facture={f}
                  onEdit={peutCreer ? setModale : null}
                  onStatut={changerStatut}
                  onDelete={peutCreer ? setASupprimer : null}
                />
            ))
          )}
        </div>
      )}
    </div>
  )
}
