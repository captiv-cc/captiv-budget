// ════════════════════════════════════════════════════════════════════════════
// PlanEditor — éditeur canvas d'un plan technique (tldraw + Yjs collab)
// ════════════════════════════════════════════════════════════════════════════
//
// V0 POC : monte tldraw en overlay plein écran, collab temps réel via
// useYjsTldraw (channel plan-canvas:<id>), autosave debounce 2s de l'état
// Yjs dans plans_canvas.ydoc_state, restauration au mount.
//
// Ouvert depuis PlansTab via URL state ?canvas=<id> (même pattern que le
// viewer de fonds ?plan=<id>). Phases suivantes : fond de plan en background,
// bibliothèque Captiv, shapes custom, export PDF — cf. docs/CHANTIER_PLANS.md.
// ════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { Tldraw, DefaultStylePanel, useEditor, useValue } from 'tldraw'
import 'tldraw/tldraw.css'
import {
  ArrowLeft,
  Calculator,
  ChevronDown,
  ClipboardList,
  Download,
  History,
  Image as ImageIcon,
  Loader2,
  Ruler,
  Share2,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import {
  getCanvas,
  saveCanvasState,
  updateCanvas,
  duplicateCanvas,
  getCanvasVersionState,
} from '../../../lib/plansCanvas'
import { listComments, subscribeToComments, createAnchoredComment } from '../../../lib/plansCanvasShare'
import { getPlan, listPlanCategories } from '../../../lib/plans'
import {
  makeCaptivAssetStore,
  ensureFondShape,
  FOND_SHAPE_ID,
  FOND_ASSET_ID,
} from '../../../lib/plansCanvasFond'
import FondPickerModal from './FondPickerModal'
import { useYjsTldraw, encodeDocState, compactDocState } from '../../../hooks/useYjsTldraw'
import { useAuth } from '../../../contexts/AuthContext'
import { notify } from '../../../lib/notify'
import { confirm } from '../../../lib/confirm'
import { CameraShapeUtil } from './shapes/CameraShapeUtil'
import { ItemShapeUtil } from './shapes/ItemShapeUtil'
import { RailCamShapeUtil } from './shapes/RailCamShapeUtil'
import { SpiderCamShapeUtil } from './shapes/SpiderCamShapeUtil'
import { ZoneShapeUtil } from './shapes/ZoneShapeUtil'
import { CotationShapeUtil } from './shapes/CotationShapeUtil'
import { CableShapeUtil, CableTool, CableBindingUtil } from './shapes/CableShapeUtil'
import { CAPTIV_SHAPE_TYPES } from './shapes/camUtils'
import { setPageMetersPerPx, pageMetersPerPx } from './shapes/scale'
import { FocaleCalcModal } from './FocaleCalc'
import LibraryPanel, { LIB_DRAG_MIME, placeCatalogItem } from './LibraryPanel'
import PlanSidePanel from './PlanSidePanel'
import PlanShareModal from './PlanShareModal'
import NomenclatureModal from './NomenclatureModal'
import PlanVersionsModal, { restoreStateIntoEditor } from './PlanVersionsModal'
import PlanVersionViewer from './PlanVersionViewer'
import PlanCommentMarkers from './PlanCommentMarkers'
import { exportPlanPdf, makeExportHandle } from '../../../lib/planPdfExport'
import { resolveCartoucheLogos } from '../../../lib/plansCanvasCartouche'
import PdfPreviewModal from '../../materiel/components/PdfPreviewModal'
import PlanCartoucheModal from './PlanCartoucheModal'

const STATUT_BADGE = {
  brouillon: { label: 'Brouillon', color: '#a8a8a8' },
  partage_client: { label: 'Partagé', color: '#4d9fff' },
  valide: { label: 'Validé', color: '#00c875' },
}

const AUTOSAVE_MS = 2000
const CUSTOM_SHAPE_UTILS = [
  CameraShapeUtil,
  ItemShapeUtil,
  RailCamShapeUtil,
  SpiderCamShapeUtil,
  ZoneShapeUtil,
  CotationShapeUtil,
  CableShapeUtil,
]
const CUSTOM_TOOLS = [CableTool]
const CUSTOM_BINDING_UTILS = [CableBindingUtil]

// Visibilité par couche : meta.hidden posé par le panneau Layers.
function getShapeVisibility(shape) {
  return shape.meta?.hidden ? 'hidden' : 'inherit'
}

// StylePanel contextuel : pour une sélection 100% Captiv (caméras/items),
// le panneau natif se réduirait à un slider d'opacité orphelin → on le
// masque (nos Propriétés font le travail). Il reste pour le dessin libre.
function CaptivStylePanel(props) {
  const editor = useEditor()
  const onlyCaptiv = useValue(
    'selection-only-captiv',
    () => {
      const sel = editor.getSelectedShapes()
      return sel.length > 0 && sel.every((s) => CAPTIV_SHAPE_TYPES.includes(s.type))
    },
    [editor],
  )
  if (onlyCaptiv) return null
  return <DefaultStylePanel {...props} />
}

// Menu déroulant compact de la top bar (Plan ▾ / Exporter ▾).
function DropMenu({ label, icon: Icon, items }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-md"
        style={{ background: 'var(--bg)', border: '1px solid var(--brd)', color: 'var(--txt-2)' }}
      >
        {Icon && <Icon className="w-3.5 h-3.5" />}
        {label}
        <ChevronDown className="w-3 h-3" />
      </button>
      {open && (
        <>
          {/* Au-dessus de l'UI tldraw (StylePanel & co ~z600 dans le même
              stacking context que la top bar). */}
          <div className="fixed inset-0 z-[899]" onClick={() => setOpen(false)} />
          <div
            className="absolute right-0 top-full mt-1 z-[900] min-w-[190px] rounded-lg py-1"
            style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd)', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}
          >
            {items.filter(Boolean).map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setOpen(false)
                  item.onClick()
                }}
                className="w-full flex items-center gap-2 text-left text-xs font-semibold px-3 py-2"
                style={{ color: item.color || 'var(--txt-2)' }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hov)' }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
              >
                {item.icon && <item.icon className="w-3.5 h-3.5" />}
                <span className="flex-1">{item.label}</span>
                {item.badge && (
                  <span className="text-[10px]" style={{ color: 'var(--txt-3)' }}>
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

// Aide discrète : bouton « ? » en bas à droite du canvas → raccourcis.
const SHORTCUTS = [
  ['V', 'Sélection'],
  ['H', 'Main (déplacer la vue)'],
  ['C', 'Câble (dernier type utilisé)'],
  ['X', 'Zone nommée'],
  ['M', 'Cotation'],
  ['D', 'Dessin libre'],
  ['T', 'Texte'],
  ['Suppr', 'Supprimer la sélection'],
  ['⌘Z / ⌘⇧Z', 'Annuler / rétablir'],
  ['⌘D', 'Dupliquer la sélection'],
]

function ShortcutsHelp() {
  const [open, setOpen] = useState(false)
  return (
    <div className="absolute bottom-3 right-3" style={{ zIndex: 400 }}>
      {open && (
        <div
          className="absolute bottom-9 right-0 w-60 rounded-xl p-3"
          style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd)', boxShadow: '0 8px 24px rgba(0,0,0,0.4)' }}
        >
          <div className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: 'var(--txt-3)' }}>
            Raccourcis
          </div>
          {SHORTCUTS.map(([key, label]) => (
            <div key={key} className="flex items-center gap-2 py-0.5">
              <kbd
                className="text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0"
                style={{ background: 'var(--bg)', border: '1px solid var(--brd)', color: 'var(--txt-2)', minWidth: 24, textAlign: 'center' }}
              >
                {key}
              </kbd>
              <span className="text-[11px]" style={{ color: 'var(--txt-2)' }}>
                {label}
              </span>
            </div>
          ))}
          <div className="text-[10px] mt-2 pt-2" style={{ color: 'var(--txt-3)', borderTop: '1px solid var(--brd)' }}>
            Câble : clic par clic, double-clic pour terminer, Échap pour annuler.
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-7 h-7 rounded-full text-xs font-bold"
        style={{
          background: open ? 'var(--blue-solid)' : 'var(--bg-elev)',
          border: '1px solid var(--brd)',
          color: open ? '#fff' : 'var(--txt-3)',
        }}
        title="Raccourcis clavier"
      >
        ?
      </button>
    </div>
  )
}

// Bandeau d'aide de l'outil plume (câbles) : visible tant que l'outil est
// actif — comment tracer, comment terminer, comment annuler.
function CableToolHint() {
  const editor = useEditor()
  const isActive = useValue('is-cable-tool', () => editor.getCurrentToolId() === 'captiv-cable', [editor])
  if (!isActive) return null
  return (
    <div
      className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-3 text-xs px-3.5 py-2 rounded-lg pointer-events-none"
      style={{ zIndex: 400, background: 'var(--bg-elev)', border: '1px solid var(--brd)', color: 'var(--txt)', boxShadow: '0 4px 16px rgba(0,0,0,0.3)' }}
    >
      <span className="font-bold">Tracé de câble</span>
      <span style={{ color: 'var(--txt-2)' }}>
        <b>Clic</b> : ajouter un point
      </span>
      <span style={{ color: 'var(--txt-2)' }}>
        <b>Double-clic</b> ou <b>Entrée</b> : terminer
      </span>
      <span style={{ color: 'var(--txt-2)' }}>
        <b>Échap</b> : annuler
      </span>
    </div>
  )
}

// UI native élaguée : le menu principal fait doublon avec notre top bar
// (export, etc.). On garde la toolbar, le zoom, les pages (multi-configs
// J1/J2), les quick actions (undo/redo) et le StylePanel (couleurs du dessin
// libre — plus de collision depuis que nos panneaux sont hors canvas).
const TLDRAW_COMPONENTS = {
  MainMenu: null,
  HelpMenu: null,
  DebugMenu: null,
  DebugPanel: null,
  StylePanel: CaptivStylePanel,
}

export default function PlanEditor({ canvasId, onClose, readOnly = false }) {
  const { user, org } = useAuth()
  const [canvas, setCanvas] = useState(null)
  const [categories, setCategories] = useState([])
  const [loadError, setLoadError] = useState(null)
  const [saveState, setSaveState] = useState('idle') // idle | dirty | saving | saved
  const [editingTitle, setEditingTitle] = useState(false)

  // ── Chargement de la row (titre + ydoc_state persisté) ────────────────────
  useEffect(() => {
    let alive = true
    setCanvas(null)
    setLoadError(null)
    getCanvas(canvasId)
      .then((row) => {
        if (alive) setCanvas(row)
      })
      .catch((err) => {
        if (alive) setLoadError(err?.message || String(err))
      })
    return () => {
      alive = false
    }
  }, [canvasId])

  useEffect(() => {
    if (org?.id) listPlanCategories(org.id).then(setCategories).catch(() => {})
  }, [org?.id])

  // ── Asset store : fonds + images collées, résolus par chemin storage ──────
  const canvasRef = useRef(null)
  canvasRef.current = canvas
  const assetStore = useMemo(
    () =>
      makeCaptivAssetStore(() => ({
        projectId: canvasRef.current?.project_id,
        canvasId,
      })),
    [canvasId],
  )

  // ── Autosave debounce ──────────────────────────────────────────────────────
  const saveTimer = useRef(null)
  const docRef = useRef(null)
  const pendingRef = useRef(false)

  // Peers frais pour l'élection du « sauveur » (flushSave est un callback figé).
  const peersRef = useRef([])

  const flushSave = useCallback(async () => {
    const doc = docRef.current
    if (!doc) return
    // Élection : quand plusieurs éditeurs sont présents, seul le client au
    // plus petit clientID écrit (tous ont le même état CRDT — inutile que
    // chacun sauve toutes les 2 s).
    const peers = peersRef.current
    if (peers.length && Math.min(...peers.map((p) => p.clientId)) < doc.clientID) {
      pendingRef.current = false
      setSaveState('saved')
      return
    }
    pendingRef.current = false
    setSaveState('saving')
    try {
      // Seul au monde → on en profite pour COMPACTER l'état persisté
      // (l'historique CRDT grossit indéfiniment sinon).
      const state = peers.length === 0 ? compactDocState(doc) : encodeDocState(doc)
      await saveCanvasState(canvasId, state, { userId: user?.id })
      // Si de nouvelles modifs sont arrivées pendant l'écriture, on reste dirty.
      setSaveState(pendingRef.current ? 'dirty' : 'saved')
    } catch (err) {
      setSaveState('dirty')
      notify.error('Sauvegarde du plan échouée : ' + (err?.message || err))
    }
  }, [canvasId, user?.id])

  const onDirty = useCallback(() => {
    pendingRef.current = true
    setSaveState('dirty')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flushSave, AUTOSAVE_MS)
  }, [flushSave])

  // Flush au démontage (fermeture de l'éditeur) si des modifs attendent.
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current)
      if (pendingRef.current) flushSave()
    },
    [flushSave],
  )

  // ── Collab : store tldraw synchronisé Yjs ──────────────────────────────────
  const { store, doc, status, peers } = useYjsTldraw({
    canvasId,
    initialStateB64: canvas?.ydoc_state || null,
    onDirty,
    assetStore,
    extraShapeUtils: CUSTOM_SHAPE_UTILS,
    extraBindingUtils: CUSTOM_BINDING_UTILS,
    // On attend d'avoir chargé la row pour ne pas rater la restauration.
    enabled: Boolean(canvas),
  })
  docRef.current = doc
  peersRef.current = peers

  // ── Montage tldraw : lecture seule + insertion du fond ────────────────────
  const editorRef = useRef(null)
  const [editorInstance, setEditorInstance] = useState(null)
  const handleMount = useCallback(
    (editor) => {
      editorRef.current = editor
      setEditorInstance(editor)
      if (readOnly) {
        editor.updateInstanceState({ isReadonly: true })
        return
      }
      // Réplique l'échelle persistée dans la meta de page (lue par les
      // cotations/zones). Léger différé : laisse la sync Yjs initiale poser
      // une éventuelle meta déjà présente dans le doc.
      const ratio = canvasRef.current?.echelle_ratio
      if (ratio) {
        setTimeout(() => {
          try {
            const page = editor.getCurrentPage()
            if (page && !page.meta?.metersPerPx) setPageMetersPerPx(editor, Number(ratio))
          } catch {
            /* noop */
          }
        }, 600)
      }
      const fondId = canvasRef.current?.fond_id
      if (!fondId) return
      // Fire and forget : le fond apparaît dès que le fichier est téléchargé.
      getPlan(fondId)
        .then((fond) => ensureFondShape(editor, fond))
        .catch((err) => {
          notify.error('Fond de plan indisponible : ' + (err?.message || err))
        })
    },
    [readOnly],
  )

  // ── Calculateur focale (standalone) + mesure de distance sur le plan ──────
  const [calcOpen, setCalcOpen] = useState(false)
  const [nomenclatureOpen, setNomenclatureOpen] = useState(false)
  const [cartoucheOpen, setCartoucheOpen] = useState(false)

  // ── Raccourcis clavier Captiv (C câble, X zone, M cotation) ───────────────
  // Capture : on court-circuite les raccourcis natifs tldraw sur ces touches.
  useEffect(() => {
    if (readOnly) return undefined
    const onKey = (e) => {
      const editor = editorRef.current
      if (!editor || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      )
        return
      const key = e.key.toLowerCase()
      if (key === 'c') {
        const last = localStorage.getItem('plans-last-cable') || 'sdi'
        editor.setCurrentTool('captiv-cable', { cableType: last })
      } else if (key === 'x') {
        placeCatalogItem(editor, 'zone')
      } else if (key === 'm') {
        placeCatalogItem(editor, 'cotation')
      } else {
        return
      }
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [readOnly])

  // ── Alerte : modification d'un plan VALIDÉ (une fois par session) ──────────
  const validWarnedRef = useRef(false)
  useEffect(() => {
    if (readOnly || !editorInstance || canvas?.statut !== 'valide') {
      validWarnedRef.current = false
      return undefined
    }
    const unlisten = editorInstance.store.listen(
      () => {
        if (validWarnedRef.current) return
        validWarnedRef.current = true
        notify.error(
          'Ce plan est VALIDÉ : tes modifications seront visibles par les destinataires. Repasse-le en « Partagé » ou fige une nouvelle version.',
          { duration: 7000 },
        )
      },
      { source: 'user', scope: 'document' },
    )
    return unlisten
  }, [readOnly, editorInstance, canvas?.statut])
  const [measureReq, setMeasureReq] = useState(null) // { shapeId } | null

  useEffect(() => {
    const onReq = (e) => {
      const editor = editorRef.current
      if (!editor) return
      if (!pageMetersPerPx(editor)) {
        notify.error('Définis d’abord l’échelle du plan (bouton Échelle)')
        return
      }
      setMeasureReq({ shapeId: e.detail?.shapeId || null })
    }
    window.addEventListener('captiv-plan-measure', onReq)
    return () => window.removeEventListener('captiv-plan-measure', onReq)
  }, [])

  function handleMeasureClick(e) {
    const editor = editorRef.current
    if (!editor || !measureReq) return
    const target = editor.screenToPage({ x: e.clientX, y: e.clientY })
    let origin = null
    if (measureReq.shapeId) {
      const shape = editor.getShape(measureReq.shapeId)
      if (shape) {
        // Apex de la caméra (position réelle de la cam dans le cône).
        const transform = editor.getShapePageTransform(shape.id)
        origin = transform.applyToPoint({ x: shape.props.w / 2, y: shape.props.h })
      }
    }
    const mpp = pageMetersPerPx(editor)
    if (origin && mpp) {
      const meters = Math.hypot(target.x - origin.x, target.y - origin.y) * mpp
      window.dispatchEvent(new CustomEvent('captiv-plan-measure-result', { detail: { meters } }))
      notify.success(`Distance mesurée : ${meters.toFixed(1)} m`)
    }
    setMeasureReq(null)
  }

  // ── Étalonnage de l'échelle (2 clics + distance réelle) ───────────────────
  const [calibrating, setCalibrating] = useState(false)
  const [calibPoints, setCalibPoints] = useState([]) // [{page:{x,y}, screen:{x,y}}]
  const [calibMeters, setCalibMeters] = useState('')

  function startCalibration() {
    setCalibrating(true)
    setCalibPoints([])
    setCalibMeters('')
  }

  function cancelCalibration() {
    setCalibrating(false)
    setCalibPoints([])
  }

  function handleCalibClick(e) {
    const editor = editorRef.current
    if (!editor) return
    const rect = e.currentTarget.getBoundingClientRect()
    const page = editor.screenToPage({ x: e.clientX, y: e.clientY })
    const point = { page, screen: { x: e.clientX - rect.left, y: e.clientY - rect.top } }
    setCalibPoints((prev) => (prev.length >= 2 ? prev : [...prev, point]))
  }

  async function applyCalibration(e) {
    e.preventDefault()
    const meters = parseFloat(String(calibMeters).replace(',', '.'))
    if (!meters || meters <= 0 || calibPoints.length !== 2) return
    const [p1, p2] = calibPoints
    const distPx = Math.hypot(p2.page.x - p1.page.x, p2.page.y - p1.page.y)
    if (distPx < 1) {
      notify.error('Les deux points sont trop proches')
      return
    }
    const metersPerPx = meters / distPx
    try {
      setPageMetersPerPx(editorRef.current, metersPerPx)
      await updateCanvas(canvasId, { echelle_ratio: metersPerPx, updated_by: user?.id })
      setCanvas((p) => ({ ...p, echelle_ratio: metersPerPx }))
      notify.success('Échelle définie : les cotations et zones affichent des mètres')
    } catch (err) {
      notify.error('Enregistrement de l’échelle impossible : ' + (err?.message || err))
    }
    cancelCalibration()
  }

  // ── Partage client + commentaires ancrés ──────────────────────────────────
  const [shareOpen, setShareOpen] = useState(false)
  const [comments, setComments] = useState([])
  const [selectedCommentId, setSelectedCommentId] = useState(null)

  useEffect(() => {
    if (!canvas?.id) return undefined
    let alive = true
    const refresh = () =>
      listComments(canvasId)
        .then((rows) => {
          if (alive) setComments(rows)
        })
        .catch(() => {})
    refresh()
    const unsubscribe = subscribeToComments(canvasId, refresh)
    return () => {
      alive = false
      unsubscribe()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas?.id, canvasId])

  const focusComment = useCallback((comment) => {
    setSelectedCommentId(comment.id)
    const editor = editorRef.current
    if (editor && comment.anchor_x != null) {
      editor.centerOnPoint(
        { x: Number(comment.anchor_x), y: Number(comment.anchor_y) },
        { animation: { duration: 250 } },
      )
    }
  }, [])

  // ── Commentaire équipe ancré (marqueur posé depuis le desk) ───────────────
  const [placingComment, setPlacingComment] = useState(false)
  const [commentDraft, setCommentDraft] = useState(null) // { page:{x,y}, screen:{x,y} }
  const [commentInternal, setCommentInternal] = useState(true)
  const [commentSending, setCommentSending] = useState(false)

  function handleCommentPlaceClick(e) {
    const editor = editorRef.current
    if (!editor) return
    const rect = e.currentTarget.getBoundingClientRect()
    setCommentDraft({
      page: editor.screenToPage({ x: e.clientX, y: e.clientY }),
      screen: { x: e.clientX - rect.left, y: e.clientY - rect.top },
    })
  }

  function cancelComment() {
    setPlacingComment(false)
    setCommentDraft(null)
  }

  async function submitComment(e) {
    e.preventDefault()
    const body = e.currentTarget.elements.body.value.trim()
    if (!body || !commentDraft || commentSending) return
    setCommentSending(true)
    try {
      await createAnchoredComment({
        canvasId,
        anchorX: commentDraft.page.x,
        anchorY: commentDraft.page.y,
        body,
        userId: user?.id,
        internal: commentInternal,
      })
      cancelComment()
      // Le marqueur arrive par realtime (subscribeToComments).
    } catch (err) {
      notify.error('Commentaire impossible : ' + (err?.message || err))
    } finally {
      setCommentSending(false)
    }
  }

  // ── Remplacement du fond de plan ───────────────────────────────────────────
  const [fondModalOpen, setFondModalOpen] = useState(false)

  async function replaceFond(fond) {
    const editor = editorRef.current
    if (!editor) return
    try {
      // 1. Persiste le choix sur la row.
      await updateCanvas(canvasId, { fond_id: fond?.id || null, updated_by: user?.id })
      setCanvas((p) => ({ ...p, fond_id: fond?.id || null }))

      // 2. Retire l'ancien fond du document (en mémorisant son état visuel).
      const old = editor.getShape(FOND_SHAPE_ID)
      const prevState = old ? { opacity: old.opacity, hidden: old.meta?.hidden } : null
      if (old) {
        if (old.isLocked) editor.updateShape({ id: old.id, type: old.type, isLocked: false })
        editor.deleteShapes([FOND_SHAPE_ID])
      }
      if (editor.getAsset(FOND_ASSET_ID)) editor.deleteAssets([FOND_ASSET_ID])

      // 3. Insère le nouveau (synchronisé Yjs → visible en live chez les
      //    collaborateurs), en réappliquant opacité/visibilité de couche.
      if (fond) {
        await ensureFondShape(editor, fond)
        if (prevState && (prevState.opacity != null || prevState.hidden)) {
          const created = editor.getShape(FOND_SHAPE_ID)
          if (created) {
            editor.updateShape({ id: created.id, type: created.type, isLocked: false })
            editor.updateShape({
              id: created.id,
              type: created.type,
              opacity: prevState.opacity ?? 1,
              meta: { ...created.meta, hidden: prevState.hidden || false },
              isLocked: true,
            })
          }
        }
      }
      setFondModalOpen(false)
      notify.success(fond ? 'Fond de plan remplacé' : 'Fond de plan retiré')
    } catch (err) {
      notify.error('Remplacement du fond échoué : ' + (err?.message || err))
    }
  }

  // ── Export PNG / PDF (avec prévisualisation avant téléchargement) ─────────
  const [exporting, setExporting] = useState(false)
  const [exportPreview, setExportPreview] = useState(null) // { handle, isImage, title }

  async function exportImage() {
    const editor = editorRef.current
    const ids = editor ? [...editor.getCurrentPageShapeIds()] : []
    if (!ids.length) {
      notify.error('Rien à exporter : le plan est vide')
      return null
    }
    // Même plafond de résolution que le PDF : le rendu 2× d'un grand fond
    // rasterisé coûte plusieurs secondes pour rien.
    const bounds = editor.getCurrentPageBounds()
    const scale = Math.min(2, 4096 / Math.max(bounds?.width || 2048, bounds?.height || 2048))
    const { blob } = await editor.toImage(ids, { format: 'png', background: true, scale, padding: 24 })
    return blob
  }

  async function handleExport(format) {
    if (exporting) return
    setExporting(true)
    const title = `${canvas?.titre || 'Plan'}, export ${format === 'png' ? 'PNG' : 'PDF'}`
    // La modale s'ouvre TOUT DE SUITE en état de chargement (spinner) :
    // le rendu du canvas peut prendre quelques secondes sur un grand plan.
    setExportPreview({ handle: null, isImage: format === 'png', title })
    try {
      if (format === 'png') {
        const blob = await exportImage()
        if (!blob) {
          setExportPreview(null)
          return
        }
        const nomFichier = (canvas?.titre || 'plan').replace(/[^a-zA-Z0-9À-ÿ ._-]/g, '').trim()
        setExportPreview({ handle: makeExportHandle(blob, `${nomFichier}.png`), isImage: true, title })
      } else {
        const catLabel = categories.find((c) => c.id === canvas?.category_id)?.label
        // Cartouche : logos résolus en dataURLs (storage / URL org).
        const logoImages = canvas?.cartouche ? await resolveCartoucheLogos(canvas.cartouche) : []
        const handle = await exportPlanPdf(editorRef.current, {
          titre: canvas?.titre || 'Plan technique',
          sousTitre: catLabel || '',
          footer: 'Généré par DESK.',
          cartouche: canvas?.cartouche || null,
          logoImages,
          version: canvas?.version_current || 1,
          metersPerPx: pageMetersPerPx(editorRef.current) || Number(canvas?.echelle_ratio) || 0,
        })
        if (!handle) {
          setExportPreview(null)
          notify.error('Rien à exporter : le plan est vide')
          return
        }
        setExportPreview({ handle, isImage: false, title })
      }
    } catch (err) {
      setExportPreview(null)
      notify.error('Export échoué : ' + (err?.message || err))
    } finally {
      setExporting(false)
    }
  }

  function closeExportPreview() {
    exportPreview?.handle?.revoke()
    setExportPreview(null)
  }

  // ── Miniature JPEG de l'état courant (cards + versions) ──────────────────
  const makeThumbnail = useCallback(async () => {
    const editor = editorRef.current
    if (!editor) return null
    const ids = [...editor.getCurrentPageShapeIds()]
    if (!ids.length) return null
    const bounds = editor.getCurrentPageBounds()
    const scale = Math.min(1, 480 / Math.max(bounds?.width || 480, bounds?.height || 480))
    const { blob } = await editor.toImage(ids, { format: 'jpeg', background: true, scale, quality: 0.8 })
    return blobToDataURL(blob)
  }, [])

  // Miniature périodique : la vignette de la card ne dépend plus d'une
  // fermeture propre de l'onglet (toutes les 2 min, sauveur élu uniquement).
  useEffect(() => {
    if (readOnly) return undefined
    const interval = setInterval(async () => {
      const currentPeers = peersRef.current
      if (!editorRef.current) return
      if (currentPeers.length && Math.min(...currentPeers.map((p) => p.clientId)) < docRef.current?.clientID) return
      try {
        const dataUrl = await makeThumbnail()
        if (dataUrl) await updateCanvas(canvasId, { snapshot_svg: dataUrl })
      } catch {
        /* best effort */
      }
    }, 120000)
    return () => clearInterval(interval)
  }, [readOnly, canvasId, makeThumbnail])

  // Image de comparaison : l'état ACTUEL du plan en PNG transparent, borné
  // aux bounds de page (le viewer de version le superpose en calque, aligné
  // en coordonnées page).
  const makeCompareImage = useCallback(async () => {
    const editor = editorRef.current
    if (!editor) return null
    const ids = [...editor.getCurrentPageShapeIds()]
    if (!ids.length) return null
    const bounds = editor.getCurrentPageBounds()
    if (!bounds) return null
    const scale = Math.min(2, 4096 / Math.max(bounds.width, bounds.height))
    const { blob } = await editor.toImage(ids, {
      format: 'png',
      background: false,
      bounds,
      padding: 0,
      scale,
    })
    return {
      url: URL.createObjectURL(blob),
      bounds: { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height },
    }
  }, [])

  // ── Versions figées : liste, viewer lecture seule, restauration, dupli ────
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [viewingVersion, setViewingVersion] = useState(null) // { row, state }
  const [, setSearchParams] = useSearchParams()

  async function openVersion(row) {
    try {
      const state = await getCanvasVersionState(row.id)
      if (!state) throw new Error('version vide')
      setVersionsOpen(false)
      setViewingVersion({ row, state })
    } catch (err) {
      notify.error('Ouverture impossible : ' + (err?.message || err))
    }
  }

  function restoreViewedVersion() {
    if (!viewingVersion || !editorRef.current) return
    restoreStateIntoEditor(editorRef.current, viewingVersion.state)
    notify.success(`Version ${viewingVersion.row.version} restaurée`)
    setViewingVersion(null)
  }

  async function duplicateViewedVersion() {
    if (!viewingVersion || !canvas) return
    try {
      const copy = await duplicateCanvas(canvas, {
        userId: user?.id,
        ydocState: viewingVersion.state,
        titre: `${canvas.titre} (depuis V${viewingVersion.row.version})`,
      })
      setViewingVersion(null)
      notify.success('Nouveau plan créé, ouverture…')
      // Bascule l'éditeur sur le nouveau plan (?canvas=).
      setSearchParams((prev) => {
        const p = new URLSearchParams(prev)
        p.set('canvas', copy.id)
        return p
      })
    } catch (err) {
      notify.error('Duplication impossible : ' + (err?.message || err))
    }
  }

  // ── Fermeture : miniature (dataURL jpeg) + flush save ─────────────────────
  async function handleClose() {
    const editor = editorRef.current
    if (!readOnly && editor) {
      try {
        const dataUrl = await makeThumbnail()
        if (dataUrl) await updateCanvas(canvasId, { snapshot_svg: dataUrl, updated_by: user?.id })
      } catch {
        // Miniature best-effort : ne bloque jamais la fermeture.
      }
    }
    onClose()
  }

  // Statut pilotable par l'équipe : valider / dévalider manuellement
  // (ex. le destinataire a validé oralement, ou le plan a changé après
  // validation et doit repasser en « Partagé »).
  async function saveStatut(statut) {
    setCanvas((p) => ({ ...p, statut }))
    try {
      await updateCanvas(canvasId, { statut, updated_by: user?.id })
    } catch (err) {
      notify.error('Changement de statut impossible : ' + (err?.message || err))
    }
  }

  // ── Renommage + catégorie (top bar) ────────────────────────────────────────
  async function saveTitle(next) {
    setEditingTitle(false)
    const titre = next.trim()
    if (!titre || titre === canvas?.titre) return
    setCanvas((p) => ({ ...p, titre }))
    try {
      await updateCanvas(canvasId, { titre, updated_by: user?.id })
    } catch (err) {
      notify.error('Renommage impossible : ' + (err?.message || err))
    }
  }

  async function saveCategory(categoryId) {
    setCanvas((p) => ({ ...p, category_id: categoryId || null }))
    try {
      await updateCanvas(canvasId, { category_id: categoryId || null, updated_by: user?.id })
    } catch (err) {
      notify.error('Changement de catégorie impossible : ' + (err?.message || err))
    }
  }

  const body = (
    <div className="fixed inset-0 z-[80] flex flex-col" style={{ background: 'var(--bg)' }}>
      {/* Top bar */}
      <div
        className="flex items-center gap-3 px-3 sm:px-4 h-12 shrink-0"
        style={{ borderBottom: '1px solid var(--brd)', background: 'var(--bg-elev)' }}
      >
        <button
          type="button"
          onClick={handleClose}
          className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-md transition-colors"
          style={{ color: 'var(--txt-2)' }}
          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hov)' }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
        >
          <ArrowLeft className="w-4 h-4" />
          Retour
        </button>
        <div className="flex-1 min-w-0 flex items-center gap-2">
          {editingTitle && !readOnly ? (
            <input
              type="text"
              defaultValue={canvas?.titre || ''}
              autoFocus
              onBlur={(e) => saveTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveTitle(e.currentTarget.value)
                if (e.key === 'Escape') setEditingTitle(false)
              }}
              className="text-sm font-bold px-2 py-1 rounded-md outline-none min-w-0"
              style={{ background: 'var(--bg)', border: '1px solid var(--brd)', color: 'var(--txt)' }}
            />
          ) : (
            <button
              type="button"
              onClick={() => !readOnly && setEditingTitle(true)}
              className="text-sm font-bold truncate text-left px-1 py-0.5 rounded-md"
              style={{ color: 'var(--txt)', cursor: readOnly ? 'default' : 'text' }}
              title={readOnly ? undefined : 'Renommer'}
            >
              {canvas?.titre || 'Plan'}
            </button>
          )}
          {canvas && (
            <span
              className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
              style={{ background: 'var(--bg)', color: 'var(--txt-3)', border: '1px solid var(--brd)' }}
              title="Version en cours, fige-la via le bouton Versions"
            >
              V{canvas.version_current || 1} · en cours
            </span>
          )}
          {canvas && STATUT_BADGE[canvas.statut] && (
            readOnly ? (
              <span
                className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
                style={{
                  background: `${STATUT_BADGE[canvas.statut].color}22`,
                  color: STATUT_BADGE[canvas.statut].color,
                  border: `1px solid ${STATUT_BADGE[canvas.statut].color}55`,
                }}
              >
                {STATUT_BADGE[canvas.statut].label}
              </span>
            ) : (
              <select
                value={canvas.statut}
                onChange={(e) => saveStatut(e.target.value)}
                className="text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0 outline-none cursor-pointer"
                style={{
                  background: `${STATUT_BADGE[canvas.statut].color}22`,
                  color: STATUT_BADGE[canvas.statut].color,
                  border: `1px solid ${STATUT_BADGE[canvas.statut].color}55`,
                }}
                title="Statut du plan : valider ou dévalider manuellement"
              >
                <option value="brouillon">Brouillon</option>
                <option value="partage_client">Partagé</option>
                <option value="valide">Validé</option>
              </select>
            )
          )}
          {!readOnly && canvas && (
            <select
              value={canvas.category_id || ''}
              onChange={(e) => saveCategory(e.target.value)}
              className="text-[11px] font-semibold px-1.5 py-1 rounded-md outline-none shrink-0"
              style={{ background: 'var(--bg)', border: '1px solid var(--brd)', color: 'var(--txt-2)' }}
              title="Catégorie du plan"
            >
              <option value="">Sans catégorie</option>
              {categories
                .filter((c) => !c.is_archived || c.id === canvas.category_id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
            </select>
          )}
        </div>

        {/* Partage + Fond + Export */}
        <div className="flex items-center gap-1.5">
          {!readOnly && canvas && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-md"
              style={{ background: 'var(--blue-solid)', color: '#fff' }}
              title="Partager le plan (lien lecture seule + commentaires)"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Partager</span>
            </button>
          )}
          {!readOnly && canvas && (
            <button
              type="button"
              onClick={() => setCalcOpen(true)}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-md"
              style={{ background: 'var(--bg)', border: '1px solid var(--brd)', color: 'var(--txt-2)' }}
              title="Calcul focale / distance / hauteur de sujet"
            >
              <Calculator className="w-3.5 h-3.5" />
            </button>
          )}
          {!readOnly && canvas && (
            <DropMenu
              label="Plan"
              icon={ImageIcon}
              items={[
                { label: 'Fond de plan…', icon: ImageIcon, onClick: () => setFondModalOpen(true) },
                {
                  label: canvas.echelle_ratio ? 'Ré-étalonner l’échelle…' : 'Définir l’échelle…',
                  icon: Ruler,
                  color: canvas.echelle_ratio ? 'var(--green, #00c875)' : undefined,
                  badge: canvas.echelle_ratio
                    ? `1 m ≈ ${Math.round(1 / Number(canvas.echelle_ratio))} px`
                    : undefined,
                  onClick: startCalibration,
                },
                { label: 'Versions…', icon: History, onClick: () => setVersionsOpen(true) },
              ]}
            />
          )}
          <DropMenu
            label="Exporter"
            icon={Download}
            items={[
              { label: 'Image PNG', icon: Download, onClick: () => handleExport('png') },
              {
                label: canvas?.cartouche ? 'PDF avec cartouche' : 'PDF avec légende',
                icon: Download,
                onClick: () => handleExport('pdf'),
              },
              !readOnly && {
                label: 'Mise en page du PDF…',
                icon: ImageIcon,
                badge: canvas?.cartouche ? `${canvas.cartouche.format?.toUpperCase() || 'A3'}` : undefined,
                onClick: () => setCartoucheOpen(true),
              },
              !readOnly && {
                label: 'Nomenclature…',
                icon: ClipboardList,
                onClick: () => setNomenclatureOpen(true),
              },
            ]}
          />
        </div>

        {/* Présence */}
        {peers.length > 0 && (
          <div
            className="flex items-center gap-1.5 text-xs px-2 py-1 rounded-md"
            style={{ background: 'var(--bg)', border: '1px solid var(--brd)', color: 'var(--txt-2)' }}
            title={peers.map((p) => p.name).join(', ')}
          >
            <Users className="w-3.5 h-3.5" />
            <div className="flex items-center -space-x-1.5">
              {peers.slice(0, 4).map((p) => (
                <span
                  key={p.clientId}
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white"
                  style={{ background: p.color, border: '2px solid var(--bg-elev)' }}
                >
                  {(p.name || '?').slice(0, 1).toUpperCase()}
                </span>
              ))}
            </div>
            {peers.length > 4 && <span>+{peers.length - 4}</span>}
          </div>
        )}

        {/* Statut connexion + sauvegarde */}
        <div
          className="flex items-center gap-2 text-[11px]"
          style={{ color: 'var(--txt-3)' }}
          title={status === 'connected' ? 'Collaboration temps réel active' : 'Collaboration hors ligne'}
        >
          {status === 'connected' ? (
            <Wifi className="w-3.5 h-3.5" style={{ color: 'var(--green)' }} />
          ) : (
            <WifiOff className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">
            {saveState === 'saving' ? 'Enregistrement…'
              : saveState === 'dirty' ? 'Modifications en attente'
              : saveState === 'saved' ? 'Enregistré'
              : ''}
          </span>
        </div>
      </div>

      {/* Corps : bibliothèque | canvas | layers-propriétés */}
      <div className="flex-1 flex min-h-0">
        {!readOnly && editorInstance && <LibraryPanel editor={editorInstance} />}

        <div
          className="flex-1 relative min-w-0"
          // Drag & drop depuis la bibliothèque : posé au point exact du drop.
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(LIB_DRAG_MIME)) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
            }
          }}
          onDrop={(e) => {
            const kind = e.dataTransfer.getData(LIB_DRAG_MIME)
            const editor = editorRef.current
            if (!kind || !editor) return
            e.preventDefault()
            e.stopPropagation()
            const point = editor.screenToPage({ x: e.clientX, y: e.clientY })
            placeCatalogItem(editor, kind, point)
          }}
        >
          {loadError ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="text-sm" style={{ color: 'var(--red)' }}>
                Impossible de charger le plan : {loadError}
              </div>
            </div>
          ) : !canvas ? (
            <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--txt-3)' }}>
              <Loader2 className="w-4 h-4 animate-spin" />
              Chargement du plan…
            </div>
          ) : (
            <Tldraw
              store={store}
              shapeUtils={CUSTOM_SHAPE_UTILS}
              bindingUtils={CUSTOM_BINDING_UTILS}
              tools={CUSTOM_TOOLS}
              getShapeVisibility={getShapeVisibility}
              components={TLDRAW_COMPONENTS}
              inferDarkMode
              onMount={handleMount}
            >
              <PlanCommentMarkers
                comments={comments}
                selectedId={selectedCommentId}
                onSelect={(id) => {
                  const c = comments.find((x) => x.id === id)
                  if (c) focusComment(c)
                }}
              />
              <CableToolHint />
              {!readOnly && <ShortcutsHelp />}
            </Tldraw>
          )}

          {/* Commentaire équipe : clic = pose du marqueur, puis bulle de saisie */}
          {placingComment && (
            <div
              className="absolute inset-0"
              style={{ zIndex: 500, cursor: commentDraft ? 'default' : 'crosshair' }}
              onClick={commentDraft ? undefined : handleCommentPlaceClick}
            >
              {!commentDraft && (
                <div
                  className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2 text-xs font-semibold px-3 py-2 rounded-lg"
                  style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd)', color: 'var(--txt)' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  Clique l’endroit du plan à commenter
                  <button type="button" onClick={cancelComment} style={{ color: 'var(--txt-3)' }} title="Annuler">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {commentDraft && (
                <>
                  <span
                    className="absolute rounded-full rounded-bl-none pointer-events-none"
                    style={{
                      left: commentDraft.screen.x,
                      top: commentDraft.screen.y,
                      width: 22,
                      height: 22,
                      transform: 'translate(-4px, -22px)',
                      background: commentInternal ? '#4d9fff' : '#facc15',
                      border: '2px solid #fff',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
                    }}
                  />
                  <form
                    onSubmit={submitComment}
                    className="absolute w-64 p-2.5 rounded-xl"
                    style={{
                      // Centré sous le marqueur, sans déborder du bord gauche.
                      left: Math.max(8, commentDraft.screen.x - 128),
                      top: commentDraft.screen.y + 8,
                      maxWidth: 'calc(100% - 16px)',
                      background: 'var(--bg-elev)',
                      border: '1px solid var(--brd)',
                      boxShadow: '0 8px 30px rgba(0,0,0,0.4)',
                      zIndex: 510,
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <textarea
                      name="body"
                      autoFocus
                      rows={3}
                      placeholder="Ton commentaire…"
                      className="w-full text-xs px-2 py-1.5 rounded-md outline-none resize-none"
                      style={{ background: 'var(--bg)', border: '1px solid var(--brd)', color: 'var(--txt)' }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') cancelComment()
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form.requestSubmit()
                      }}
                    />
                    <label className="flex items-center gap-1.5 mt-1.5 text-[11px] cursor-pointer" style={{ color: 'var(--txt-2)' }}>
                      <input
                        type="checkbox"
                        checked={commentInternal}
                        onChange={(e) => setCommentInternal(e.target.checked)}
                      />
                      Interne (invisible des liens de partage)
                    </label>
                    <div className="flex items-center justify-end gap-1.5 mt-2">
                      <button type="button" onClick={cancelComment} className="text-xs font-semibold px-2.5 py-1.5 rounded-md" style={{ color: 'var(--txt-3)' }}>
                        Annuler
                      </button>
                      <button
                        type="submit"
                        disabled={commentSending}
                        className="text-xs font-semibold px-3 py-1.5 rounded-md"
                        style={{ background: 'var(--blue-solid)', color: '#fff', opacity: commentSending ? 0.6 : 1 }}
                      >
                        {commentSending ? 'Envoi…' : 'Commenter'}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          )}

          {/* Mesure de distance (calcul focale) : 1 clic sur le sujet */}
          {measureReq && (
            <div
              className="absolute inset-0"
              style={{ zIndex: 500, cursor: 'crosshair' }}
              onClick={handleMeasureClick}
            >
              <div
                className="absolute top-3 left-1/2 -translate-x-1/2 text-xs font-semibold px-3 py-2 rounded-lg pointer-events-none"
                style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd)', color: 'var(--txt)' }}
              >
                Clique le sujet sur le plan, distance mesurée depuis la caméra
              </div>
            </div>
          )}

          {/* Étalonnage : capture des 2 clics + repères visuels */}
          {calibrating && (
            <div
              className="absolute inset-0"
              style={{ zIndex: 500, cursor: 'crosshair' }}
              onClick={handleCalibClick}
            >
              <div
                className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2 text-xs font-semibold px-3 py-2 rounded-lg"
                style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd)', color: 'var(--txt)' }}
                onClick={(e) => e.stopPropagation()}
              >
                {calibPoints.length === 0
                  ? 'Clique un premier point de distance connue (ex : un côté de la scène)'
                  : calibPoints.length === 1
                    ? 'Clique le second point'
                    : 'Indique la distance réelle'}
                <button type="button" onClick={cancelCalibration} style={{ color: 'var(--txt-3)' }} title="Annuler l'étalonnage">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <svg className="absolute inset-0 w-full h-full pointer-events-none">
                {calibPoints.length === 2 && (
                  <line
                    x1={calibPoints[0].screen.x}
                    y1={calibPoints[0].screen.y}
                    x2={calibPoints[1].screen.x}
                    y2={calibPoints[1].screen.y}
                    stroke="var(--blue)"
                    strokeWidth="2"
                    strokeDasharray="6 4"
                  />
                )}
                {calibPoints.map((p, i) => (
                  <circle key={i} cx={p.screen.x} cy={p.screen.y} r="5" fill="var(--blue)" stroke="#fff" strokeWidth="2" />
                ))}
              </svg>
            </div>
          )}

          {/* Distance réelle entre les 2 points */}
          {calibrating && calibPoints.length === 2 && (
            <form
              onSubmit={applyCalibration}
              className="absolute left-1/2 top-16 -translate-x-1/2 flex items-center gap-2 p-3 rounded-xl"
              style={{ zIndex: 600, background: 'var(--bg-elev)', border: '1px solid var(--brd)', boxShadow: '0 8px 30px rgba(0,0,0,0.4)' }}
            >
              <span className="text-xs font-semibold" style={{ color: 'var(--txt)' }}>
                Distance réelle :
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={calibMeters}
                onChange={(e) => setCalibMeters(e.target.value)}
                autoFocus
                placeholder="12,5"
                className="w-20 text-sm px-2 py-1.5 rounded-md outline-none"
                style={{ background: 'var(--bg)', border: '1px solid var(--brd)', color: 'var(--txt)' }}
              />
              <span className="text-xs font-semibold" style={{ color: 'var(--txt-2)' }}>
                m
              </span>
              <button
                type="submit"
                className="text-xs font-semibold px-3 py-1.5 rounded-md"
                style={{ background: 'var(--blue-solid)', color: '#fff' }}
              >
                Définir
              </button>
              <button type="button" onClick={cancelCalibration} className="p-1" style={{ color: 'var(--txt-3)' }}>
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          )}
        </div>

        {!readOnly && editorInstance && (
          <PlanSidePanel
            editor={editorInstance}
            canvasId={canvasId}
            comments={comments}
            selectedCommentId={selectedCommentId}
            onFocusComment={focusComment}
            onStartComment={() => {
              setCommentDraft(null)
              setPlacingComment(true)
            }}
          />
        )}
      </div>

      {shareOpen && canvas && (
        <PlanShareModal
          canvas={canvas}
          onClose={() => setShareOpen(false)}
          onStatutChange={(statut) => setCanvas((p) => ({ ...p, statut }))}
        />
      )}

      {versionsOpen && canvas && editorInstance && (
        <PlanVersionsModal
          canvas={canvas}
          editor={editorInstance}
          getYdocState={() => (docRef.current ? encodeDocState(docRef.current) : null)}
          makeSnapshot={makeThumbnail}
          onOpenVersion={openVersion}
          onClose={() => setVersionsOpen(false)}
          onVersionCreated={(row) =>
            setCanvas((p) => ({ ...p, version_current: row.version + 1 }))
          }
        />
      )}

      {viewingVersion && canvas && (
        <PlanVersionViewer
          canvas={canvas}
          version={viewingVersion.row}
          ydocState={viewingVersion.state}
          makeCompareImage={makeCompareImage}
          onClose={() => setViewingVersion(null)}
          onRestore={async () => {
            const ok = await confirm({
              title: `Restaurer la version ${viewingVersion.row.version}`,
              message:
                'Le contenu actuel du plan sera remplacé pour tout le monde. Fige d’abord une version si tu veux pouvoir revenir à l’état actuel.',
              confirmLabel: 'Restaurer',
              danger: true,
            })
            if (ok) restoreViewedVersion()
          }}
          onDuplicate={duplicateViewedVersion}
        />
      )}

      {calcOpen && <FocaleCalcModal onClose={() => setCalcOpen(false)} />}

      {/* Prévisualisation d'export (wrapper z-900 : au-dessus de l'UI tldraw,
          la modale elle-même est en fixed z-40/50 dans ce stacking context) */}
      {exportPreview && (
        <div style={{ position: 'relative', zIndex: 900 }}>
          <PdfPreviewModal
            open
            title={exportPreview.title}
            url={exportPreview.handle?.url || null}
            filename={exportPreview.handle?.filename || 'Génération…'}
            isImage={exportPreview.isImage}
            onDownload={() => exportPreview.handle?.download()}
            onClose={closeExportPreview}
          />
        </div>
      )}

      {cartoucheOpen && canvas && (
        <PlanCartoucheModal
          canvas={canvas}
          org={org}
          onClose={() => setCartoucheOpen(false)}
          onSaved={(cartouche) => setCanvas((p) => ({ ...p, cartouche }))}
        />
      )}

      {nomenclatureOpen && canvas && editorInstance && (
        <NomenclatureModal
          editor={editorInstance}
          canvas={canvas}
          onClose={() => setNomenclatureOpen(false)}
        />
      )}

      {fondModalOpen && canvas && (
        <FondPickerModal
          projectId={canvas.project_id}
          currentFondId={canvas.fond_id}
          onClose={() => setFondModalOpen(false)}
          onPick={replaceFond}
        />
      )}
    </div>
  )

  return createPortal(body, document.body)
}

/* ─── Helpers export ─────────────────────────────────────────────────────── */

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}
