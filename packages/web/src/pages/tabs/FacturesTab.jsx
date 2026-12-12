/**
 * FacturesTab — Gestion des factures d'un projet (multi-lots)
 *
 * Chaque facture est rattachée à un lot (contrat commercial indépendant)
 * via factures.lot_id. Quand il existe un devis de référence pour le lot,
 * on pré-remplit % et TVA à partir de lui.
 *
 * Vue :
 *   - Mono-lot : tableau plat comme avant, pas de colonne lot, 1 jauge
 *   - Multi-lot : colonne Lot + chip couleur, filtre par lot, N jauges
 */
import { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '../../lib/supabase'
import { useProjet } from '../ProjetLayout'
import { useProjectPermissions } from '../../hooks/useProjectPermissions'
import { OUTILS, ACTIONS } from '../../lib/permissions'
import { fmtEur } from '../../lib/cotisations'
import { lireToutesLesPages } from '../../lib/pagination'
import LotScopeSelector from '../../components/LotScopeSelector'
import PrevisionModal from '../../features/factures/PrevisionModal'
import ConfirmSuppression from '../../features/factures/ConfirmSuppression'
import StatutDropdown from '../../features/factures/StatutDropdown'
import FactureModal from '../../features/factures/FactureModal'
import { chargerLignes, remplacerLignes } from '../../features/factures/lignesFactureData'
import { refusChangementStatut } from '../../lib/factureLignes'
import {
  TYPE_COLORS,
  typeMeta,
  fmtDate,
  today,
  isLate,
  sortKey,
  echeanceFacture,
} from '../../lib/factureStatuts'
import {
  Receipt,
  Plus,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Pencil,
  Trash2,
  Euro,
  TrendingUp,
  AlertCircle,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Package,
  CalendarPlus,
  Send,
} from 'lucide-react'

// ─── Constantes ───────────────────────────────────────────────────────────────
// Palette déterministe par lot (indexé par l'ordre d'apparition dans lots[])
const LOT_PALETTE = [
  '#3b82f6', // blue
  '#10b981', // green
  '#f59e0b', // amber
  '#8b5cf6', // violet
  '#06b6d4', // cyan
  '#ec4899', // pink
  '#f97316', // orange
  '#14b8a6', // teal
]

function lotColor(lot, lots) {
  if (!lot) return 'var(--txt-3)'
  const idx = lots.findIndex((l) => l.id === lot.id)
  return LOT_PALETTE[((idx >= 0 ? idx : 0) + LOT_PALETTE.length) % LOT_PALETTE.length]
}

// ─── KPI Card ────────────────────────────────────────────────────────────────
function KpiCard({ label, value, sub, icon: Icon, color }) {
  return (
    <div
      className="rounded-xl p-4 flex items-center gap-3"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <div
        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
        style={{ background: color?.bg || 'var(--bg-elev)' }}
      >
        <Icon className="w-4.5 h-4.5" style={{ color: color?.txt || 'var(--txt-2)' }} />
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
    </div>
  )
}

// ─── Filter Chip ─────────────────────────────────────────────────────────────
function FilterChip({ label, count, active, onClick, color }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-all"
      style={{
        background: active ? color || 'var(--blue-solid)' : 'var(--bg-surf)',
        color: active ? 'white' : color || 'var(--txt-2)',
        border: active ? '1px solid transparent' : '1px solid var(--brd-sub)',
      }}
    >
      {label}
      {count !== undefined && (
        <span
          className="text-[10px] px-1.5 py-0 rounded-full font-bold"
          style={{
            background: active ? 'rgba(255,255,255,.25)' : 'var(--bg-elev)',
            color: active ? 'white' : 'var(--txt-3)',
          }}
        >
          {count}
        </span>
      )}
    </button>
  )
}

// ─── Lot chip (coloré) ───────────────────────────────────────────────────────
function LotChip({ lot, lots, compact = false }) {
  if (!lot) {
    return (
      <span
        className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap"
        style={{
          background: 'var(--bg-elev)',
          color: 'var(--txt-3)',
          border: '1px dashed var(--brd)',
        }}
        title="Facture non rattachée à un lot"
      >
        <Package className="w-2.5 h-2.5" />
        Hors lot
      </span>
    )
  }
  const color = lotColor(lot, lots)
  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap"
      style={{ background: `${color}1f`, color }}
      title={`Lot : ${lot.title}`}
    >
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
      {compact ? lot.title.slice(0, 12) : lot.title}
    </span>
  )
}

// ─── Ligne de facture ─────────────────────────────────────────────────────────
function FactureLine({
  facture,
  lot,
  lots,
  showLotCol,
  gridCols,
  onEdit,
  onEmettre,
  onDelete,
  onChangeStatut,
  dim,
  canEdit = true,
  // La ligne de v_facture_couts pour cette facture, ou rien si aucun cout
  // n'y est rattache.
  couts,
}) {
  const type = typeMeta(facture.type)
  const tc = TYPE_COLORS[type.color] || TYPE_COLORS.blue
  // Une planifiee n'est pas partie : ce qui compte est la date a laquelle on
  // a prevu de l'emettre, saisie a l'ecran 1. L'onglet ne montrait que
  // l'echeance, qu'une prevision n'a pas : « Prevue le 02/01/2027 » n'etait
  // visible sur aucune liste du projet.
  const planifiee = facture.statut === 'planifiee'
  const ech = planifiee ? facture.date_emission : echeanceFacture(facture)
  const libelleDate = planifiee ? 'prévue le' : 'échéance'
  const retard = isLate(facture)
  let joursRestants = null
  const actif = facture.statut === 'planifiee' || facture.statut === 'emise'
  if (ech && actif) {
    joursRestants = Math.round((new Date(ech) - new Date(today())) / (1000 * 60 * 60 * 24))
  }
  const retardLabel = facture.statut === 'planifiee' ? 'À émettre' : 'Retard'
  const retardTitle =
    facture.statut === 'planifiee'
      ? `Échéance dépassée de ${Math.abs(joursRestants || 0)} j, à émettre dans Qonto`
      : `${Math.abs(joursRestants || 0)} j de retard de règlement`

  // Sous-bloc commun "type + numero + qonto" réutilisé desktop et mobile.
  const TypeMetaPills = (
    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
      <span
        className="text-[11px] px-1.5 py-0.5 rounded font-medium"
        style={{ background: tc.bg, color: tc.txt }}
      >
        {type.label}
      </span>
      {facture.numero && (
        <span className="text-[11px] font-mono" style={{ color: 'var(--txt-3)' }}>
          {facture.numero}
        </span>
      )}
      {facture.qonto_url && (
        <a
          href={facture.qonto_url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="cible-tactile text-[11px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium transition-colors"
          style={{ background: 'var(--purple-bg)', color: 'var(--purple)' }}
          title="Ouvrir dans Qonto"
        >
          <ExternalLink className="w-3 h-3" />
          Qonto
        </a>
      )}
    </div>
  )

  return (
    <>
      {/* ─── Desktop : grille (sm+) ──────────────────────────────────────── */}
      <div
        className="hidden sm:grid items-center gap-3 px-4 py-3 text-sm transition-colors"
        style={{
          gridTemplateColumns: gridCols,
          borderTop: '1px solid var(--brd-sub)',
          opacity: dim ? 0.55 : 1,
        }}
        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elev)')}
        onMouseLeave={(e) => (e.currentTarget.style.background = '')}
      >
        {/* Objet + type + N° Qonto */}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="font-medium truncate text-sm" style={{ color: 'var(--txt)' }}>
              {facture.objet || `Facture ${type.label}`}
            </p>
            {retard && (
              <span
                className="shrink-0 text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wide inline-flex items-center gap-1"
                style={{ background: 'var(--red-bg)', color: 'var(--red)' }}
                title={retardTitle}
              >
                <AlertCircle className="w-3 h-3" />
                {retardLabel}
              </span>
            )}
          </div>
          {TypeMetaPills}
        </div>

        {/* Colonne Lot (multi-lot uniquement) */}
        {showLotCol && (
          <div className="flex items-center">
            <LotChip lot={lot} lots={lots} />
          </div>
        )}

        {/* Montant HT, et ce que cette facture a coute. Les couts rattaches
            EXCLUENT l'interne : du travail fait en interne n'est pas une
            depense, et le compter ici ferait croire que la facture rapporte
            moins qu'elle ne rapporte. L'interne se lit a part. */}
        <div className="text-right">
          <p className="font-semibold text-sm" style={{ color: 'var(--txt)' }}>
            {fmtEur(facture.montant_ht)}
          </p>
          {couts ? (
            <>
              <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
                Coûts rattachés {fmtEur(Number(couts.couts_externes) || 0)}
                {Number(couts.couts_internes) > 0 && (
                  <span> dont {fmtEur(Number(couts.couts_internes))} interne</span>
                )}
              </p>
              {(() => {
                const reste =
                  (Number(facture.montant_ht) || 0) - (Number(couts.couts_externes) || 0)
                return (
                  <p
                    className="text-[11px] font-semibold tabular-nums"
                    style={{ color: reste < 0 ? 'var(--red)' : 'var(--txt-2)' }}
                  >
                    Reste {fmtEur(reste)}
                  </p>
                )
              })()}
            </>
          ) : (
            <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
              HT
            </p>
          )}
        </div>

        {/* Montant TTC */}
        <div className="text-right">
          <p className="font-semibold text-sm" style={{ color: 'var(--txt)' }}>
            {fmtEur(facture.montant_ttc)}
          </p>
          <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
            TTC
          </p>
        </div>

        {/* Échéance + jours restants */}
        <div className="text-center">
          <p className="text-xs" style={{ color: retard ? 'var(--red)' : 'var(--txt-2)' }}>
            {fmtDate(ech)}
          </p>
          {joursRestants !== null && !retard && (
            <p
              className="text-[10px]"
              style={{
                color: joursRestants <= 7 ? 'var(--amber)' : 'var(--txt-3)',
              }}
            >
              {joursRestants === 0
                ? "aujourd'hui"
                : `J${joursRestants > 0 ? '-' : '+'}${Math.abs(joursRestants)}`}
            </p>
          )}
          {joursRestants === null && (
            <p className="text-[10px]" style={{ color: 'var(--txt-3)' }}>
              {libelleDate}
            </p>
          )}
        </div>

        {/* Statut */}
        <div className="flex justify-center">
          <StatutDropdown
            statut={facture.statut}
            onSelect={(key) => onChangeStatut(facture.id, key)}
            disabled={!canEdit}
          />
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 justify-end">
          {canEdit && (
            <>
              {/* Une prevision s'emet par l'ecran qui montre ce qui part :
                  objet, delai, lignes. La pastille de statut, elle, saute
                  cette relecture et laisse la date d'emission a la date
                  prevue au lieu du jour du clic. */}
              {planifiee && onEmettre && (
                <button
                  onClick={() => onEmettre(facture)}
                  className="p-1.5 rounded-md transition-colors"
                  title="Émettre cette facture"
                  style={{ color: 'var(--blue)' }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elev)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={() => onEdit(facture)}
                className="p-1.5 rounded-md transition-colors"
                title="Modifier"
                style={{ color: 'var(--txt-3)' }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--bg-elev)'
                  e.currentTarget.style.color = 'var(--txt)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = ''
                  e.currentTarget.style.color = 'var(--txt-3)'
                }}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onDelete(facture.id)}
                className="p-1.5 rounded-md transition-colors"
                title="Supprimer"
                style={{ color: 'var(--txt-3)' }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--red-bg)'
                  e.currentTarget.style.color = 'var(--red)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = ''
                  e.currentTarget.style.color = 'var(--txt-3)'
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* ─── Mobile : card empilée verticalement (< sm) ───────────────────── */}
      <div
        className="sm:hidden flex flex-col gap-2 px-4 py-3"
        style={{
          borderTop: '1px solid var(--brd-sub)',
          opacity: dim ? 0.55 : 1,
        }}
      >
        {/* Ligne 1 : objet + statut à droite */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-medium text-sm" style={{ color: 'var(--txt)' }}>
                {facture.objet || `Facture ${type.label}`}
              </p>
              {retard && (
                <span
                  className="shrink-0 text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wide inline-flex items-center gap-1"
                  style={{ background: 'var(--red-bg)', color: 'var(--red)' }}
                  title={retardTitle}
                >
                  <AlertCircle className="w-3 h-3" />
                  {retardLabel}
                </span>
              )}
            </div>
            {TypeMetaPills}
            {showLotCol && lot && (
              <div className="mt-1.5">
                <LotChip lot={lot} lots={lots} />
              </div>
            )}
          </div>
          <div className="shrink-0">
            <StatutDropdown
              statut={facture.statut}
              onSelect={(key) => onChangeStatut(facture.id, key)}
              disabled={!canEdit}
            />
          </div>
        </div>

        {/* Ligne 2 : montants HT / TTC / échéance */}
        <div
          className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs"
          style={{ background: 'var(--bg-elev)' }}
        >
          <div>
            <span className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--txt-3)' }}>
              HT
            </span>
            <span className="ml-1.5 font-semibold" style={{ color: 'var(--txt)' }}>
              {fmtEur(facture.montant_ht)}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--txt-3)' }}>
              TTC
            </span>
            <span className="ml-1.5 font-semibold" style={{ color: 'var(--txt)' }}>
              {fmtEur(facture.montant_ttc)}
            </span>
          </div>
          <div className="text-right">
            <span className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--txt-3)' }}>
              {planifiee ? 'Prévue le' : 'Échéance'}
            </span>
            <span
              className="ml-1.5 font-medium"
              style={{ color: retard ? 'var(--red)' : 'var(--txt-2)' }}
            >
              {fmtDate(ech)}
            </span>
            {joursRestants !== null && !retard && (
              <span
                className="ml-1 text-[10px]"
                style={{
                  color: joursRestants <= 7 ? 'var(--amber)' : 'var(--txt-3)',
                }}
              >
                (
                {joursRestants === 0
                  ? 'auj.'
                  : `J${joursRestants > 0 ? '-' : '+'}${Math.abs(joursRestants)}`}
                )
              </span>
            )}
          </div>
        </div>

        {/* Ligne 3 : actions (uniquement si canEdit) */}
        {canEdit && (
          <div className="flex items-center justify-end gap-1">
            {planifiee && onEmettre && (
              <button
                onClick={() => onEmettre(facture)}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-xs"
                style={{
                  background: 'var(--bg-elev)',
                  color: 'var(--blue)',
                  border: '1px solid var(--brd-sub)',
                }}
              >
                <Send className="w-3 h-3" />
                Émettre
              </button>
            )}
            <button
              onClick={() => onEdit(facture)}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs"
              style={{
                background: 'var(--bg-elev)',
                color: 'var(--txt-2)',
                border: '1px solid var(--brd-sub)',
              }}
            >
              <Pencil className="w-3 h-3" />
              Modifier
            </button>
            <button
              onClick={() => onDelete(facture.id)}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs"
              style={{
                background: 'var(--bg-elev)',
                color: 'var(--red)',
                border: '1px solid var(--brd-sub)',
              }}
            >
              <Trash2 className="w-3 h-3" />
              Supprimer
            </button>
          </div>
        )}
      </div>
    </>
  )
}

function LotFacturationGauge({
  lot,
  lots,
  totalDevisHT,
  totalFactureHT,
  totalFactureTTC,
  totalRegle,
}) {
  const reste = totalDevisHT - totalFactureHT
  const pctFacture = totalDevisHT > 0 ? totalFactureHT / totalDevisHT : 0
  const pctEncaisse = totalFactureTTC > 0 ? totalRegle / totalFactureTTC : 0
  const color = lotColor(lot, lots)

  const badgeBg =
    pctFacture >= 0.999 && pctFacture <= 1.001
      ? 'var(--green-bg)'
      : pctFacture > 1.001
        ? 'var(--red-bg)'
        : 'var(--blue-bg)'
  const badgeCol =
    pctFacture >= 0.999 && pctFacture <= 1.001
      ? 'var(--green)'
      : pctFacture > 1.001
        ? 'var(--red)'
        : 'var(--blue)'
  const barCol =
    pctFacture >= 0.999 && pctFacture <= 1.001
      ? 'var(--green)'
      : pctFacture > 1.001
        ? 'var(--red)'
        : color

  return (
    <div
      className="rounded-xl p-4"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <LotChip lot={lot} lots={lots} />
          <span
            className="text-[10px] px-1.5 py-0.5 rounded font-medium"
            style={{ background: badgeBg, color: badgeCol }}
          >
            {(pctFacture * 100).toFixed(0)} % facturé
          </span>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span style={{ color: 'var(--txt-3)' }}>
            Facturé :{' '}
            <span className="font-semibold" style={{ color: 'var(--txt)' }}>
              {fmtEur(totalFactureHT)}
            </span>{' '}
            / {fmtEur(totalDevisHT)} HT
          </span>
          <span
            className="font-bold"
            style={{
              color: reste > 0.01 ? 'var(--amber)' : reste < -0.01 ? 'var(--red)' : 'var(--green)',
            }}
          >
            Reste : {fmtEur(reste)}
          </span>
        </div>
      </div>
      <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-elev)' }}>
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${Math.min(100 * 100)}%`, background: barCol }}
        />
      </div>
      {totalFactureTTC > 0 && (
        <div
          className="mt-3 pt-3 flex items-center justify-between text-xs"
          style={{ borderTop: '1px solid var(--brd-sub)' }}
        >
          <span style={{ color: 'var(--txt-3)' }}>
            Encaissement :{' '}
            <span className="font-semibold" style={{ color: 'var(--txt)' }}>
              {fmtEur(totalRegle)}
            </span>{' '}
            / {fmtEur(totalFactureTTC)} TTC
          </span>
          <span
            className="font-bold"
            style={{ color: pctEncaisse >= 1 ? 'var(--green)' : 'var(--blue)' }}
          >
            {(pctEncaisse * 100).toFixed(0)} %
          </span>
        </div>
      )}
    </div>
  )
}

// ─── Composant principal ──────────────────────────────────────────────────────
export default function FacturesTab() {
  const {
    project,
    projectId,
    lots,
    refDevisByLot,
    refSynthByLot,
    devisLinesByDevis,
    devisCatsByDevis,
  } = useProjet()
  // BUDGET-PERM (2026-04-20) — gating granulaire : l'onglet Factures est rattaché
  // à l'outil 'budget' (avec Budget réel + Dashboard). `canRead` ouvre la page,
  // `canEdit` conditionne création/édition/suppression/changement de statut.
  // NB : l'ancienne garde `canSeeFinance` (admin OR chargé_prod) a été retirée —
  // elle bloquait les coordinateurs/prestataires attachés avant même que la
  // nouvelle permission soit évaluée.
  const { loading: permLoading, can: canDo } = useProjectPermissions(projectId)
  const canRead = canDo(OUTILS.BUDGET, ACTIONS.READ)
  const canEdit = canDo(OUTILS.BUDGET, ACTIONS.EDIT)

  const [factures, setFactures] = useState([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [prevision, setPrevision] = useState(false)
  // Vrai quand la modale sert a emettre une prevision, pas a la modifier.
  const [emission, setEmission] = useState(false)

  /**
   * Le crayon ouvre l'ecran qui correspond a l'etat de la facture : une
   * planifiee n'est pas partie, il n'y a rien a lui demander d'autre que sa
   * prevision. Une facture emise, reglee ou annulee ouvre l'ecran d'emission,
   * qui porte en plus le bloc « chez Qonto ».
   */
  function ouvrirFacture(fac) {
    setEditing(fac)
    setEmission(false)
    if (fac?.statut === 'planifiee') setPrevision(true)
    else setModal(true)
  }

  /**
   * Emettre une prevision : l'ecran 2, pre-rempli de ce qu'elle porte, le
   * statut pose a « emise » et la date d'emission au JOUR DU CLIC et non a
   * la date prevue.
   *
   * Sans ce chemin, le seul moyen d'emettre une prevision etait la pastille
   * de statut, qui saute la relecture de l'objet, du delai et des lignes :
   * exactement ce que l'ecran d'emission existe pour montrer.
   */
  function emettreFacture(fac) {
    setEditing({ ...fac, statut: 'emise', date_emission: today() })
    setEmission(true)
    setModal(true)
  }
  const [deleting, setDeleting] = useState(null)
  // Refus de changement de statut depuis la pastille de la liste : { id, message }.
  const [blocageStatut, setBlocageStatut] = useState(null)
  const [statutFilter, setStatutFilter] = useState(null)
  // Scope unifié (identique au Dashboard / Budget Réel) :
  //   '__all__' = Agrégé (tous lots + orphelins)
  //   lotId     = un lot précis
  //   'orphans' = factures legacy sans lot_id (bucket "Hors lot")
  const [kpiScope, setKpiScope] = useState('__all__')
  const [showReglees, setShowReglees] = useState(false)

  // Les coûts rattachés, par facture. Lus dans v_facture_couts : les agrégats
  // PostgREST sont désactivés sur cette instance, et additionner les lignes
  // ici voudrait charger tout le budget réel dans un écran qui ne l'affiche
  // pas.
  const [coutsParFacture, setCoutsParFacture] = useState({})

  const load = useCallback(async () => {
    setLoading(true)
    // Paginé : PostgREST tronque à 1 000 lignes sans le dire. Et trié sur
    // l'id, qui est unique : date_emission est nullable et se répète, donc
    // l'ordre n'est pas stable d'une page à l'autre, ce qui fait sauter des
    // factures et en répéter d'autres.
    const data = await lireToutesLesPages((de, a) =>
      supabase
        .from('factures')
        .select('*')
        .eq('project_id', projectId)
        .order('id', { ascending: true })
        .range(de, a),
    )
    const liste = data || []
    setFactures(liste)

    // Filtree sur le projet et paginee, plutot que sur la liste des
    // identifiants : quelques milliers d'UUID dans l'URL butent sur la
    // longueur maximale d'une query string, et PostgREST tronque a 1 000
    // lignes sans le dire.
    const agg = await lireToutesLesPages((de, a) =>
      supabase
        .from('v_facture_couts')
        .select('facture_id, couts_externes, couts_internes, nb_lignes')
        .eq('project_id', projectId)
        .order('facture_id', { ascending: true })
        .range(de, a),
    )
    const table = {}
    for (const l of agg || []) table[l.facture_id] = l
    setCoutsParFacture(table)
    setLoading(false)
  }, [projectId])

  useEffect(() => {
    load()
  }, [load])

  // ── Lots actifs / archivés ─────────────────────────────────────────────────
  const activeLots = useMemo(() => lots.filter((l) => !l.archived), [lots])
  const isMultiLot = activeLots.length > 1

  // ── Auto-reset du scope si le lot sélectionné disparaît ────────────────────
  useEffect(() => {
    if (kpiScope === '__all__' || kpiScope === 'orphans') return
    if (!activeLots.some((l) => l.id === kpiScope)) setKpiScope('__all__')
  }, [activeLots, kpiScope])

  // ── Index lot par id (inclut les archivés pour affichage des factures anciennes) ─
  const lotById = useMemo(() => {
    const m = {}
    for (const l of lots) m[l.id] = l
    return m
  }, [lots])

  // ── Factures actives (non annulées) ────────────────────────────────────────
  const facturesActives = factures.filter((f) => f.statut !== 'annulee')

  // ── Factures dans le scope (agrégé / lot / orphelins) ──────────────────────
  // Mode agrégé = strictement identique au comportement historique (tous lots + orphelins).
  const scopedFactures = useMemo(() => {
    if (kpiScope === '__all__') return facturesActives
    if (kpiScope === 'orphans') return facturesActives.filter((f) => !f.lot_id)
    return facturesActives.filter((f) => f.lot_id === kpiScope)
  }, [kpiScope, facturesActives])

  // ── KPIs — calculés sur le scope courant ──────────────────────────────────
  const totalFactureHT = scopedFactures.reduce((s, f) => s + Number(f.montant_ht), 0)
  const totalFactureTTC = scopedFactures.reduce((s, f) => s + Number(f.montant_ttc || 0), 0)
  const totalRegle = scopedFactures
    .filter((f) => f.statut === 'reglee')
    .reduce((s, f) => s + Number(f.montant_ttc || 0), 0)
  const totalEnAttente = scopedFactures
    .filter((f) => f.statut === 'emise')
    .reduce((s, f) => s + Number(f.montant_ttc || 0), 0)
  const facturesEnRetard = scopedFactures.filter(isLate)
  const nbRetard = facturesEnRetard.length
  const pctEncaisse = totalFactureTTC > 0 ? totalRegle / totalFactureTTC : 0

  // ── Stats par lot (pour les jauges) ────────────────────────────────────────
  const statsByLot = useMemo(() => {
    const map = {}
    for (const lot of activeLots) {
      const lotFacts = facturesActives.filter((f) => f.lot_id === lot.id)
      const fHT = lotFacts.reduce((s, f) => s + Number(f.montant_ht), 0)
      const fTTC = lotFacts.reduce((s, f) => s + Number(f.montant_ttc || 0), 0)
      const reg = lotFacts
        .filter((f) => f.statut === 'reglee')
        .reduce((s, f) => s + Number(f.montant_ttc || 0), 0)
      map[lot.id] = {
        totalDevisHT: refSynthByLot[lot.id]?.totalHTFinal || 0,
        totalFactureHT: fHT,
        totalFactureTTC: fTTC,
        totalRegle: reg,
      }
    }
    return map
  }, [activeLots, facturesActives, refSynthByLot])

  // ── Tri + filtrage ─────────────────────────────────────────────────────────
  const matchesStatutFilter = (f) => {
    if (!statutFilter) return true
    if (statutFilter === 'retard') return isLate(f)
    return f.statut === statutFilter
  }
  // Le scope pilote le filtrage lot (agrégé = pas de filtre, sinon lot précis ou orphelins)
  const matchesScope = (f) => {
    if (kpiScope === '__all__') return true
    if (kpiScope === 'orphans') return !f.lot_id
    return f.lot_id === kpiScope
  }
  const filtered = factures.filter((f) => matchesStatutFilter(f) && matchesScope(f))
  const sorted = [...filtered].sort((a, b) => {
    const ka = sortKey(a)
    const kb = sortKey(b)
    if (ka !== kb) return ka - kb
    // Meme source que l'affichage et que la base : calculer sur date_envoi,
    // qui ne se saisit plus, mettait toutes les factures recentes au meme
    // rang de tri.
    const echA = echeanceFacture(a) || '9999-12-31'
    const echB = echeanceFacture(b) || '9999-12-31'
    return echA.localeCompare(echB)
  })
  const actives = sorted.filter((f) => f.statut !== 'reglee' && f.statut !== 'annulee')
  const finales = sorted.filter((f) => f.statut === 'reglee' || f.statut === 'annulee')

  const counts = {
    all: factures.length,
    planifiee: factures.filter((f) => f.statut === 'planifiee').length,
    emise: factures.filter((f) => f.statut === 'emise').length,
    reglee: factures.filter((f) => f.statut === 'reglee').length,
    annulee: factures.filter((f) => f.statut === 'annulee').length,
    retard: nbRetard,
  }
  const countByLot = useMemo(() => {
    const m = { none: 0 }
    for (const f of factures) {
      const k = f.lot_id || 'none'
      m[k] = (m[k] || 0) + 1
    }
    return m
  }, [factures])

  // ── Détection des lots-orphelins (factures avec lot_id inconnu) ───────────
  const hasOrphans = factures.some((f) => !f.lot_id)

  // ── Grid template : une colonne de plus en multi-lot ─────────────────────
  const GRID_SINGLE = '1.6fr 110px 110px 130px 140px 80px'
  const GRID_MULTI = '1.6fr 120px 100px 100px 120px 130px 70px'
  const showLotCol = isMultiLot || hasOrphans
  const gridCols = showLotCol ? GRID_MULTI : GRID_SINGLE

  // ── Handlers ──────────────────────────────────────────────────────────────
  async function handleSave(payload, id, lignes, signalerCreation) {
    let factureId = id
    if (id) {
      const { error } = await supabase.from('factures').update(payload).eq('id', id)
      // Sans ce controle, un update refuse laissait quand meme remplacer les
      // lignes : la facture gardait ses anciens montants, pas ses lignes.
      if (error) throw error
    } else {
      // On recupere l'id : les lignes s'y rattachent, et une facture creee
      // sans ses lignes serait a reprendre a la main.
      const { data, error } = await supabase.from('factures').insert(payload).select('id').single()
      if (error) throw error
      factureId = data?.id
      // Annonce l'id AVANT d'ecrire les lignes : si cette ecriture echoue, la
      // facture existe deja et la modale doit le savoir.
      if (factureId) signalerCreation?.(factureId)
    }
    // `lignes` vaut null quand la modale ne les a pas lues : il n'y a alors
    // rien a ecrire, et surtout rien a effacer.
    if (factureId && lignes) await remplacerLignes(factureId, lignes)
    setModal(false)
    setPrevision(false)
    setEditing(null)
    load()
  }

  async function handleChangeStatut(id, statut) {
    // La pastille de la liste change le statut sans passer par la modale :
    // sans ce controle, elle offrait le contournement exact du garde-fou que
    // la modale pose. Les lignes ne sont pas en memoire ici, on va les lire.
    if (statut === 'emise' || statut === 'reglee') {
      const f = factures.find((x) => x.id === id)
      const refus = await verifierLignes(f, statut)
      if (refus) {
        setBlocageStatut({ id, message: refus })
        return
      }
    }
    setBlocageStatut(null)
    const extra = statut === 'reglee' ? { date_reglement: today() } : {}
    const { error } = await supabase
      .from('factures')
      .update({ statut, ...extra })
      .eq('id', id)
    if (error) {
      setBlocageStatut({ id, message: error.message })
      return
    }
    setFactures((prev) => prev.map((f) => (f.id === id ? { ...f, statut, ...extra } : f)))
  }

  /** Rend un message si les lignes de la facture interdisent ce statut. */
  async function verifierLignes(facture, statut) {
    if (!facture) return ''
    const lignes = await chargerLignes(facture.id).catch(() => null)
    const synthese = facture.lot_id ? refSynthByLot[facture.lot_id] : null
    return refusChangementStatut(facture, lignes, synthese, statut)
  }

  async function handleDelete(id) {
    if (deleting !== id) {
      setDeleting(id)
      return
    }
    await supabase.from('factures').delete().eq('id', id)
    setDeleting(null)
    setFactures((prev) => prev.filter((f) => f.id !== id))
  }

  // BUDGET-PERM — attente de la résolution des permissions projet
  if (permLoading)
    return (
      <div
        className="flex items-center justify-center h-64 gap-2"
        style={{ color: 'var(--txt-3)' }}
      >
        <div
          className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
          style={{ borderColor: 'var(--blue)', borderTopColor: 'transparent' }}
        />
        <span className="text-sm">Chargement…</span>
      </div>
    )

  // BUDGET-PERM — prestataire sans droit 'budget' : refus explicite
  if (!canRead)
    return (
      <div
        className="flex items-center justify-center h-64 gap-2"
        style={{ color: 'var(--txt-3)' }}
      >
        <Receipt className="w-5 h-5" />
        <p className="text-sm">
          Accès refusé, vous n&apos;avez pas accès aux factures de ce projet.
        </p>
      </div>
    )

  return (
    <div className="flex flex-col min-h-full">
      {/* ── Header full-width avec border-bottom (pattern MateriélHeader) ── */}
      <div
        className="flex items-center justify-between gap-3 flex-wrap px-5 py-4"
        style={{ borderBottom: '1px solid var(--brd-sub)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: 'var(--blue-bg)' }}
          >
            <Receipt className="w-5 h-5" style={{ color: 'var(--blue)' }} />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold" style={{ color: 'var(--txt)' }}>
              Factures
            </h1>
            <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
              {factures.length} facture{factures.length !== 1 ? 's' : ''}
              {isMultiLot && ` · ${activeLots.length} lots`} · suivi comptable du projet
            </p>
          </div>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2 shrink-0">
            {/* Deux gestes, parce que ce sont deux moments : poser ce qu'on
                compte facturer, et emettre ce qui part chez le client. */}
            <button
              onClick={() => {
                setEditing(null)
                setPrevision(true)
              }}
              className="flex items-center gap-2 px-3 rounded-lg text-sm font-medium transition-colors"
              style={{
                minHeight: 44,
                background: 'var(--bg-elev)',
                border: '1px solid var(--brd)',
                color: 'var(--txt-2)',
              }}
              title="Poser ce que ce projet doit facturer, avant de l'émettre"
            >
              <CalendarPlus className="w-4 h-4" />
              <span className="hidden sm:inline">Poser une prévision</span>
            </button>
            <button
              onClick={() => {
                setEditing(null)
                setModal(true)
              }}
              className="flex items-center gap-2 px-3 rounded-lg text-sm font-medium text-white transition-opacity hover:opacity-90"
              style={{ minHeight: 44, background: 'var(--blue-solid)' }}
              title="Émettre une facture maintenant"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Nouvelle facture</span>
            </button>
          </div>
        )}
      </div>

      {/* ── Body : padding latéral cohérent avec MaterielTab/LivrablesTab ── */}
      <div className="p-4 sm:p-6 space-y-5 flex-1">
        {/* ── Notice lecture seule ──────────────────────────────────────────── */}
        {!canEdit && (
          <div
            className="rounded-lg px-3 py-2 text-xs flex items-center gap-2"
            style={{
              background: 'var(--bg-elev)',
              color: 'var(--txt-3)',
              border: '1px solid var(--brd-sub)',
            }}
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Vous avez accès en lecture seule, demandez un accès édition pour saisir des factures.
            </span>
          </div>
        )}

        {/* ── Sélecteur de scope unifié (en tête, comme Dashboard / Budget Réel) ── */}
        {isMultiLot && factures.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <LotScopeSelector
              lotsWithRef={activeLots}
              scope={kpiScope === 'orphans' ? '__all__' : kpiScope}
              onChange={setKpiScope}
              lotColor={(lotId, ordered) => {
                const lot = ordered.find((l) => l.id === lotId)
                return lot ? lotColor(lot, lots) : 'var(--txt-3)'
              }}
            />
            {hasOrphans && (
              <FilterChip
                label="Hors lot"
                count={countByLot.none}
                active={kpiScope === 'orphans'}
                onClick={() => setKpiScope(kpiScope === 'orphans' ? '__all__' : 'orphans')}
                color="var(--txt-3)"
              />
            )}
          </div>
        )}
        {/* Mono-lot : si des orphelins existent, on laisse un chip isolé */}
        {!isMultiLot && hasOrphans && factures.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className="text-[10px] font-bold uppercase tracking-wider mr-1"
              style={{ color: 'var(--txt-3)' }}
            >
              Lot
            </span>
            <FilterChip
              label="Tous"
              count={factures.length}
              active={kpiScope === '__all__'}
              onClick={() => setKpiScope('__all__')}
            />
            <FilterChip
              label="Hors lot"
              count={countByLot.none}
              active={kpiScope === 'orphans'}
              onClick={() => setKpiScope(kpiScope === 'orphans' ? '__all__' : 'orphans')}
              color="var(--txt-3)"
            />
          </div>
        )}

        {/* ── KPIs ───────────────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard
            label="Total facturé HT"
            value={fmtEur(totalFactureHT)}
            sub={`${fmtEur(totalFactureTTC)} TTC`}
            icon={Euro}
            color={{ bg: 'var(--blue-bg)', txt: 'var(--blue)' }}
          />
          <KpiCard
            label="Encaissé"
            value={fmtEur(totalRegle)}
            sub={`${(pctEncaisse * 100).toFixed(0)} % du total`}
            icon={CheckCircle2}
            color={{ bg: 'var(--green-bg)', txt: 'var(--green)' }}
          />
          <KpiCard
            label="En attente"
            value={fmtEur(totalEnAttente)}
            icon={Clock}
            color={{ bg: 'var(--amber-bg)', txt: 'var(--amber)' }}
          />
          <KpiCard
            label={nbRetard > 0 ? `${nbRetard} en retard` : 'Aucun retard'}
            value={
              nbRetard > 0
                ? fmtEur(facturesEnRetard.reduce((s, f) => s + Number(f.montant_ttc || 0), 0))
                : ''
            }
            icon={nbRetard > 0 ? AlertTriangle : TrendingUp}
            color={
              nbRetard > 0
                ? { bg: 'var(--red-bg)', txt: 'var(--red)' }
                : { bg: 'var(--green-bg)', txt: 'var(--green)' }
            }
          />
        </div>

        {/* ── Jauges "reste à facturer" : filtrées selon le scope ─────────────── */}
        {activeLots.length > 0 && kpiScope !== 'orphans' && (
          <div className="space-y-3">
            {(kpiScope === '__all__'
              ? activeLots
              : activeLots.filter((l) => l.id === kpiScope)
            ).map((lot) => {
              const s = statsByLot[lot.id] || {
                totalDevisHT: 0,
                totalFactureHT: 0,
                totalFactureTTC: 0,
                totalRegle: 0,
              }
              // Si ce lot n'a ni devis ni factures, on masque sa jauge (rien à afficher)
              if (s.totalDevisHT === 0 && s.totalFactureHT === 0) return null
              return (
                <LotFacturationGauge
                  key={lot.id}
                  lot={lot}
                  lots={lots}
                  totalDevisHT={s.totalDevisHT}
                  totalFactureHT={s.totalFactureHT}
                  totalFactureTTC={s.totalFactureTTC}
                  totalRegle={s.totalRegle}
                />
              )
            })}
          </div>
        )}

        {/* ── Filtres par statut ─────────────────────────────────────────────── */}
        {factures.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <FilterChip
              label="Toutes"
              count={counts.all}
              active={statutFilter === null}
              onClick={() => setStatutFilter(null)}
            />
            <FilterChip
              label="Planifiées"
              count={counts.planifiee}
              active={statutFilter === 'planifiee'}
              onClick={() => setStatutFilter(statutFilter === 'planifiee' ? null : 'planifiee')}
              color="var(--txt-3)"
            />
            <FilterChip
              label="Émises"
              count={counts.emise}
              active={statutFilter === 'emise'}
              onClick={() => setStatutFilter(statutFilter === 'emise' ? null : 'emise')}
              color="var(--blue)"
            />
            {counts.retard > 0 && (
              <FilterChip
                label="En retard"
                count={counts.retard}
                active={statutFilter === 'retard'}
                onClick={() => setStatutFilter(statutFilter === 'retard' ? null : 'retard')}
                color="var(--red)"
              />
            )}
            <FilterChip
              label="Réglées"
              count={counts.reglee}
              active={statutFilter === 'reglee'}
              onClick={() => setStatutFilter(statutFilter === 'reglee' ? null : 'reglee')}
              color="var(--green)"
            />
            {counts.annulee > 0 && (
              <FilterChip
                label="Annulées"
                count={counts.annulee}
                active={statutFilter === 'annulee'}
                onClick={() => setStatutFilter(statutFilter === 'annulee' ? null : 'annulee')}
                color="var(--txt-3)"
              />
            )}
          </div>
        )}

        {/* ── Tableau ─────────────────────────────────────────────────────────── */}
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
        >
          {/* Header de tableau (desktop uniquement — mobile utilise des cards
            avec labels explicites par section). */}
          <div
            className="hidden sm:grid px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider"
            style={{
              gridTemplateColumns: gridCols,
              background: 'var(--bg-elev)',
              color: 'var(--txt-3)',
              borderBottom: '1px solid var(--brd)',
            }}
          >
            <span>Facture</span>
            {showLotCol && <span>Lot</span>}
            <span className="text-right">Montant HT</span>
            <span className="text-right">Montant TTC</span>
            <span className="text-center">Échéance</span>
            <span className="text-center">Statut</span>
            <span />
          </div>

          {blocageStatut && (
            <div
              className="mx-4 mt-3 rounded-lg px-3 py-2 text-xs flex items-start gap-2"
              style={{ background: 'var(--red-bg)', color: 'var(--red)' }}
            >
              <span className="flex-1">
                Statut inchangé. {blocageStatut.message} Ouvre la facture pour corriger ses lignes.
              </span>
              <button
                type="button"
                onClick={() => setBlocageStatut(null)}
                className="shrink-0 underline"
                style={{ color: 'var(--red)' }}
              >
                Fermer
              </button>
            </div>
          )}
          {loading ? (
            <div
              className="flex items-center justify-center py-16 gap-2"
              style={{ color: 'var(--txt-3)' }}
            >
              <div
                className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
                style={{ borderColor: 'var(--blue)', borderTopColor: 'transparent' }}
              />
              <span className="text-sm">Chargement…</span>
            </div>
          ) : factures.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <div
                className="w-12 h-12 rounded-xl flex items-center justify-center"
                style={{ background: 'var(--bg-elev)' }}
              >
                <Receipt className="w-6 h-6" style={{ color: 'var(--txt-3)' }} />
              </div>
              <p className="text-sm font-medium" style={{ color: 'var(--txt-2)' }}>
                Aucune facture
              </p>
              <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
                {activeLots.length === 0
                  ? "Créez d'abord un lot dans l'onglet Devis"
                  : "Planifiez une facture ici avant de l'émettre dans Qonto"}
              </p>
              {canEdit && activeLots.length > 0 && (
                <button
                  onClick={() => {
                    setEditing(null)
                    setModal(true)
                  }}
                  className="mt-1 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white"
                  style={{ background: 'var(--blue-solid)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nouvelle facture
                </button>
              )}
            </div>
          ) : sorted.length === 0 ? (
            <div className="flex items-center justify-center py-10 gap-2">
              <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
                Aucune facture ne correspond aux filtres
              </p>
              <button
                onClick={() => {
                  setStatutFilter(null)
                  setKpiScope('__all__')
                }}
                className="text-xs px-2 py-0.5 rounded-md"
                style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
              >
                Réinitialiser
              </button>
            </div>
          ) : (
            <>
              {actives.map((f) => (
                <FactureLine
                  key={f.id}
                  facture={f}
                  lot={f.lot_id ? lotById[f.lot_id] : null}
                  lots={lots}
                  showLotCol={showLotCol}
                  couts={coutsParFacture[f.id]}
                  gridCols={gridCols}
                  canEdit={canEdit}
                  onEdit={(fac) => {
                    ouvrirFacture(fac)
                  }}
                  onEmettre={emettreFacture}
                  onDelete={handleDelete}
                  onChangeStatut={handleChangeStatut}
                />
              ))}

              {finales.length > 0 && (
                <>
                  <button
                    onClick={() => setShowReglees((v) => !v)}
                    className="w-full flex items-center gap-2 px-4 py-2 text-[11px] font-medium transition-colors"
                    style={{
                      background: 'var(--bg-elev)',
                      color: 'var(--txt-3)',
                      borderTop: '1px solid var(--brd-sub)',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--bg-elev)')}
                  >
                    {showReglees ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span className="uppercase tracking-wide">
                      Factures finalisées · {finales.length}
                    </span>
                    <span className="ml-auto" style={{ color: 'var(--txt-3)' }}>
                      {showReglees ? 'Masquer' : 'Afficher'}
                    </span>
                  </button>
                  {showReglees &&
                    finales.map((f) => (
                      <FactureLine
                        key={f.id}
                        facture={f}
                        lot={f.lot_id ? lotById[f.lot_id] : null}
                        lots={lots}
                        showLotCol={showLotCol}
                  couts={coutsParFacture[f.id]}
                        gridCols={gridCols}
                        dim
                        canEdit={canEdit}
                        onEdit={(fac) => {
                          ouvrirFacture(fac)
                        }}
                        onEmettre={emettreFacture}
                        onDelete={handleDelete}
                        onChangeStatut={handleChangeStatut}
                      />
                    ))}
                </>
              )}
            </>
          )}
        </div>
      </div>
      {/* /body */}

      {/* Confirmation suppression */}
      {deleting && (
        <ConfirmSuppression
          facture={factures.find((f) => f.id === deleting)}
          onConfirm={() => handleDelete(deleting)}
          onCancel={() => setDeleting(null)}
        />
      )}

      {/* Écran 1 : poser une prévision */}
      <PrevisionModal
        open={prevision}
        onClose={() => {
          setPrevision(false)
          setEditing(null)
        }}
        onSave={handleSave}
        facture={editing}
        project={project}
        projectId={projectId}
        factures={factures}
        lots={lots}
        activeLots={activeLots}
        refDevisByLot={refDevisByLot}
        refSynthByLot={refSynthByLot}
      />

      {/* Écrans 2 et 3 : émettre, et modifier une facture partie */}
      <FactureModal
        open={modal}
        onClose={() => {
          setModal(false)
          setEditing(null)
          setEmission(false)
        }}
        onSave={handleSave}
        facture={editing}
        emission={emission}
        projectId={projectId}
        lots={lots}
        activeLots={activeLots}
        refDevisByLot={refDevisByLot}
        refSynthByLot={refSynthByLot}
        project={project}
        factures={factures}
        devisLinesByDevis={devisLinesByDevis}
        devisCatsByDevis={devisCatsByDevis}
      />
    </div>
  )
}
