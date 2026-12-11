// ════════════════════════════════════════════════════════════════════════════
// DerouleTimelineView — Vue principale desktop (timeline verticale + lanes)
// ════════════════════════════════════════════════════════════════════════════
//
// Axe Y = heures (graduées par display_step_min, default 15min)
// Axe X = lanes (Global + 1..4 équipes parallèles)
//
// Les blocs sont positionnés en absolute selon leur heure_debut/heure_fin.
// Les blocs multi_lane sont rendus PAR-DESSUS toutes les lanes, sur toute
// la largeur de la zone créneaux (mais respectent l'espace réservé à
// l'axe heures à gauche).
//
// Now line : trait rouge horizontal qui marque l'heure courante, visible
// uniquement si la conduite affichée correspond à aujourd'hui.
//
// V1 : pas de drag/resize ici (Phase C). Click sur un bloc → onSelectCreneau.
// Click sur zone vide d'une lane → onCreateCreneauAt(lane, heure).
// ════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus,
  AlertTriangle,
  Clock,
  Info as InfoIcon,
  MapPin,
  Camera,
  Users,
  Clipboard,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Link as LinkIcon,
  Check,
} from 'lucide-react'
import {
  formatMinHHMM,
  effectiveCouleurCreneau,
  defaultLaneLibelle,
  snapToStep,
  MAX_LANES_LIVE,
  MAX_MIN,
  effectiveLaneColor,
  isCreneauUnavailable,
  hasAlerte,
  ALERTE_COLORS,
} from '../../lib/deroule'
import {
  getSourceTimingIssue,
  SOURCE_TIMING_ISSUE_LABELS,
  sourceTimingIssueSeverity,
} from '../../lib/derouleSoftLinks'
import { notify } from '../../lib/notify'
import { getProjectCreneauTypes } from '../../lib/creneauTypes'
import { buildUncoveredArtisteSet } from './artisteCoverage'
import { colorFromUserId } from '../../hooks/useProjectPresence'
import QuickCreateMenu from './QuickCreateMenu'
import AssignCadreurMenu from './AssignCadreurMenu'
import GoldenHourOverlay from './GoldenHourOverlay'
import {
  useLaneWidths,
  LANE_WIDTH_MIN,
  LANE_WIDTH_MAX,
} from '../../hooks/useLaneWidths'

const PX_PER_HOUR = 60 // 60px = 1h, donc 15px = 15min, 1px ≈ 1min
const LANE_HEADER_H = 36
const TIME_COL_W = 56

/**
 * @param {Object}  deroule
 * @param {Array}   lanes
 * @param {Map}     creneauxByLane
 * @param {Array}   creneauxMultiLane
 * @param {Array}   membres                   techlist du projet
 * @param {Map}     conflictsByCreneau        creneauId → [{creneau, membre}, ...]
 *                                             Phase D — overlap warnings
 * @param {boolean} canEdit
 * @param {Function} onSelectCreneau          (creneau) => void — ouvre l'inspecteur
 * @param {Function} onCreateCreneauAt        ({ lane_id, multi_lane, heure_debut, heure_fin }) => void
 * @param {Function} onAddLane                (libelle?) => void
 * @param {Function} onUpdateLane             (laneId, fields) => void
 * @param {Function} onDeleteLane             (laneId) => void
 * @param {Function} onMoveCreneau            (creneauId, fields) => Promise — Phase C
 */
export default function DerouleTimelineView({
  // Types V2 : projet complet (avec creneau_types JSONB) pour résoudre
  // les couleurs des types personnalisés.
  project = null,
  projectId = null,
  deroule,
  lanes,
  creneauxByLane,
  creneauxMultiLane,
  // Multi-colonnes : créneaux assignés à 2+ lanes précises (lane_ids) —
  // rendus en bloc fusionné si contiguës, copies liées sinon.
  creneauxMultiCols = [],
  membres,
  conflictsByCreneau,
  canEdit,
  hasOpenInspector = false,
  creatingDraft = null,
  onSelectCreneau,
  onCreateCreneauAt,
  onAddLane,
  onUpdateLane,
  onDeleteLane,
  onReorderLane, // (laneId, neighborLaneId) → swap sort_order
  onMoveCreneau,
  // FEST-5.1d : overlay golden hour optionnel
  sunTimes = null,
  showGoldenHour = false,
}) {
  const containerRef = useRef(null)
  const bodyRef = useRef(null) // pour calcul lane sous mouseX en drag horizontal

  // Types V2 : merge core + custom (depuis project.creneau_types) — sert
  // à résoudre les couleurs des types personnalisés dans CreneauBlock et
  // dans la légende. useMemo pour éviter de recalculer à chaque render.
  const projectTypes = useMemo(
    () => getProjectCreneauTypes(project),
    [project],
  )

  // FEST-5.5.4 : largeur des lanes par type, persistée localStorage
  const {
    getWidth: getLaneWidth,
    setWidth: setLaneWidth,
    resetWidth: resetLaneWidth,
  } = useLaneWidths(projectId)
  // État local du resize : { type, currentWidth } pendant le drag actif
  const [resizing, setResizing] = useState(null)

  // FEST-5.5.4 : démarre un resize global pour toutes les lanes du type
  // donné. Pendant le drag on update juste le state local (preview live
  // synchronisé sur header + body). Au mouseup on commit dans localStorage.
  function startLaneResize(type, initialWidth, startX) {
    let lastWidth = initialWidth
    function onMove(e) {
      const delta = e.clientX - startX
      const newWidth = Math.max(
        LANE_WIDTH_MIN,
        Math.min(LANE_WIDTH_MAX, initialWidth + delta),
      )
      lastWidth = newWidth
      setResizing({ type, currentWidth: newWidth })
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      setLaneWidth(type, lastWidth)
      setResizing(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    setResizing({ type, currentWidth: initialWidth })
  }

  // Mapping membre_id → initiales pour les avatars
  const membreInitiales = useMemo(() => {
    const map = new Map()
    for (const m of membres || []) {
      // Priorité contact lié (live) sur surcharge membre. Cf. crew.js#fullNameFromPersona.
      const prenom = m.contact?.prenom || m.prenom || ''
      const nom = m.contact?.nom || m.nom || ''
      const ini = `${prenom[0] || ''}${nom[0] || ''}`.toUpperCase() || '?'
      map.set(m.id, { initiales: ini, fullName: `${prenom} ${nom}`.trim() || '—' })
    }
    return map
  }, [membres])

  // Bornes timeline (V0.5 : déjà en minutes INTEGER côté DB)
  // FIX : étendre dynamiquement heureFinMin au max entre la borne configurée
  // du déroulé ET le créneau le plus tardif. Sinon un créneau qui déborde
  // sur le lendemain (ex: live 23:00 → 02:30 +1j) est tracé hors viewport.
  const heureDebutMin = deroule?.heure_debut_min ?? 0
  const heureFinMinConfig = deroule?.heure_fin_min ?? 1439
  // Récupère le max heure_fin_min de tous les créneaux (multi_lane + lanes)
  const allCreneaux = useMemo(() => {
    const arr = []
    for (const lane of lanes || []) {
      const cs = creneauxByLane.get(lane.id) || []
      for (const c of cs) arr.push(c)
    }
    for (const c of creneauxMultiLane || []) arr.push(c)
    for (const c of creneauxMultiCols || []) arr.push(c)
    return arr
  }, [lanes, creneauxByLane, creneauxMultiLane, creneauxMultiCols])
  // Index par id pour la lookup du créneau source (incohérence temporelle).
  const allCreneauxById = useMemo(() => {
    const m = new Map()
    for (const c of allCreneaux) m.set(c.id, c)
    return m
  }, [allCreneaux])

  // Artistes que personne ne filme : repère de lecture pour préparer la
  // journée. Volontairement discret — beaucoup d'artistes n'ont pas de
  // cadreur et c'est très bien ainsi (cf. artisteCoverage.js).
  const uncoveredArtistes = useMemo(
    () => buildUncoveredArtisteSet({ lanes, creneaux: allCreneaux }),
    [lanes, allCreneaux],
  )

  // FEST-5.2 : détecte si un nouveau créneau (ou un déplacement) chevauche
  // une plage d'indisponibilité (type='indispo') dans la lane cible. Si oui,
  // on refuse le drop pour ne pas affecter un cadreur pendant son sommeil/off.
  // - excludeId : id à exclure de la vérification (pour le move d'un bloc lui-même)
  function findIndispoOverlap(laneId, debutMin, finMin, excludeId = null) {
    if (!laneId) return null
    const candidates = creneauxByLane.get(laneId) || []
    for (const c of candidates) {
      if (!isCreneauUnavailable(c)) continue
      if (c.id === excludeId) continue
      if (c.heure_debut_min < finMin && c.heure_fin_min > debutMin) {
        return c
      }
    }
    return null
  }
  const maxCreneauFin = useMemo(() => {
    let max = heureFinMinConfig
    for (const c of allCreneaux) {
      if (typeof c.heure_fin_min === 'number' && c.heure_fin_min > max) {
        max = c.heure_fin_min
      }
    }
    return max
  }, [allCreneaux, heureFinMinConfig])
  const heureFinMin = maxCreneauFin
  const totalMin = Math.max(60, heureFinMin - heureDebutMin)
  const totalHeight = (totalMin / 60) * PX_PER_HOUR
  const stepMin = deroule?.display_step_min || 15

  // Hugo : auto-scroll au mount vers 1h avant le premier événement de la
  // journée, pour éviter d'arriver à 00:00 et de devoir descendre à la main.
  // Ne se déclenche qu'au premier render avec des créneaux (puis on mémorise
  // l'ID du deroule pour reset si l'utilisateur change de jour).
  const firstEventMin = useMemo(() => {
    let min = Infinity
    for (const c of allCreneaux) {
      if (typeof c.heure_debut_min === 'number' && c.heure_debut_min < min) {
        min = c.heure_debut_min
      }
    }
    return Number.isFinite(min) ? min : null
  }, [allCreneaux])
  const lastAutoScrolledRef = useRef(null)
  useEffect(() => {
    if (!containerRef.current) return
    if (firstEventMin === null) return
    // Re-scroll seulement si on a changé de déroulé (autre jour)
    if (lastAutoScrolledRef.current === deroule?.id) return
    lastAutoScrolledRef.current = deroule?.id
    const target = Math.max(0, ((firstEventMin - 60 - heureDebutMin) / 60) * PX_PER_HOUR)
    // Pas de behavior smooth : instantané pour ne pas voir l'effet de "swoop"
    containerRef.current.scrollTo({ top: target, left: 0, behavior: 'auto' })
  }, [deroule?.id, firstEventMin, heureDebutMin])

  // Génère les graduations heures (chaque heure pleine est labelée).
  // V0.5 : formatMinHHMM gère le suffixe "+1j" pour les heures > 24h.
  const graduations = useMemo(() => {
    const out = []
    for (let m = heureDebutMin; m <= heureFinMin; m += stepMin) {
      out.push({
        minutes: m,
        label: m % 60 === 0 ? formatMinHHMM(m) : null,
        isHourMark: m % 60 === 0,
      })
    }
    return out
  }, [heureDebutMin, heureFinMin, stepMin])

  // Now line — visible uniquement si déroulé = aujourd'hui
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000) // refresh chaque minute
    return () => clearInterval(timer)
  }, [])

  const isToday = useMemo(() => {
    if (!deroule?.date_jour) return false
    // FIX V0 : comparer en local time (cohérent avec selectedDate côté
    // DerouleTab qui utilise isoDate(new Date()) local). Avant : toISOString()
    // était UTC → décalage potentiel en soirée tardive ou tôt le matin.
    const yyyy = now.getFullYear()
    const mm = String(now.getMonth() + 1).padStart(2, '0')
    const dd = String(now.getDate()).padStart(2, '0')
    return `${yyyy}-${mm}-${dd}` === deroule.date_jour
  }, [deroule?.date_jour, now])

  const nowMin = isToday ? now.getHours() * 60 + now.getMinutes() : null
  const nowVisible = nowMin !== null && nowMin >= heureDebutMin && nowMin <= heureFinMin

  // Calcul position en px d'un instant
  function minToTop(min) {
    return ((min - heureDebutMin) / 60) * PX_PER_HOUR
  }

  function durationToHeight(durMin) {
    return (durMin / 60) * PX_PER_HOUR
  }

  // ─── Phase C — Drag & drop + resize ────────────────────────────────────
  // dragState capture le créneau en cours de manipulation et les deltas
  // souris depuis le début du drag. Pendant le drag, le bloc concerné
  // est rendu avec une position dérivée + visuel "ghost" (opacity, outline).
  // Au mouseup, on commit via onMoveCreneau(creneauId, fields).
  //
  // mode :
  //   - 'move'         : déplace le bloc (heure_debut + heure_fin shift de
  //                       deltaMin, durée préservée). Drag horizontal aussi
  //                       pour changer de lane.
  //   - 'resize-top'   : ajuste heure_debut_min sans toucher heure_fin_min.
  //   - 'resize-bottom': ajuste heure_fin_min sans toucher heure_debut_min.
  //
  // Snap : 5 min par défaut, 1 min si Alt enfoncé (ultra-précis).
  const [dragState, setDragState] = useState(null)
  // FEST-3.2 : menu de création rapide au clic simple (sans drag).
  // shape : { anchorRect, lane, heureCible, heureFin, overlappingCreneaux }
  const [quickMenu, setQuickMenu] = useState(null)
  // FEST-3.3 : menu d'attribution au right-click sur un bloc show.
  // shape : { sourceCreneau (avec _mouseX/_mouseY), cadreurs }
  const [assignMenu, setAssignMenu] = useState(null)
  const dragStateRef = useRef(null)
  dragStateRef.current = dragState

  // FIX V0 : flag qui empêche le `click` natif post-drag de fire l'onClick
  // du bloc (qui ouvrirait l'inspector). Set à true au mouseup APRÈS commit
  // d'un drag réel, reset au prochain tick (suffisant car le `click` event
  // est dispatché juste après `mouseup` dans la même tâche).
  const justDraggedRef = useRef(false)

  // FEST-3.3 : right-click sur un bloc d'une lane type 'lieu' → ouvre le
  // menu d'attribution avec les cadreurs filtrés par dispo.
  function handleBlockContextMenu(e, creneau) {
    if (!canEdit) return
    const lane = lanes.find((l) => l.id === creneau.lane_id)
    // On n'active le right-click que sur les blocs de lanes 'lieu' (shows).
    // Pour les autres types (global, equipe, personne), on laisse le menu
    // contextuel browser natif.
    if (lane?.type !== 'lieu') return
    e.preventDefault()
    e.stopPropagation()
    // Compose la liste des cadreurs avec leur état :
    //   - lane (la lane du cadreur)
    //   - busyCreneau (s'il a un créneau qui chevauche)
    //   - alreadyAssigned (s'il est déjà attribué à ce show via un enfant
    //     existant dans sa lane lié à source_creneau_id=creneau.id)
    const cadreurLanes = lanes.filter((l) => l.type === 'personne')
    const cadreurs = cadreurLanes.map((lane) => {
      const creneauxLane = creneauxByLane.get(lane.id) || []
      // Déjà attribué : un créneau de cette lane a source_creneau_id pointant
      // sur le show source.
      const existing = creneauxLane.find(
        (c) => c.source_creneau_id === creneau.id,
      )
      // Occupé : a un créneau qui chevauche les horaires du show (autre que
      // celui déjà lié au show)
      const busy = creneauxLane.find((c) => {
        if (existing && c.id === existing.id) return false
        return (
          c.heure_debut_min < creneau.heure_fin_min &&
          c.heure_fin_min > creneau.heure_debut_min
        )
      })
      return {
        lane,
        busyCreneau: busy || null,
        alreadyAssigned: Boolean(existing),
      }
    })
    setAssignMenu({
      sourceCreneau: {
        ...creneau,
        _mouseX: e.clientX,
        _mouseY: e.clientY,
      },
      cadreurs,
    })
  }

  function handleBlockClick(creneau, eventOrRect) {
    // FIX V0 : si on vient juste de finir un drag commité, on ignore le
    // click natif (sinon l'inspector s'ouvre tout seul après chaque drag).
    if (justDraggedRef.current) return
    // POP-1 : propagation du rect/event au handler parent pour ancrer
    // le popover sur le bloc cliqué.
    onSelectCreneau?.(creneau, eventOrRect)
  }

  function handleBlockMouseDown(e, creneau, mode) {
    if (!canEdit) return
    if (e.button !== 0) return // left click only
    e.stopPropagation()
    e.preventDefault()
    setDragState({
      creneauId: creneau.id,
      mode,
      initialMouseY: e.clientY,
      initialMouseX: e.clientX,
      initialDebutMin: creneau.heure_debut_min,
      initialFinMin: creneau.heure_fin_min,
      initialLaneId: creneau.lane_id,
      // Les blocs multi-colonnes (lane_ids) se comportent comme les
      // multi-lane pour le drag : heures seulement, pas de changement de
      // colonne (les colonnes se gèrent dans le panneau).
      multiLane: creneau.multi_lane || (Array.isArray(creneau.lane_ids) && creneau.lane_ids.length >= 2),
      // valeurs courantes pendant le drag (override visuel + commit final)
      currentDebutMin: creneau.heure_debut_min,
      currentFinMin: creneau.heure_fin_min,
      currentLaneId: creneau.lane_id,
      hasMoved: false,
      altKey: e.altKey,
    })
  }

  // ─── Click-and-drag pour création (façon Google Calendar vue jour) ─────
  // mouseDown sur zone vide d'une lane → on enregistre le point de départ.
  // mouseMove → on étend la "preview" entre [debutMin, mouseMin].
  // mouseUp → si on a draggé (delta > 5 min), on ouvre l'inspector en mode
  // création avec les heures choisies. Sinon (clic simple), comportement
  // par défaut : créneau de 30 min à l'heure cliquée.
  function handleLaneMouseDown(e, laneId, isMultiLaneZone = false) {
    if (!canEdit) return
    if (e.button !== 0) return
    if (e.target !== e.currentTarget) return // ne pas déclencher si on clique sur un bloc enfant
    // Hugo : si une modale est ouverte, click sur zone vide = juste fermer
    // la modale (Google Calendar style). Le click-outside du popover s'en
    // occupera ; ici on bloque juste la création parasite.
    if (hasOpenInspector) return
    const rect = e.currentTarget.getBoundingClientRect()
    const y = e.clientY - rect.top
    const minutesFromTop = (y / PX_PER_HOUR) * 60
    const startMin = Math.round((heureDebutMin + minutesFromTop) / 15) * 15
    const clamped = Math.max(heureDebutMin, Math.min(heureFinMin - 5, startMin))
    setDragState({
      creneauId: null,
      mode: 'create',
      multiLane: isMultiLaneZone,
      initialMouseY: e.clientY,
      initialMouseX: e.clientX,
      initialDebutMin: clamped,
      initialFinMin: clamped + 30,
      initialLaneId: isMultiLaneZone ? null : laneId,
      currentDebutMin: clamped,
      currentFinMin: clamped + 30,
      currentLaneId: isMultiLaneZone ? null : laneId,
      hasMoved: false,
      altKey: e.altKey,
      // Hugo : rect de la lane cliquée → utilisé au mouseup pour calculer
      // le rect du futur bloc et l'ancrer correctement au popover.
      laneRect: rect,
    })
  }

  // Listener global mouseMove + mouseUp pendant un drag actif
  useEffect(() => {
    if (!dragState) return undefined

    function pixelsToMin(deltaPx) {
      return (deltaPx / PX_PER_HOUR) * 60
    }

    function findLaneIdAtX(clientX) {
      // Trouve la lane sous mouseX en parcourant les rect des colonnes lane
      // (les divs lane ont un attribut data-lane-id pour les retrouver).
      if (!bodyRef.current) return null
      const laneEls = bodyRef.current.querySelectorAll('[data-lane-id]')
      for (const el of laneEls) {
        const r = el.getBoundingClientRect()
        if (clientX >= r.left && clientX <= r.right) {
          return el.getAttribute('data-lane-id')
        }
      }
      return null
    }

    function onMove(e) {
      const s = dragStateRef.current
      if (!s) return
      // Snap par défaut 5 min (cohérent avec la précision attendue côté
      // festival). Alt → snap ultra-précis 1 min pour les ajustements fins.
      const step = e.altKey ? 1 : 5
      const deltaY = e.clientY - s.initialMouseY
      const deltaMin = pixelsToMin(deltaY)
      let nextDebut = s.initialDebutMin
      let nextFin = s.initialFinMin
      let nextLaneId = s.initialLaneId

      if (s.mode === 'move') {
        const snapped = snapToStep(deltaMin, step)
        nextDebut = s.initialDebutMin + snapped
        nextFin = s.initialFinMin + snapped
        // Clamp dans les bornes
        if (nextDebut < heureDebutMin) {
          const correction = heureDebutMin - nextDebut
          nextDebut += correction
          nextFin += correction
        }
        if (nextFin > MAX_MIN) {
          const correction = nextFin - MAX_MIN
          nextDebut -= correction
          nextFin -= correction
        }
        // Drag horizontal entre lanes (uniquement pour les blocs non multi-lane)
        if (!s.multiLane) {
          const laneId = findLaneIdAtX(e.clientX)
          if (laneId) nextLaneId = laneId
        }
      } else if (s.mode === 'resize-top') {
        const snapped = snapToStep(deltaMin, step)
        nextDebut = s.initialDebutMin + snapped
        // Pas plus haut que heureDebutMin, pas plus bas que finMin - 5
        nextDebut = Math.max(heureDebutMin, Math.min(s.initialFinMin - 5, nextDebut))
      } else if (s.mode === 'resize-bottom') {
        const snapped = snapToStep(deltaMin, step)
        nextFin = s.initialFinMin + snapped
        nextFin = Math.min(MAX_MIN, Math.max(s.initialDebutMin + 5, nextFin))
      } else if (s.mode === 'create') {
        // Click-and-drag depuis zone vide : on étend la "preview" entre
        // initialDebutMin et la position courante du curseur.
        // Si l'utilisateur drag vers le BAS, fin = initialDebut + delta.
        // Si vers le HAUT, on swap (debut = position curseur, fin = initial).
        const snapped = snapToStep(deltaMin, step)
        if (snapped >= 0) {
          nextDebut = s.initialDebutMin
          nextFin = Math.min(MAX_MIN, s.initialDebutMin + Math.max(5, snapped + 30))
        } else {
          nextFin = s.initialDebutMin + 30
          nextDebut = Math.max(heureDebutMin, s.initialDebutMin + snapped)
        }
        // Drag horizontal pendant la création : étendre le futur créneau
        // sur les colonnes traversées (multi-colonnes en un geste).
        if (!s.multiLane) {
          const laneId = findLaneIdAtX(e.clientX)
          if (laneId) nextLaneId = laneId
        }
      }

      const hasChanged =
        nextDebut !== s.initialDebutMin ||
        nextFin !== s.initialFinMin ||
        nextLaneId !== s.initialLaneId
      const hasMoved = s.hasMoved || Math.abs(deltaY) > 3 || Math.abs(e.clientX - s.initialMouseX) > 3

      setDragState({
        ...s,
        currentDebutMin: nextDebut,
        currentFinMin: nextFin,
        currentLaneId: nextLaneId,
        altKey: e.altKey,
        hasMoved: hasMoved && hasChanged,
      })
    }

    async function onUp() {
      const s = dragStateRef.current
      setDragState(null)
      if (!s) return

      // Mode 'create' (click-and-drag depuis zone vide).
      // FEST-3.2 : si DRAG (hasMoved) → création direct comme avant.
      // Si CLICK simple → ouvre le menu rapide QuickCreateMenu pour proposer
      // des actions pré-remplies + créneaux à lier.
      if (s.mode === 'create') {
        // Marque pour éviter qu'un click handler parasite ne tire derrière
        justDraggedRef.current = true
        setTimeout(() => {
          justDraggedRef.current = false
        }, 0)
        const debut = s.hasMoved ? s.currentDebutMin : s.initialDebutMin
        const fin = Math.min(MAX_MIN, s.hasMoved ? s.currentFinMin : s.initialDebutMin + 30)
        // Calcule le rect du futur bloc dans le viewport pour ancrer le
        // popover correctement (cf. fix Hugo : sinon le popover s'ancrait
        // au point cliqué et se décalait au recalcul usePopoverPosition).
        let anchorRect = null
        if (s.laneRect) {
          const laneRect = s.laneRect
          const offsetTopMin = debut - heureDebutMin
          const durMin = fin - debut
          const blockTop = laneRect.top + (offsetTopMin / 60) * PX_PER_HOUR
          const blockHeight = (durMin / 60) * PX_PER_HOUR
          anchorRect = {
            top: blockTop,
            left: laneRect.left + 4,
            right: laneRect.right - 4,
            bottom: blockTop + blockHeight,
            width: laneRect.width - 8,
            height: blockHeight,
          }
        }

        if (s.hasMoved) {
          // Drag horizontal pendant la création → créneau multi-colonnes
          // sur la plage de lanes traversée (contiguë par construction).
          const span = getCreateSpanRange(s)
          const spanLaneIds = span && span.laneIds.length >= 2 ? span.laneIds : null
          // FEST-5.2 : refuse la création si la zone chevauche une indispo
          // (sauf si on crée multi-lane, par design transversal). Vérifie
          // chaque colonne couverte.
          if (!s.multiLane) {
            for (const lid of spanLaneIds || [s.initialLaneId]) {
              const indispo = findIndispoOverlap(lid, debut, fin)
              if (indispo) {
                notify.error(
                  `Plage d'indispo (${formatMinHHMM(indispo.heure_debut_min)}–${formatMinHHMM(indispo.heure_fin_min)}), création refusée`,
                )
                return
              }
            }
          }
          // Drag → création directe avec horaires choisis (créneau libre)
          onCreateCreneauAt?.(
            {
              lane_id: s.multiLane ? null : spanLaneIds ? spanLaneIds[0] : s.initialLaneId,
              multi_lane: s.multiLane,
              ...(spanLaneIds ? { lane_ids: spanLaneIds } : {}),
              heure_debut_min: debut,
              heure_fin_min: fin,
            },
            anchorRect,
          )
        } else {
          // Click simple → ouvre QuickCreateMenu. Compose la liste des
          // créneaux qui chevauchent l'heure cliquée dans les AUTRES lanes
          // (proposés en "Lié à ce moment").
          const overlapping = allCreneaux
            .filter((c) => {
              if (c.lane_id === s.initialLaneId) return false
              if (c.multi_lane) return false
              const overlap = c.heure_debut_min < fin && c.heure_fin_min > debut
              return overlap
            })
            // FEST-3.2 raffinement Hugo : enrichir avec un lieu inféré
            // depuis la lane source (si la lane est de type 'lieu', son
            // libelle EST le lieu — ex: "Scène Médiator").
            .map((c) => {
              const sourceLane = lanes.find((l) => l.id === c.lane_id)
              const lieuInferred =
                sourceLane?.type === 'lieu'
                  ? sourceLane.libelle
                  : c.lieu_text || ''
              return { ...c, _lieuInferred: lieuInferred }
            })
          // Tri par heure de début pour scan visuel
          overlapping.sort((a, b) => a.heure_debut_min - b.heure_debut_min)
          // FEST-5.2 : récupère le type de la lane cliquée pour permettre
          // au QuickCreateMenu d'afficher "Indispo / Sommeil" si cadreur.
          const clickedLane = lanes.find((l) => l.id === s.initialLaneId)
          setQuickMenu({
            anchorRect,
            laneId: s.initialLaneId,
            laneType: clickedLane?.type || null,
            multiLane: s.multiLane,
            heureCible: debut,
            heureFin: fin,
            overlappingCreneaux: overlapping,
          })
        }
        return
      }

      // Si le drag n'a pas vraiment bougé → c'est un click, on laisse passer
      // (le onClick du bloc s'appliquera via l'événement parallèle).
      if (!s.hasMoved) return
      // Marque que le click natif qui suit le mouseup ne doit PAS ouvrir
      // l'inspector (sinon ouverture parasite après chaque drag réussi).
      justDraggedRef.current = true
      setTimeout(() => {
        justDraggedRef.current = false
      }, 0)

      // FEST-3.1 : drag d'un bloc d'une lane LIEU vers une lane PERSONNE
      // → on CRÉE un tournage lié au lieu de DÉPLACER le show.
      if (
        s.mode === 'move' &&
        !s.multiLane &&
        s.currentLaneId !== s.initialLaneId
      ) {
        const movedCreneau = allCreneaux.find((c) => c.id === s.creneauId)
        const sourceLane = lanes.find((l) => l.id === s.initialLaneId)
        const destLane = lanes.find((l) => l.id === s.currentLaneId)
        if (
          sourceLane?.type === 'lieu' &&
          destLane?.type === 'personne' &&
          movedCreneau
        ) {
          // FEST-5.2 : refuse le cross-lane-assign si la lane cadreur a une
          // indispo sur la plage demandée (cadreur en sommeil/off).
          const indispo = findIndispoOverlap(
            destLane.id,
            s.currentDebutMin,
            s.currentFinMin,
          )
          if (indispo) {
            notify.error(
              `${destLane.libelle || 'Cadreur'} indispo ${formatMinHHMM(indispo.heure_debut_min)}–${formatMinHHMM(indispo.heure_fin_min)}, attribution refusée`,
            )
            return
          }
          // Cross-lane-assign : créer un tournage lié dans la lane cadreur,
          // sans bouger le show source. Mêmes horaires que le drop (peut
          // être décalé si l'utilisateur a déplacé le bloc dans le temps
          // pendant le drag).
          const lieuInferred = sourceLane.libelle || movedCreneau.lieu_text || null
          onCreateCreneauAt?.(
            {
              lane_id: destLane.id,
              multi_lane: false,
              heure_debut_min: s.currentDebutMin,
              heure_fin_min: s.currentFinMin,
              // Types V2 : le cadreur filme = type 'tournage' (terme
              // universel). La source (artiste sur scène) reste 'show'.
              type: 'tournage',
              titre: movedCreneau.titre || '',
              lieu_text: lieuInferred,
              notes: movedCreneau.notes || null,
              source_creneau_id: movedCreneau.id,
              source_anchor: {
                fields: ['titre', 'lieu_text', 'heure_debut_min', 'notes'],
              },
              member_ids: destLane.membre_id ? [destLane.membre_id] : [],
              _skipInspector: true,
            },
            null,
          )
          return
        }
      }

      const fields = {
        heure_debut_min: s.currentDebutMin,
        heure_fin_min: s.currentFinMin,
      }
      if (s.mode === 'move' && !s.multiLane && s.currentLaneId !== s.initialLaneId) {
        fields.lane_id = s.currentLaneId
      }
      // Skip le call si rien n'a changé
      const noChange =
        fields.heure_debut_min === s.initialDebutMin &&
        fields.heure_fin_min === s.initialFinMin &&
        !('lane_id' in fields)
      if (noChange) return
      // FEST-5.2 : refuse le déplacement s'il chevauche une indispo dans la
      // lane cible (sauf pour le créneau lui-même s'il EST une indispo).
      // - On exclut le créneau déplacé de la vérif (excludeId) car bien sûr
      //   il "se chevauche lui-même".
      const movedC = allCreneaux.find((c) => c.id === s.creneauId)
      const targetLaneId = fields.lane_id || s.initialLaneId
      if (!s.multiLane && !isCreneauUnavailable(movedC)) {
        const indispo = findIndispoOverlap(
          targetLaneId,
          fields.heure_debut_min,
          fields.heure_fin_min,
          s.creneauId,
        )
        if (indispo) {
          const targetLane = lanes.find((l) => l.id === targetLaneId)
          notify.error(
            `${targetLane?.libelle || 'Lane'} indispo ${formatMinHHMM(indispo.heure_debut_min)}–${formatMinHHMM(indispo.heure_fin_min)}, déplacement refusé`,
          )
          return
        }
      }
      try {
        await onMoveCreneau?.(s.creneauId, fields)
      } catch (err) {
        console.error('[DerouleTimelineView] move/resize commit error', err)
      }
    }

    function onKey(e) {
      if (e.key === 'Escape') {
        setDragState(null)
      }
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragState?.creneauId])

  // (handleEmptyClick / handleMultiLaneClick supprimés en Phase C — la
  // création se fait désormais via handleLaneMouseDown qui gère click +
  // click-and-drag, façon Google Calendar.)

  // Sort lanes by sort_order (lane 0 d'abord)
  const sortedLanes = useMemo(
    () => [...(lanes || [])].sort((a, b) => a.sort_order - b.sort_order),
    [lanes],
  )

  // Plage de lanes couverte par un drag de CRÉATION horizontal (entre la
  // lane de départ et la lane sous le curseur — contiguë par construction).
  // Utilisée par la preview ET par le commit (multi-colonnes en un geste).
  function getCreateSpanRange(s) {
    if (!s || s.mode !== 'create' || s.multiLane) return null
    const i1 = sortedLanes.findIndex((l) => l.id === s.initialLaneId)
    if (i1 === -1) return null
    let i2 = s.currentLaneId
      ? sortedLanes.findIndex((l) => l.id === s.currentLaneId)
      : i1
    if (i2 === -1) i2 = i1
    const a = Math.min(i1, i2)
    const b = Math.max(i1, i2)
    const range = sortedLanes.slice(a, b + 1)
    const width =
      range.reduce((sum, l) => {
        const w =
          resizing && resizing.type === l.type
            ? resizing.currentWidth
            : getLaneWidth(l.type)
        return sum + w
      }, 0) +
      (range.length - 1)
    return { anchorLaneId: range[0].id, laneIds: range.map((l) => l.id), width }
  }

  // ── Multi-colonnes : segments par lane ANCRE ─────────────────────────────
  // Pour chaque créneau lane_ids, les lanes assignées sont regroupées en
  // plages CONTIGUËS dans l'ordre courant des colonnes. Chaque plage devient
  // un segment rendu dans sa première lane, avec une largeur qui couvre
  // toutes ses colonnes. Plusieurs segments (lanes non voisines) = copies
  // liées du même créneau (badge ⧉ N).
  const multiColsByAnchor = useMemo(() => {
    const idxById = new Map(sortedLanes.map((l, i) => [l.id, i]))
    const map = new Map()
    for (const c of creneauxMultiCols || []) {
      const idxs = (c.lane_ids || [])
        .map((id) => idxById.get(id))
        .filter((i) => i !== undefined)
        .sort((a, b) => a - b)
      if (idxs.length === 0) continue
      const runs = []
      let run = [idxs[0]]
      for (let k = 1; k < idxs.length; k += 1) {
        if (idxs[k] === idxs[k - 1] + 1) run.push(idxs[k])
        else {
          runs.push(run)
          run = [idxs[k]]
        }
      }
      runs.push(run)
      runs.forEach((r, ri) => {
        const anchor = sortedLanes[r[0]]
        // Largeur = somme des largeurs des colonnes couvertes (elles varient
        // par type de lane) + les bordures intermédiaires (1px chacune).
        const width =
          r.reduce((s, i) => {
            const lane = sortedLanes[i]
            const w =
              resizing && resizing.type === lane.type
                ? resizing.currentWidth
                : getLaneWidth(lane.type)
            return s + w
          }, 0) +
          (r.length - 1)
        const arr = map.get(anchor.id) || []
        arr.push({ creneau: c, width, segIndex: ri, segCount: runs.length })
        map.set(anchor.id, arr)
      })
    }
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creneauxMultiCols, sortedLanes, resizing])

  // FEST-1 : plus de cap dur 5 lanes. Le scroll horizontal gère N lanes.
  // On garde un hint visuel "live recommande max 5" au-delà de ce seuil.
  const isOverLiveCap = sortedLanes.length > MAX_LANES_LIVE

  // FEST-2 : menu d'ajout de lane (choix du type). Replié par défaut.
  const [addMenuOpen, setAddMenuOpen] = useState(false)

  // FEST-5.5.5 v9 : largeur RÉELLE du body (scrollWidth) trackée via
  // ResizeObserver. Nécessaire car en flex layout + parent à overflow,
  // un enfant absolute avec width:100% reçoit le CLIENTwidth (= viewport),
  // pas le SCROLLwidth (= contenu total). Donc la ligne sunset / les
  // bandes golden s'arrêtaient à la fin du viewport au lieu d'aller
  // jusqu'au bout des lanes.
  const [bodyWidth, setBodyWidth] = useState(0)
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return undefined
    function update() {
      setBodyWidth(el.scrollWidth)
    }
    update()
    let ro
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update)
      ro.observe(el)
    }
    return () => {
      if (ro) ro.disconnect()
    }
  }, [sortedLanes.length, deroule?.id])

  // FEST-5.5.5 v6 : indicateurs de scroll horizontal (Hugo : "quand les
  // lanes sont plus larges que l'écran, suggérer qu'il en reste et qu'il
  // faut scroll à droite"). On track la position de scroll + la taille
  // du contenu pour afficher/cacher les flèches + le fade des bords.
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)
  useEffect(() => {
    const el = containerRef.current
    if (!el) return undefined
    function update() {
      const tolerance = 4
      setCanScrollLeft(el.scrollLeft > tolerance)
      setCanScrollRight(
        el.scrollLeft + el.clientWidth < el.scrollWidth - tolerance,
      )
    }
    update()
    el.addEventListener('scroll', update)
    let ro
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update)
      ro.observe(el)
      // Observe aussi le contenu interne (header lanes) pour réagir
      // quand on resize une lane ou qu'on en ajoute/supprime
      const firstChild = el.firstElementChild
      if (firstChild) ro.observe(firstChild)
    }
    return () => {
      el.removeEventListener('scroll', update)
      if (ro) ro.disconnect()
    }
  }, [sortedLanes.length, deroule?.id])
  function scrollByX(delta) {
    const el = containerRef.current
    if (!el) return
    el.scrollBy({ left: delta, behavior: 'smooth' })
  }

  return (
    <div style={{ position: 'relative' }}>
    <div
      ref={containerRef}
      key={deroule?.id || 'empty'}
      className="rounded-lg overflow-x-auto overflow-y-auto deroule-day-fade"
      style={{
        background: 'var(--bg-surf)',
        border: '1px solid var(--brd)',
        // FEST-2 : scroll horizontal natif quand le nb de lanes dépasse
        // la largeur viewport. Hugo : scroll VERTICAL interne au container
        // pour que le header lanes reste sticky en haut, et permettre un
        // auto-scroll initial vers le premier événement.
        maxHeight: 'calc(100vh - 220px)',
      }}
    >
      {/* Header lanes */}
      {/* FEST-5.5.5 v13 : Le header sticky avait son bg `var(--bg-elev)`
          qui ne s'étendait pas au-delà de la largeur initiale du viewport
          (quirk classique de `position: sticky` + `display: flex` dans un
          parent overflow-x: auto). Résultat : au scroll horizontal, la
          partie du header au-delà du viewport initial n'avait plus son
          fond bg-elev → les lanes apparaissaient avec une teinte différente
          (lighter zone = avec bg-elev derrière + tint 5% / darker zone =
          seulement tint 5% sur bg-surf du container).
          Fix : on impose explicitement `width: bodyWidth` (le scrollWidth
          réel du body) au header — déjà tracké via ResizeObserver pour le
          golden hour. Comme ça le bg-elev couvre toute la largeur du
          contenu, pas juste le viewport initial. */}
      <div
        className="flex sticky top-0 z-20"
        style={{
          background: 'var(--bg-elev)',
          borderBottom: '1px solid var(--brd)',
          ...(bodyWidth ? { width: bodyWidth } : {}),
        }}
      >
        <div
          style={{
            width: TIME_COL_W,
            minWidth: TIME_COL_W,
            height: LANE_HEADER_H,
            borderRight: '1px solid var(--brd-sub)',
          }}
        />
        {sortedLanes.map((lane, idx) => {
          const leftNeighbor = idx > 0 ? sortedLanes[idx - 1] : null
          const rightNeighbor =
            idx < sortedLanes.length - 1 ? sortedLanes[idx + 1] : null
          // FEST-5.5.4 : largeur dynamique (pendant resize : preview live)
          const headerWidth =
            resizing && resizing.type === lane.type
              ? resizing.currentWidth
              : getLaneWidth(lane.type)
          return (
            <LaneHeader
              key={lane.id}
              lane={lane}
              canEdit={canEdit}
              onUpdate={onUpdateLane}
              onDelete={onDeleteLane}
              onMoveLeft={
                leftNeighbor ? () => onReorderLane?.(lane.id, leftNeighbor.id) : null
              }
              onMoveRight={
                rightNeighbor ? () => onReorderLane?.(lane.id, rightNeighbor.id) : null
              }
              membres={membres}
              width={headerWidth}
              onStartResize={(startX) => startLaneResize(lane.type, headerWidth, startX)}
              onResetWidth={() => resetLaneWidth(lane.type)}
              isResizing={Boolean(resizing && resizing.type === lane.type)}
            />
          )
        })}
        {canEdit && (
          <div style={{ position: 'relative', minWidth: 96, width: 96 }}>
            <button
              type="button"
              onClick={() => setAddMenuOpen((v) => !v)}
              className="flex items-center justify-center text-xs gap-1 transition-colors w-full h-full"
              style={{
                borderLeft: '1px dashed var(--brd-sub)',
                color: addMenuOpen ? 'var(--blue)' : 'var(--txt-3)',
                background: addMenuOpen ? 'var(--bg-surf)' : 'transparent',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--blue-solid)')}
              onMouseLeave={(e) => {
                if (!addMenuOpen) e.currentTarget.style.color = 'var(--txt-3)'
              }}
              title={
                isOverLiveCap
                  ? `${sortedLanes.length} lanes, mode festival`
                  : 'Ajouter une lane'
              }
            >
              <Plus className="w-3 h-3" />
              <span>Lane</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {addMenuOpen && (
              <AddLaneMenu
                membres={membres}
                existingMembreIds={sortedLanes
                  .filter((l) => l.type === 'personne' && l.membre_id)
                  .map((l) => l.membre_id)}
                onClose={() => setAddMenuOpen(false)}
                onAdd={(payload) => {
                  setAddMenuOpen(false)
                  onAddLane?.(payload)
                }}
              />
            )}
          </div>
        )}
      </div>

      {/* Body timeline */}
      <div
        ref={bodyRef}
        className="relative flex"
        style={{ height: totalHeight + 16, minHeight: 200 }}
      >
        {/* Colonne heures */}
        <div
          style={{
            width: TIME_COL_W,
            minWidth: TIME_COL_W,
            position: 'relative',
            borderRight: '1px solid var(--brd-sub)',
          }}
        >
          {graduations.map((g) => (
            <div
              key={g.minutes}
              style={{
                position: 'absolute',
                top: minToTop(g.minutes),
                right: 6,
                fontSize: 10,
                color: g.isHourMark ? 'var(--txt-2)' : 'var(--txt-3)',
                fontWeight: g.isHourMark ? 500 : 400,
                lineHeight: 1,
                transform: 'translateY(-50%)',
              }}
            >
              {g.label || ''}
            </div>
          ))}
        </div>

        {/* Lanes */}
        {sortedLanes.map((lane) => {
          const creneauxLane = creneauxByLane.get(lane.id) || []
          // FEST-5.5.4 : largeur dynamique par type (resize partagé par groupe)
          const laneBodyWidth =
            resizing && resizing.type === lane.type
              ? resizing.currentWidth
              : getLaneWidth(lane.type)
          return (
            <div
              key={lane.id}
              data-lane-id={lane.id}
              onMouseDown={(e) => handleLaneMouseDown(e, lane.id, false)}
              className="relative"
              style={{
                borderRight: '1px solid var(--brd-sub)',
                cursor: canEdit ? 'crosshair' : 'default',
                width: laneBodyWidth,
                minWidth: laneBodyWidth,
                flexShrink: 0,
                flexGrow: 0,
              }}
            >
              {/* Graduations de fond */}
              {graduations.map((g) => (
                <div
                  key={g.minutes}
                  style={{
                    position: 'absolute',
                    top: minToTop(g.minutes),
                    left: 0,
                    right: 0,
                    height: 0,
                    borderTop: `1px ${g.isHourMark ? 'solid' : 'dashed'} var(--brd-sub)`,
                    opacity: g.isHourMark ? 0.6 : 0.25,
                    pointerEvents: 'none',
                  }}
                />
              ))}

              {/* Créneaux mono-lane */}
              {creneauxLane
                .filter((c) => {
                  // Pendant un drag horizontal vers une autre lane, on
                  // affiche le créneau dans la lane de destination courante.
                  // Le créneau est masqué dans sa lane d'origine.
                  if (
                    dragState &&
                    dragState.creneauId === c.id &&
                    dragState.mode === 'move' &&
                    !dragState.multiLane &&
                    dragState.currentLaneId !== lane.id
                  ) {
                    return false
                  }
                  return true
                })
                .map((c) => {
                  const isThisDragging = dragState?.creneauId === c.id
                  const debut = isThisDragging ? dragState.currentDebutMin : c.heure_debut_min
                  const fin = isThisDragging ? dragState.currentFinMin : c.heure_fin_min
                  return (
                    <CreneauBlock
                      key={c.id}
                      creneau={c}
                      top={minToTop(debut)}
                      height={durationToHeight(fin - debut)}
                      membreInitiales={membreInitiales}
                      onClick={(_c, rect) => handleBlockClick(c, rect)}
                      canEdit={canEdit}
                      onMouseDownDrag={handleBlockMouseDown}
                      isDragging={isThisDragging && dragState.hasMoved}
                      conflicts={conflictsByCreneau?.get?.(c.id) || []}
                      isLinked={Boolean(c.source_creneau_id)}
                      noCadreur={uncoveredArtistes.has(c.id)}
                      sourceTimingIssue={
                        c.source_creneau_id
                          ? getSourceTimingIssue(
                              c,
                              allCreneauxById.get(c.source_creneau_id),
                            )
                          : null
                      }
                      laneType={lane.type}
                      laneWidth={laneBodyWidth}
                      projectTypes={projectTypes}
                      onContextMenu={(e) => handleBlockContextMenu(e, c)}
                    />
                  )
                })}
              {/* Créneaux multi-COLONNES ancrés sur cette lane : bloc large
                  couvrant les colonnes contiguës assignées (débordement à
                  droite volontaire), copies liées si lanes non voisines. */}
              {(multiColsByAnchor.get(lane.id) || []).map(
                ({ creneau: c, width, segIndex, segCount }) => {
                  const isThisDragging = dragState?.creneauId === c.id
                  const debut = isThisDragging ? dragState.currentDebutMin : c.heure_debut_min
                  const fin = isThisDragging ? dragState.currentFinMin : c.heure_fin_min
                  return (
                    <CreneauBlock
                      key={`${c.id}-seg${segIndex}`}
                      creneau={c}
                      top={minToTop(debut)}
                      height={durationToHeight(fin - debut)}
                      membreInitiales={membreInitiales}
                      onClick={(_c, rect) => handleBlockClick(c, rect)}
                      canEdit={canEdit}
                      onMouseDownDrag={handleBlockMouseDown}
                      isDragging={isThisDragging && dragState.hasMoved}
                      conflicts={conflictsByCreneau?.get?.(c.id) || []}
                      isLinked={Boolean(c.source_creneau_id)}
                      noCadreur={uncoveredArtistes.has(c.id)}
                      sourceTimingIssue={
                        c.source_creneau_id
                          ? getSourceTimingIssue(c, allCreneauxById.get(c.source_creneau_id))
                          : null
                      }
                      laneType={lane.type}
                      laneWidth={width}
                      spanWidth={width}
                      spanBadge={segCount > 1 ? `⧉ ${c.lane_ids.length}` : null}
                      projectTypes={projectTypes}
                      onContextMenu={(e) => handleBlockContextMenu(e, c)}
                    />
                  )
                },
              )}

              {/* Fantôme à la position D'ORIGINE pendant un déplacement (move).
                  Reste visible tant que le créneau n'est pas relâché → on voit
                  d'où il part. Teinté à la couleur du créneau, atténué. */}
              {dragState &&
                dragState.mode === 'move' &&
                !dragState.multiLane &&
                dragState.hasMoved &&
                dragState.initialLaneId === lane.id &&
                (() => {
                  const src = allCreneauxById.get(dragState.creneauId)
                  if (!src) return null
                  const ghostColor = effectiveCouleurCreneau(src, projectTypes)
                  return (
                    <div
                      className="absolute rounded pointer-events-none"
                      style={{
                        top: minToTop(dragState.initialDebutMin),
                        left: 4,
                        right: 4,
                        height:
                          durationToHeight(
                            dragState.initialFinMin - dragState.initialDebutMin,
                          ) - 2,
                        background: `${ghostColor}1f`,
                        border: `1.5px dashed ${ghostColor}`,
                        opacity: 0.7,
                        padding: '3px 7px',
                        fontSize: 11,
                        fontWeight: 600,
                        color: 'var(--txt-2)',
                        lineHeight: 1.2,
                        overflow: 'hidden',
                        zIndex: 1,
                      }}
                    >
                      <span style={{ opacity: 0.85 }}>{src.titre || ''}</span>
                      <div style={{ fontSize: 10, fontWeight: 400, color: 'var(--txt-3)' }}>
                        {formatMinHHMM(dragState.initialDebutMin)} – {formatMinHHMM(dragState.initialFinMin)}
                      </div>
                    </div>
                  )
                })()}
              {/* Tooltip durée pendant un resize (drag du début ou de la fin) :
                  petit badge collé au bord déplacé, affichant la durée totale. */}
              {dragState &&
                (dragState.mode === 'resize-top' || dragState.mode === 'resize-bottom') &&
                dragState.hasMoved &&
                dragState.initialLaneId === lane.id && (
                  <div
                    className="absolute pointer-events-none"
                    style={{
                      top:
                        (dragState.mode === 'resize-bottom'
                          ? minToTop(dragState.currentFinMin)
                          : minToTop(dragState.currentDebutMin)) - 9,
                      right: 6,
                      background: 'rgba(20,22,28,0.94)',
                      color: '#fff',
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '2px 7px',
                      borderRadius: 6,
                      whiteSpace: 'nowrap',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
                      zIndex: 6,
                    }}
                  >
                    {formatDureeShort(
                      dragState.currentFinMin - dragState.currentDebutMin,
                    )}
                  </div>
                )}
              {/* Preview visuel pendant un click-and-drag de création
                  (mode 'create') : rectangle pointillé entre les heures
                  choisies. Un drag horizontal étend la preview sur les
                  colonnes traversées (futur créneau multi-colonnes). */}
              {dragState &&
                dragState.mode === 'create' &&
                dragState.hasMoved &&
                (() => {
                  const span = getCreateSpanRange(dragState)
                  const anchorId = span ? span.anchorLaneId : dragState.initialLaneId
                  if (anchorId !== lane.id) return null
                  const isSpan = span && span.laneIds.length >= 2
                  return (
                    <div
                      className="absolute rounded pointer-events-none"
                      style={{
                        top: minToTop(dragState.currentDebutMin),
                        left: 4,
                        ...(isSpan ? { width: span.width - 8 } : { right: 4 }),
                        height: durationToHeight(
                          dragState.currentFinMin - dragState.currentDebutMin,
                        ) - 2,
                        background: 'rgba(55, 138, 221, 0.18)',
                        border: '1.5px dashed var(--blue)',
                        padding: '4px 8px',
                        fontSize: 11,
                        fontWeight: 500,
                        color: 'var(--blue)',
                        lineHeight: 1.2,
                        overflow: 'hidden',
                        zIndex: 4,
                      }}
                    >
                      {formatMinHHMM(dragState.currentDebutMin)} – {formatMinHHMM(dragState.currentFinMin)}
                      <div style={{ fontSize: 10, opacity: 0.75, marginTop: 1 }}>
                        {isSpan
                          ? `Nouveau créneau · ${span.laneIds.length} colonnes`
                          : 'Nouveau créneau'}
                      </div>
                    </div>
                  )
                })()}

              {/* FEST-3.2 : placeholder visible tant que le QuickCreateMenu
                  est ouvert. Hugo : "ajouter un mini preview de l'endroit
                  cliqué pour voir où on est". Couleur bleue (action en
                  cours) pour distinguer du placeholder de creatingDraft
                  (gris, créneau déjà en BDD pas encore confirmé). */}
              {quickMenu &&
                !quickMenu.multiLane &&
                quickMenu.laneId === lane.id && (
                  <div
                    className="absolute rounded pointer-events-none"
                    style={{
                      top: minToTop(quickMenu.heureCible),
                      left: 4,
                      right: 4,
                      height:
                        durationToHeight(
                          quickMenu.heureFin - quickMenu.heureCible,
                        ) - 2,
                      background: 'rgba(59, 130, 246, 0.18)',
                      border: '1.5px dashed var(--blue, #3B82F6)',
                      padding: '4px 8px',
                      fontSize: 11,
                      fontWeight: 500,
                      color: 'var(--blue, #3B82F6)',
                      lineHeight: 1.2,
                      overflow: 'hidden',
                      zIndex: 4,
                    }}
                  >
                    {formatMinHHMM(quickMenu.heureCible)} – {formatMinHHMM(quickMenu.heureFin)}
                    <div style={{ fontSize: 10, opacity: 0.8, marginTop: 1 }}>
                      Nouveau créneau ici
                    </div>
                  </div>
                )}

              {/* POP-2 / Hugo : placeholder PERSISTANT tant que la modale
                  création est ouverte (creatingDraft set). Montre où le
                  bloc va être créé, avec ses heures choisies. */}
              {creatingDraft &&
                !creatingDraft.multi_lane &&
                creatingDraft.lane_id === lane.id && (
                  <div
                    className="absolute rounded pointer-events-none"
                    style={{
                      top: minToTop(creatingDraft.heure_debut_min),
                      left: 4,
                      right: 4,
                      height:
                        durationToHeight(
                          creatingDraft.heure_fin_min - creatingDraft.heure_debut_min,
                        ) - 2,
                      background: 'rgba(120, 120, 120, 0.15)',
                      border: '1.5px dashed var(--brd)',
                      padding: '4px 8px',
                      fontSize: 11,
                      fontWeight: 500,
                      color: 'var(--txt-3)',
                      lineHeight: 1.2,
                      overflow: 'hidden',
                      zIndex: 3,
                    }}
                  >
                    {formatMinHHMM(creatingDraft.heure_debut_min)} – {formatMinHHMM(creatingDraft.heure_fin_min)}
                    <div style={{ fontSize: 10, opacity: 0.75, marginTop: 1, fontStyle: 'italic' }}>
                      En cours de création…
                    </div>
                  </div>
                )}

              {/* Créneau "fantôme" affiché dans la lane DESTINATION pendant
                  un drag horizontal. Il représente où le créneau atterrira.
                  FEST-3.1 : si on drag d'une lane lieu vers une lane personne,
                  le ghost devient "Créer mission ici" (bleu) au lieu de
                  l'apparence move classique — l'utilisateur voit que c'est
                  une CRÉATION, pas un déplacement. */}
              {dragState &&
                dragState.mode === 'move' &&
                !dragState.multiLane &&
                dragState.currentLaneId === lane.id &&
                dragState.initialLaneId !== lane.id &&
                dragState.hasMoved && (() => {
                  const draggedCreneau =
                    [...creneauxByLane.values()].flat().find((c) => c.id === dragState.creneauId)
                  if (!draggedCreneau) return null
                  const sourceLane = lanes.find((l) => l.id === dragState.initialLaneId)
                  const isCrossLaneAssign =
                    sourceLane?.type === 'lieu' && lane.type === 'personne'
                  if (isCrossLaneAssign) {
                    return (
                      <div
                        key={`ghost-assign-${dragState.creneauId}`}
                        className="absolute rounded pointer-events-none"
                        style={{
                          top: minToTop(dragState.currentDebutMin),
                          left: 4,
                          right: 4,
                          height:
                            durationToHeight(
                              dragState.currentFinMin - dragState.currentDebutMin,
                            ) - 2,
                          background: 'rgba(59, 130, 246, 0.2)',
                          border: '2px dashed var(--blue, #3B82F6)',
                          borderRadius: 6,
                          padding: '4px 8px',
                          fontSize: 11,
                          fontWeight: 600,
                          color: 'var(--blue, #3B82F6)',
                          lineHeight: 1.2,
                          overflow: 'hidden',
                          zIndex: 5,
                        }}
                      >
                        🎬 Mission : {draggedCreneau.titre || '(sans titre)'}
                        <div style={{ fontSize: 10, opacity: 0.85, marginTop: 1, fontWeight: 500 }}>
                          {formatMinHHMM(dragState.currentDebutMin)} – {formatMinHHMM(dragState.currentFinMin)}
                        </div>
                      </div>
                    )
                  }
                  return (
                    <CreneauBlock
                      key={`ghost-${dragState.creneauId}`}
                      creneau={draggedCreneau}
                      top={minToTop(dragState.currentDebutMin)}
                      height={durationToHeight(
                        dragState.currentFinMin - dragState.currentDebutMin,
                      )}
                      membreInitiales={membreInitiales}
                      onClick={() => {}}
                      canEdit={false}
                      isDragging
                      projectTypes={projectTypes}
                    />
                  )
                })()}
            </div>
          )
        })}

        {/* Spacer 96px à droite pour matcher la colonne "+ Lane" du header.
            Sans ce spacer, les lanes flex-1 du body s'étalent sur 96px de
            plus que celles du header → décalage croissant vers la droite.
            FEST-2 : bouton header passé à 96px (+ Lane ▾). */}
        {canEdit && (
          <div
            style={{
              width: 96,
              minWidth: 96,
              borderLeft: '1px dashed var(--brd-sub)',
              opacity: 0.4,
            }}
          />
        )}

        {/* Couche multi-lane : par-dessus toutes les lanes (left: TIME_COL_W).
            pointer-events: none sur le container → seuls les blocs enfants
            (qui ont pointerEvents: 'auto') reçoivent les events. La création
            d'un bloc multi-lane se fait via le toggle "Bloc multi-lane" dans
            l'inspector au lieu d'un click-and-drag dédié (cas peu commun). */}
        <div
          className="absolute pointer-events-none"
          style={{
            top: 0,
            left: TIME_COL_W,
            right: canEdit ? 96 : 0,
            bottom: 0,
          }}
        >
          {creneauxMultiLane.map((c) => {
            const isThisDragging = dragState?.creneauId === c.id
            const debut = isThisDragging ? dragState.currentDebutMin : c.heure_debut_min
            const fin = isThisDragging ? dragState.currentFinMin : c.heure_fin_min
            return (
              <CreneauBlock
                key={c.id}
                creneau={c}
                top={minToTop(debut)}
                height={durationToHeight(fin - debut)}
                membreInitiales={membreInitiales}
                onClick={(_c, rect) => handleBlockClick(c, rect)}
                isMultiLane
                canEdit={canEdit}
                onMouseDownDrag={handleBlockMouseDown}
                isDragging={isThisDragging && dragState.hasMoved}
                conflicts={conflictsByCreneau?.get?.(c.id) || []}
                noCadreur={uncoveredArtistes.has(c.id)}
                projectTypes={projectTypes}
              />
            )
          })}
        </div>

        {/* FEST-5.1d : Overlay golden hour (matin + soir).
            Calé en pointer-events:none + zIndex:1 (sous les blocs) pour ne
            pas gêner l'interaction. */}
        <GoldenHourOverlay
          sunTimes={sunTimes}
          heureDebutMin={heureDebutMin}
          heureFinMin={heureFinMin}
          minToTop={minToTop}
          timeColWidth={TIME_COL_W}
          containerWidth={bodyWidth}
          visible={showGoldenHour}
        />

        {/* Now line */}
        {nowVisible && (
          <div
            className="absolute pointer-events-none z-30"
            style={{
              top: minToTop(nowMin),
              left: TIME_COL_W,
              right: 0,
              borderTop: '1.5px solid #E24B4A',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: -42,
                top: -8,
                background: '#E24B4A',
                color: 'white',
                fontSize: 9,
                fontWeight: 500,
                padding: '1px 6px',
                borderRadius: 8,
              }}
            >
              {formatMinHHMM(nowMin)}
            </div>
          </div>
        )}

        {/* Guides d'alignement pendant drag/resize.
            - mode 'move' : 2 lignes (haut + bas du bloc déplacé)
            - mode 'resize-top' : ligne au haut
            - mode 'resize-bottom' : ligne au bas
            - mode 'create' : 2 lignes (preview du nouveau créneau)
            Ligne bleue (accent) pour différencier du now indicator rouge.
            Chip horaire à gauche dans la colonne temps pour repère rapide. */}
        {dragState &&
          (dragState.mode === 'move' ||
            dragState.mode === 'resize-top' ||
            dragState.mode === 'resize-bottom' ||
            dragState.mode === 'create') && (() => {
          const showTop =
            dragState.mode === 'move' ||
            dragState.mode === 'resize-top' ||
            dragState.mode === 'create'
          const showBottom =
            dragState.mode === 'move' ||
            dragState.mode === 'resize-bottom' ||
            dragState.mode === 'create'
          return (
            <>
              {showTop && (
                <AlignGuide
                  top={minToTop(dragState.currentDebutMin)}
                  minutes={dragState.currentDebutMin}
                  timeColWidth={TIME_COL_W}
                />
              )}
              {showBottom && (
                <AlignGuide
                  top={minToTop(dragState.currentFinMin)}
                  minutes={dragState.currentFinMin}
                  timeColWidth={TIME_COL_W}
                />
              )}
            </>
          )
        })()}
      </div>

      {/* Légende types de créneau (core + custom du projet, types V2) */}
      <div
        className="flex flex-wrap gap-3 px-3 py-2 text-[10px] items-center"
        style={{
          borderTop: '1px solid var(--brd-sub)',
          color: 'var(--txt-3)',
          background: 'var(--bg-elev)',
        }}
      >
        <span style={{ fontWeight: 500 }}>Légende</span>
        {projectTypes.map((t) => (
          <span key={t.key} className="inline-flex items-center gap-1">
            <span
              style={{
                width: 8,
                height: 8,
                background: t.couleur,
                borderRadius: 2,
                display: 'inline-block',
              }}
            />
            {t.libelle}
            {t.isCustom && (
              <span
                style={{ opacity: 0.5, fontSize: 9, marginLeft: 1 }}
                title="Type personnalisé du projet"
              >
                ●
              </span>
            )}
          </span>
        ))}
      </div>

      {/* FEST-3.3 : menu d'attribution au right-click sur bloc show */}
      {assignMenu && (
        <AssignCadreurMenu
          sourceCreneau={assignMenu.sourceCreneau}
          cadreurs={assignMenu.cadreurs}
          onChoose={({ laneId, membreId }) => {
            const src = assignMenu.sourceCreneau
            const sourceLane = lanes.find((l) => l.id === src.lane_id)
            const lieuInferred =
              sourceLane?.type === 'lieu'
                ? sourceLane.libelle
                : src.lieu_text || null
            // Crée le tournage lié dans la lane du cadreur. On passe par
            // onCreateCreneauAt (DerouleTab) avec un draft pré-rempli
            // incluant member_ids = [cadreur].
            onCreateCreneauAt?.(
              {
                lane_id: laneId,
                multi_lane: false,
                heure_debut_min: src.heure_debut_min,
                heure_fin_min: src.heure_fin_min,
                // Types V2 : cadreur qui filme un show = 'tournage'
                // (cohérent avec le drag-and-drop ci-dessus).
                type: 'tournage',
                titre: src.titre || '',
                lieu_text: lieuInferred,
                notes: src.notes || null,
                source_creneau_id: src.id,
                source_anchor: {
                  fields: ['titre', 'lieu_text', 'heure_debut_min', 'notes'],
                },
                member_ids: membreId ? [membreId] : [],
                _skipInspector: true, // FEST-3.3 : save direct sans ouvrir l'inspector
              },
              null,
            )
            setAssignMenu(null)
          }}
          onClose={() => setAssignMenu(null)}
        />
      )}

      {/* FEST-3.2 : menu de création rapide au clic simple */}
      {quickMenu && (
        <QuickCreateMenu
          anchorRect={quickMenu.anchorRect}
          heureCible={quickMenu.heureCible}
          heureFin={quickMenu.heureFin}
          overlappingCreneaux={quickMenu.overlappingCreneaux}
          laneType={quickMenu.laneType}
          onChoose={({ draftOverride }) => {
            // Compose le draft final : horaires + lane + overrides du menu
            const finalDraft = {
              lane_id: quickMenu.multiLane ? null : quickMenu.laneId,
              multi_lane: quickMenu.multiLane,
              heure_debut_min: quickMenu.heureCible,
              heure_fin_min: quickMenu.heureFin,
              ...(draftOverride || {}),
            }
            onCreateCreneauAt?.(finalDraft, quickMenu.anchorRect)
            setQuickMenu(null)
          }}
          onClose={() => setQuickMenu(null)}
        />
      )}
    </div>

      {/* FEST-5.5.5 v6 : indicateurs de scroll horizontal. Fade gradient
          côté débordement + bouton chevron pour scroller smoothly.
          v10 : fade démarre SOUS le header (top: LANE_HEADER_H) pour que
          la sticky header row reste propre — le fade darken les colonnes
          du body uniquement.
          DEBUG v12 : désactivés temporairement pour confirmer s'ils sont
          la cause de l'artefact dans le header (Hugo). */}
      {canScrollLeft && (
        <>
          <div
            style={{
              position: 'absolute',
              // v10b : top ajusté avec +2px buffer pour passer sous le
              // borderBottom du header (1px) + petite marge de sécurité.
              top: LANE_HEADER_H + 2,
              left: 0,
              width: 70,
              bottom: 0,
              background:
                'linear-gradient(to right, var(--bg-surf) 0%, var(--bg-surf) 30%, transparent)',
              pointerEvents: 'none',
              zIndex: 15,
            }}
          />
          <button
            type="button"
            onClick={() => scrollByX(-300)}
            title="Scroller à gauche"
            style={{
              position: 'absolute',
              left: 8,
              top: '50%',
              transform: 'translateY(-50%)',
              width: 28,
              height: 28,
              borderRadius: '50%',
              background: 'var(--bg-elev)',
              border: '1px solid var(--brd)',
              boxShadow: '0 2px 10px rgba(0,0,0,0.35)',
              color: 'var(--txt-2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              zIndex: 26,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--bg-hov)'
              e.currentTarget.style.color = 'var(--txt)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'var(--bg-elev)'
              e.currentTarget.style.color = 'var(--txt-2)'
            }}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </>
      )}
      {canScrollRight && (
        <>
          <div
            style={{
              position: 'absolute',
              top: LANE_HEADER_H + 2,
              right: 0,
              width: 70,
              bottom: 0,
              background:
                'linear-gradient(to left, var(--bg-surf) 0%, var(--bg-surf) 30%, transparent)',
              pointerEvents: 'none',
              zIndex: 15,
            }}
          />
          <button
            type="button"
            onClick={() => scrollByX(300)}
            title="Scroller à droite, d'autres lanes sont masquées"
            style={{
              position: 'absolute',
              right: 8,
              top: '50%',
              transform: 'translateY(-50%)',
              width: 28,
              height: 28,
              borderRadius: '50%',
              background: 'var(--bg-elev)',
              border: '1px solid var(--brd)',
              boxShadow: '0 2px 10px rgba(0,0,0,0.35)',
              color: 'var(--txt-2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              zIndex: 26,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--bg-hov)'
              e.currentTarget.style.color = 'var(--txt)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'var(--bg-elev)'
              e.currentTarget.style.color = 'var(--txt-2)'
            }}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </>
      )}
    </div>
  )
}

/**
 * Initiales pour un nom complet : "Hugo Martin" → "HM", "Samuel Chibon" →
 * "SC". Utilisé pour les lanes cadreurs en mode étroit (FEST-5.5.5).
 * Pour 3+ mots, on prend les 3 premières initiales (PMC pour Paul Marie
 * Cuinet) — plus distinctif que PC.
 */
function getInitials(fullName) {
  if (!fullName || typeof fullName !== 'string') return '?'
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  if (parts.length === 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase()
  }
  // 3 mots ou + → 3 premières initiales
  return (parts[0][0] + parts[1][0] + parts[parts.length - 1][0]).toUpperCase()
}

/**
 * FEST-5.5.5 v5 : palier intermédiaire entre nom complet et initiales.
 *   "Hugo Martin"        → "Hugo M"
 *   "Samuel Chibon"      → "Samuel C"
 *   "Paul Marie Cuinet"  → "Paul C"    (1er prénom + initiale du nom)
 *   "John"               → "John"      (1 seul mot, pas de modif)
 */
function shortNameWithInitial(fullName) {
  if (!fullName || typeof fullName !== 'string') return fullName || ''
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ''
  if (parts.length === 1) return parts[0]
  const lastInitial = parts[parts.length - 1][0]
  if (!lastInitial) return parts[0]
  return `${parts[0]} ${lastInitial.toUpperCase()}`
}

/**
 * FEST-5.5.5 v4 : strip le préfixe "Scène " pour les lanes type='lieu'.
 * L'icône 📍 indique déjà qu'il s'agit d'une scène — afficher "Médiator"
 * au lieu de "Scène Médiator" libère de la place sans perdre d'info.
 * On strip uniquement si le préfixe est "Scène " (avec espace) et qu'il
 * reste qqch après (sinon "Scène" tout court reste affiché).
 */
function stripScenePrefix(libelle, type) {
  if (!libelle || typeof libelle !== 'string') return libelle || ''
  if (type !== 'lieu') return libelle
  const trimmed = libelle.trim()
  const m = trimmed.match(/^(?:Scène|Scene|SCÈNE|SCENE)\s+(.+)$/)
  if (m && m[1] && m[1].length > 0) return m[1]
  return libelle
}

// ─── LaneHeader (titre éditable + bouton supprimer pour lanes 1+) ──────────

function LaneHeader({
  lane,
  canEdit,
  onUpdate,
  onDelete,
  onMoveLeft,
  onMoveRight,
  membres = [],
  // FEST-5.5.4 : largeur dynamique + resize
  width = null,
  onStartResize = null,
  onResetWidth = null,
  isResizing = false,
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(lane.libelle)

  // FEST-1 : la lane "Global" est identifiée par type (plus précis que
  // sort_order=0 qui était la convention historique). Backward compat
  // pour les déroulés legacy : sort_order=0 et type vide → considérer global.
  const type = lane.type || (lane.sort_order === 0 ? 'global' : 'equipe')

  // Couleur effective de la lane (hérite du type, override possible).
  const color = `#${effectiveLaneColor(lane)}`

  // Icône selon le type
  const IconForType = {
    global: Clipboard,
    equipe: Users,
    lieu: MapPin,
    personne: Camera,
  }[type] || Users

  // Si type='personne', on affiche le nom du membre (et désactive
  // l'édition inline du libellé — il vient du membre).
  const membreForLane =
    type === 'personne' && lane.membre_id
      ? membres.find((m) => m.id === lane.membre_id)
      : null
  const personneFullName = membreForLane
    ? `${membreForLane.contact?.prenom || membreForLane.prenom || ''} ${membreForLane.contact?.nom || membreForLane.nom || ''}`.trim()
    : null

  function commitEdit() {
    setEditing(false)
    const next = draft.trim() || defaultLaneLibelle(lane.sort_order)
    if (next !== lane.libelle) onUpdate?.(lane.id, { libelle: next })
  }

  // Pour les lanes type='personne', le libellé n'est pas éditable inline
  // (vient du membre). On pourrait permettre un nickname plus tard.
  const isLibelleEditable = canEdit && type !== 'personne'

  // FEST-2-bis : largeur lane réduite (100px au lieu de 120) pour densité
  // festival. Les boutons de réordonnancement (← →) et de suppression (×)
  // n'apparaissent qu'au hover via la classe `group` pour éviter d'écraser
  // le libellé en mode repos.
  // FEST-5.5.4 : largeur effective (prop si fournie, sinon fallback 100px)
  const effectiveWidth = Number.isFinite(width) ? width : 100
  return (
    <div
      className="group flex items-center gap-1 px-1.5 text-xs"
      style={{
        height: LANE_HEADER_H,
        borderRight: '1px solid var(--brd-sub)',
        borderTop: `2px solid ${color}`,
        fontWeight: 500,
        color: 'var(--txt-2)',
        width: effectiveWidth,
        minWidth: effectiveWidth,
        flexShrink: 0,
        flexGrow: 0,
        position: 'relative',
        background: type !== 'equipe' && type !== 'global' ? `${color}0d` : 'transparent',
      }}
      title={`Type : ${type}`}
    >
      <IconForType
        className="w-3.5 h-3.5 shrink-0"
        style={{ color, opacity: 0.85 }}
      />

      {/* FEST-5.5.4 : poignée de resize à droite, partage la largeur entre
          toutes les lanes du même type. Hover → curseur ew-resize visible.
          Pendant le drag : badge px flottant juste au-dessus du header. */}
      {onStartResize && (
        <>
          <div
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              onStartResize(e.clientX)
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              onResetWidth?.()
            }}
            title="Glisser pour redimensionner toutes les lanes de ce type · Double-clic pour réinitialiser"
            style={{
              position: 'absolute',
              top: 0,
              right: -3,
              width: 6,
              height: '100%',
              cursor: 'ew-resize',
              zIndex: 5,
              background: isResizing ? 'rgba(59,130,246,0.55)' : 'transparent',
              transition: isResizing ? 'none' : 'background 0.12s',
            }}
            onMouseEnter={(e) => {
              if (!isResizing) {
                e.currentTarget.style.background = 'rgba(59,130,246,0.30)'
              }
            }}
            onMouseLeave={(e) => {
              if (!isResizing) {
                e.currentTarget.style.background = 'transparent'
              }
            }}
          />
          {isResizing && (
            <div
              style={{
                position: 'absolute',
                top: -22,
                right: -16,
                fontSize: 10,
                fontWeight: 600,
                padding: '2px 6px',
                background: 'var(--blue-solid, #1870e0)',
                color: 'white',
                borderRadius: 4,
                pointerEvents: 'none',
                zIndex: 10,
                whiteSpace: 'nowrap',
              }}
            >
              {effectiveWidth}px
            </div>
          )}
        </>
      )}
      {editing && isLibelleEditable ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              setDraft(lane.libelle)
              setEditing(false)
            }
          }}
          className="flex-1 px-1 outline-none"
          style={{
            background: 'var(--bg-surf)',
            color: 'var(--txt)',
            border: '1px solid var(--blue)',
            borderRadius: 3,
            fontSize: 12,
            minWidth: 0,
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => isLibelleEditable && setEditing(true)}
          className="truncate text-left flex-1"
          style={{
            background: 'transparent',
            color: 'var(--txt-2)',
            cursor: isLibelleEditable ? 'text' : 'default',
            minWidth: 0,
          }}
          title={
            isLibelleEditable
              ? `Cliquer pour renommer · ${personneFullName || lane.libelle}`
              : personneFullName || lane.libelle
          }
        >
          {/* FEST-5.5.5 v5 : nom adaptatif selon la largeur de la lane.
              Lanes type='personne' (cadreur) : 4 paliers.
                - >= 140px : "Hugo Martin"    (nom complet)
                - 110-140px : "Hugo M"         (prénom + initiale nom)
                - 80-110px  : "HM"             (initiales)
                - < 80px    : caché (icône+pastille suffit)
              Autres lanes (lieu, equipe, global) : strip "Scène " si
              applicable, sinon nom tronqué normal. Caché < 80px. */}
          {effectiveWidth < 80
            ? null
            : type === 'personne'
            ? effectiveWidth < 110
              ? getInitials(personneFullName || lane.libelle)
              : effectiveWidth < 140
              ? shortNameWithInitial(personneFullName || lane.libelle)
              : personneFullName || lane.libelle
            : stripScenePrefix(personneFullName || lane.libelle, type)}
        </button>
      )}
      {/* Mini actions : ← → ×. Visibles uniquement au hover du header.
          FEST-5.5.5 v4 : position ABSOLUTE pour ne pas grignoter la place
          du texte quand cachées. Sur hover, apparaissent à droite avec un
          léger dégradé qui fond le texte derrière. */}
      {canEdit && !editing && (
        <div
          className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-px"
          style={{
            // v11 : PAS de pastille / backdrop — créait une zone sombre qui
            // splittait visuellement la lane en deux couleurs sur hover.
            // Les boutons individuels ont leur propre background au hover
            // (cf. onMouseEnter sur chaque <button>) → lisibilité OK sans
            // assombrir toute la zone.
            position: 'absolute',
            top: '50%',
            right: 3,
            transform: 'translateY(-50%)',
            zIndex: 4,
          }}
        >
          {onMoveLeft && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onMoveLeft()
              }}
              className="p-0.5 rounded transition-colors"
              style={{ color: 'var(--txt-3)', background: 'transparent' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--bg-hov)'
                e.currentTarget.style.color = 'var(--txt)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
                e.currentTarget.style.color = 'var(--txt-3)'
              }}
              title="Déplacer à gauche"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
          )}
          {onMoveRight && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onMoveRight()
              }}
              className="p-0.5 rounded transition-colors"
              style={{ color: 'var(--txt-3)', background: 'transparent' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--bg-hov)'
                e.currentTarget.style.color = 'var(--txt)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
                e.currentTarget.style.color = 'var(--txt-3)'
              }}
              title="Déplacer à droite"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          )}
          {/* FEST-5.5.1 : suppression désormais ouverte à toutes les lanes,
              y compris Global. Si la lane contient des créneaux, le caller
              demande une 2e confirmation avant cascade-delete. */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onDelete?.(lane.id)
            }}
            className="p-0.5 rounded transition-colors"
            style={{ color: 'var(--txt-3)', background: 'transparent' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--red-bg)'
              e.currentTarget.style.color = 'var(--red)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent'
              e.currentTarget.style.color = 'var(--txt-3)'
            }}
            title="Supprimer cette lane"
          >
            <span style={{ fontSize: 13, lineHeight: 1 }}>×</span>
          </button>
        </div>
      )}
    </div>
  )
}

// ─── AddLaneMenu — choix de type lors de l'ajout d'une lane ────────────────
//
// FEST-2 : remplace le simple bouton "+ Lane" par un menu qui demande
// le type. Pour 'personne', affiche un sub-picker des membres du projet
// (filtrés : pas de doublon avec une lane perso existante).
//
// Esc pour fermer, click-outside aussi.

function AddLaneMenu({ membres = [], existingMembreIds = [], onClose, onAdd }) {
  const [picking, setPicking] = useState(false) // 'personne' sub-step
  const menuRef = useRef(null)

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose?.()
    }
    function onClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) onClose?.()
    }
    window.addEventListener('keydown', onKey)
    // Délai pour ne pas attraper le clic qui a ouvert le menu
    const t = setTimeout(() => {
      document.addEventListener('mousedown', onClickOutside)
    }, 0)
    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimeout(t)
      document.removeEventListener('mousedown', onClickOutside)
    }
  }, [onClose])

  const existingSet = new Set(existingMembreIds)
  const availableMembres = (membres || [])
    .filter((m) => !existingSet.has(m.id))
    .sort((a, b) => {
      const an = (a.contact?.nom || a.nom || '').toLowerCase()
      const bn = (b.contact?.nom || b.nom || '').toLowerCase()
      return an.localeCompare(bn, 'fr')
    })

  function addOfType(type, libelle) {
    onAdd?.({ type, libelle })
  }

  function addPersonne(membre) {
    const fullName =
      `${membre.contact?.prenom || membre.prenom || ''} ${membre.contact?.nom || membre.nom || ''}`.trim() ||
      'Cadreur'
    onAdd?.({ type: 'personne', membre_id: membre.id, libelle: fullName })
  }

  return (
    <div
      ref={menuRef}
      className="absolute right-0 top-full mt-1 rounded-md shadow-xl"
      style={{
        background: 'var(--bg-surf)',
        border: '1px solid var(--brd)',
        width: 260,
        zIndex: 50,
        padding: 4,
      }}
    >
      {!picking ? (
        <>
          <MenuItem
            icon={MapPin}
            colorHex="#7F77DD"
            title="Lieu / Scène"
            subtitle="Programmation par scène (festival)"
            onClick={() => addOfType('lieu', 'Scène')}
          />
          <MenuItem
            icon={Camera}
            colorHex="#378ADD"
            title="Cadreur"
            subtitle={
              availableMembres.length === 0
                ? 'Tous les membres déjà ajoutés'
                : `Choisir parmi ${availableMembres.length} membre${availableMembres.length > 1 ? 's' : ''}`
            }
            disabled={availableMembres.length === 0}
            onClick={() => setPicking(true)}
          />
          <MenuItem
            icon={Users}
            colorHex="#888780"
            title="Équipe"
            subtitle="Lane générique (mode live)"
            onClick={() => addOfType('equipe', null)}
          />
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setPicking(false)}
            className="w-full text-left text-[10px] uppercase tracking-widest font-semibold px-2 py-1 mb-1"
            style={{ color: 'var(--txt-3)' }}
          >
            ← Retour
          </button>
          <div style={{ maxHeight: 260, overflowY: 'auto' }}>
            {availableMembres.map((m) => {
              const prenom = m.contact?.prenom || m.prenom || ''
              const nom = m.contact?.nom || m.nom || ''
              const spec = m.specialite || m.contact?.specialite || ''
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => addPersonne(m)}
                  className="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded text-xs"
                  style={{
                    background: 'transparent',
                    color: 'var(--txt)',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hov)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  <Camera className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--txt-3)' }} />
                  <span className="flex-1 min-w-0 truncate">
                    <span style={{ fontWeight: 500 }}>{`${prenom} ${nom}`.trim()}</span>
                    {spec && (
                      <span className="ml-1 opacity-70 text-[10px]">· {spec}</span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

function MenuItem({ icon: Icon, colorHex, title, subtitle, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className="w-full text-left flex items-start gap-2 px-2 py-2 rounded transition-colors disabled:opacity-40"
      style={{
        background: 'transparent',
        color: 'var(--txt)',
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
      onMouseEnter={(e) => {
        if (!disabled) e.currentTarget.style.background = 'var(--bg-hov)'
      }}
      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
    >
      <div
        className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center"
        style={{ background: `${colorHex}1f` }}
      >
        <Icon className="w-3.5 h-3.5" style={{ color: colorHex }} />
      </div>
      <div className="flex-1 min-w-0">
        <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--txt)' }}>{title}</div>
        <div style={{ fontSize: 10, color: 'var(--txt-3)', marginTop: 1 }}>{subtitle}</div>
      </div>
    </button>
  )
}

// ─── AlignGuide — ligne horizontale d'alignement pendant drag/resize ─────
//
// Aide à aligner visuellement le bloc déplacé avec d'autres créneaux. Trait
// solide bleu accent (#3B82F6) sur toute la largeur de la grille, plus chip
// horaire à gauche dans la colonne temps. Rendu en absolute avec z-index 35
// (au-dessus des blocs, en-dessous du popover si présent). pointer-events
// none pour ne pas gêner le drag en cours.

function AlignGuide({ top, minutes, timeColWidth }) {
  const ACCENT = '#3B82F6'
  // Version discrète : trait dashed bleu avec opacity réduite + chip
  // semi-transparente. Reste lisible mais moins agressif que le now line.
  return (
    <div
      className="absolute pointer-events-none"
      style={{
        top,
        left: timeColWidth,
        right: 0,
        borderTop: `1px dashed ${ACCENT}`,
        opacity: 0.65,
        zIndex: 35,
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: -38,
          top: -7,
          background: `${ACCENT}cc`,
          color: '#FFFFFF',
          fontSize: 9,
          fontWeight: 500,
          padding: '0 4px',
          borderRadius: 3,
          letterSpacing: 0.2,
        }}
      >
        {formatMinHHMM(minutes)}
      </div>
    </div>
  )
}

// ─── CreneauBlock — rectangle cliquable ────────────────────────────────────

function CreneauBlock({
  creneau,
  top,
  height,
  membreInitiales,
  onClick,
  onContextMenu,
  isMultiLane,
  canEdit,
  onMouseDownDrag,
  isDragging,
  conflicts = [],
  isLinked = false,
  // Artiste que personne ne filme (cf. artisteCoverage.js) : simple repère
  // de lecture, jamais une alerte — tous les artistes n'ont pas à être
  // couverts.
  noCadreur = false,
  // Incohérence horaire vs créneau source (soft link). 'outside_*' = sévère
  // (rouge, créneau hors plage artiste), autres = warning (orange).
  sourceTimingIssue = null,
  laneType = null,
  // FEST-5.5.5 : largeur de la lane (utilisée pour rendu adaptatif)
  laneWidth = null,
  // Multi-colonnes : largeur explicite du bloc (couvre plusieurs lanes,
  // déborde de sa colonne d'ancrage) + badge « ⧉ N » si copies liées.
  spanWidth = null,
  spanBadge = null,
  // Types V2 : projectTypes (core + custom) pour résoudre les couleurs
  // des types personnalisés. Sans ça les types custom rendent en gris.
  projectTypes = null,
}) {
  const color = effectiveCouleurCreneau(creneau, projectTypes)
  const minH = 24
  const HANDLE_PX = 6 // zone de resize en haut/bas du bloc
  const isFait = creneau.statut === 'fait'
  const isEnCours = creneau.statut === 'en_cours'
  // FEST-5.2 : bloc d'indisponibilité (sommeil/repos cadreur). Rendu hachuré
  // gris, contenu allégé (juste "Indispo" + horaires), opacité réduite pour
  // s'effacer visuellement par rapport aux vrais créneaux artiste.
  const isIndispo = creneau.type === 'indispo'
  // FEST-5.4 : alerte / point d'attention.
  const showAlerte = hasAlerte(creneau)
  const alerteColor = showAlerte ? ALERTE_COLORS[creneau.alerte_niveau] : null
  const alerteIsImportant = creneau.alerte_niveau === 'important'

  // FEST-5.5.5 : rendu adaptatif selon la largeur de la lane.
  // Hugo (itération 2) : "Je veux VRAIMENT la priorité sur le texte +
  // horaires. La durée et les avatars sont moins utiles en vue étroite."
  //
  // Priorité descendante stricte :
  //   1. Titre (wrap multi-ligne si nécessaire)
  //   2. Horaires (jamais tronquées — passent en vertical si étroit)
  //   3. Lieu (sacrifiable dès narrow)
  //   4. Alerte (icône seule en very narrow)
  //   5. Badge durée + link icon (sacrifiables dès narrow)
  //   6. Avatars (sacrifiables dès narrow)
  //
  // 3 paliers de largeur :
  //  - WIDE   (>= 140px ou multi-lane) : layout complet (titre 1 ligne +
  //                                       horaires + lieu + badge + avatars)
  //  - NARROW (100-140px)               : titre wrap 2 lignes, horaires
  //                                       compactes "16:50–18:35", PAS de
  //                                       badge, PAS d'avatars, lieu caché
  //  - V_NARROW (< 100px)               : titre wrap jusqu'à 2 lignes,
  //                                       horaires VERTICALES (16:50/18:35),
  //                                       tout le reste caché (compteur "+N"
  //                                       pour les avatars)
  const isMulti = Boolean(isMultiLane)
  const effectiveWidth = isMulti
    ? 9999 // multi-lane couvre tout, comme wide
    : Number.isFinite(laneWidth)
    ? laneWidth
    : 130
  const isWide = effectiveWidth >= 140
  const isVeryNarrow = effectiveWidth < 100
  const isNarrow = !isVeryNarrow && !isWide

  // Combien de lignes max pour le titre (calculé selon height dispo).
  // En very-narrow (< 100), plafonne à 2 lignes même si height permet plus
  // (3+ lignes sur un seul mot = illisible). Si lane ULTRA-étroite (< 70px)
  // → 1 ligne + ellipsis (compromis lisible).
  const titleMaxLines = isWide
    ? 1
    : isVeryNarrow
    ? effectiveWidth < 70
      ? 1
      : height >= 50
      ? 2
      : 1
    : height >= 60
    ? 2
    : 1

  // FEST-5.5.5 v2 : la durée et le link icon disparaissent dès NARROW.
  // Le badge prenait ~50px sur la droite et faisait tronquer les horaires.
  const hideBadges = !isWide
  // Cacher le lieu dès narrow.
  const hideLieu = !isWide
  // Avatars : 0 en very-narrow et narrow (Hugo : "moins utiles en vue
  // étroite"). 4 en wide.
  const maxAvatars = isWide ? 4 : 0
  // Police titre réduite sous 110px.
  const titleFontSize = effectiveWidth >= 110 ? (height >= 60 ? 12 : 11) : 11
  const horairesFontSize = effectiveWidth >= 110 ? 10 : 9
  // Horaires verticales (sur 2 lignes) dès qu'on est en very-narrow.
  // Garantit la lisibilité totale.
  const horairesVertical = isVeryNarrow

  // Logique alerte (FEST-5.4) ajustée pour le mode étroit : si very narrow,
  // on n'a pas la place pour la ligne d'alerte → icône seule à côté du titre
  const showAlerteLine = showAlerte && height >= 52 && !isVeryNarrow
  const showAlerteIconOnly = showAlerte && !showAlerteLine
  // FEST-5.5.5 v3 : l'alerte peut wrap sur plusieurs lignes si la place le
  // permet (Hugo : "priorité par rapport aux avatars"). Estimation grossière
  // de la place dispo : 1 ligne = ~13px (fontSize 10 + line-height 1.3).
  // On a déjà consommé : title (16-30px selon wrap) + horaires (12-14px)
  // + paddings ~10px. Reste pour alerte + avatars.
  const alerteMaxLines = !showAlerteLine
    ? 1
    : height >= 100
    ? 3
    : height >= 75
    ? 2
    : 1

  // Phase D — conflit d'assignation : un même membre est dans 2+ créneaux
  // qui se chevauchent. On surligne ces blocs en rouge avec un tooltip
  // détaillé (membres en conflit + créneaux concernés).
  const hasConflict = Array.isArray(conflicts) && conflicts.length > 0
  // Dédupe les membres en conflit (un même membre peut apparaître plusieurs
  // fois si overlap multi-créneaux) et compose un tooltip lisible.
  const conflictTooltip = useMemo(() => {
    if (!hasConflict) return ''
    const byMembre = new Map()
    for (const { creneau: other, membre } of conflicts) {
      if (!byMembre.has(membre.id)) {
        const fn = `${membre.contact?.prenom || membre.prenom || ''} ${membre.contact?.nom || membre.nom || ''}`.trim() || '?'
        byMembre.set(membre.id, { fn, others: [] })
      }
      byMembre.get(membre.id).others.push(other)
    }
    const lines = []
    for (const { fn, others } of byMembre.values()) {
      const titres = others
        .map((o) => `${o.titre || '(sans titre)'} (${formatMinHHMM(o.heure_debut_min)}–${formatMinHHMM(o.heure_fin_min)})`)
        .join(', ')
      lines.push(`⚠ ${fn} : conflit avec ${titres}`)
    }
    return lines.join('\n')
  }, [hasConflict, conflicts])

  function handleMouseDown(e) {
    if (!canEdit || !onMouseDownDrag) return
    const rect = e.currentTarget.getBoundingClientRect()
    const y = e.clientY - rect.top
    let mode = 'move'
    if (y < HANDLE_PX) mode = 'resize-top'
    else if (y > rect.height - HANDLE_PX) mode = 'resize-bottom'
    onMouseDownDrag(e, creneau, mode)
  }

  function getCursor(e) {
    if (!canEdit) return 'pointer'
    const rect = e.currentTarget.getBoundingClientRect()
    const y = e.clientY - rect.top
    if (y < HANDLE_PX || y > rect.height - HANDLE_PX) return 'ns-resize'
    return 'grab'
  }

  return (
    <div
      onClick={(e) => {
        // Pendant un drag avec hasMoved, le mouseup reset dragState avant
        // que le click ne tire — donc on n'ouvre pas l'inspector. OK.
        e.stopPropagation()
        if (isDragging) return
        // POP-1 : extraire le DOMRect immédiatement et le passer au parent
        // (au plus près du DOM, avant tout pooling/release React event).
        const rect = e.currentTarget.getBoundingClientRect()
        onClick?.(creneau, rect)
      }}
      onContextMenu={onContextMenu}
      onMouseDown={handleMouseDown}
      onMouseMove={canEdit ? (e) => {
        e.currentTarget.style.cursor = getCursor(e)
      } : undefined}
      className={isEnCours && !isDragging ? 'absolute creneau-block-pulse' : 'absolute'}
      style={{
        top,
        left: 4,
        ...(spanWidth ? { width: spanWidth - 8 } : { right: 4 }),
        height: Math.max(minH, height - 2),
        // FEST-5.2 : indispo = pattern hachures gris diagonales 45° par-dessus
        // un fond gris sombre semi-transparent. Bordure gauche fine vs
        // bordure pleine pour les autres types.
        background: isIndispo
          ? 'repeating-linear-gradient(45deg, rgba(150,150,150,0.18) 0 4px, transparent 4px 8px), rgba(60,60,60,0.35)'
          : hexToBgFill(color),
        borderLeft: isIndispo
          ? '2px dashed rgba(160,160,160,0.55)'
          : `3px solid ${color}`,
        borderRadius: '0 6px 6px 0',
        padding: '4px 8px',
        cursor: canEdit ? 'grab' : 'pointer',
        overflow: 'hidden',
        pointerEvents: 'auto',
        // UX-2 : opacité réduite si annulé OU fait (mais reste lisible)
        opacity: isDragging
          ? 0.55
          : creneau.statut === 'annule'
          ? 0.4
          : isFait
          ? 0.7
          : isIndispo
          ? 0.85
          : 1,
        textDecoration: creneau.statut === 'annule' ? 'line-through' : 'none',
        // UX-2 : color pour la pulse animation (currentColor dans la keyframe)
        color: '#3B82F6',
        // Phase D — bordure rouge si conflit (override le boxShadow hover).
        // Bordure issue source = orange/rouge selon sévérité, dashed pour
        // distinguer du conflit (qui reste solid). Conflit prend la priorité
        // s'il y a les deux (cas plus grave).
        outline: isDragging
          ? `2px solid ${color}`
          : hasConflict
          ? '1.5px solid #E24B4A'
          : sourceTimingIssue
          ? `2px dashed ${
              sourceTimingIssueSeverity(sourceTimingIssue) === 'severe'
                ? '#DC2626'
                : '#F59E0B'
            }`
          : 'none',
        outlineOffset: isDragging ? 1 : 0,
        // Multi-colonnes : au-dessus des blocs mono des lanes couvertes.
        zIndex: isDragging ? 5 : spanWidth ? 3 : 'auto',
        userSelect: 'none',
        transition: isDragging ? 'none' : 'box-shadow 0.15s, opacity 0.15s',
        // UX-2 : shadow subtile pour profondeur
        boxShadow: isDragging ? 'none' : '0 1px 3px rgba(0,0,0,0.12)',
      }}
      onMouseEnter={(e) => {
        if (!isDragging && !hasConflict) e.currentTarget.style.boxShadow = '0 0 0 1px ' + color
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.boxShadow = 'none'
      }}
      aria-label={
        hasConflict
          ? `${creneau.titre} · ${formatMinHHMM(creneau.heure_debut_min)} – ${formatMinHHMM(creneau.heure_fin_min)}, ${conflictTooltip}`
          : `${creneau.titre} · ${formatMinHHMM(creneau.heure_debut_min)} – ${formatMinHHMM(creneau.heure_fin_min)}`
      }
    >
      {/* Artiste sans cadreur : fin liseré pointillé sur le bord droit.
          Volontairement sourd (gris translucide) — c'est un repère de
          lecture, pas une alerte : tous les artistes n'ont pas vocation à
          être filmés. Hors flux, donc sans effet sur le texte du bloc. */}
      {noCadreur && !isIndispo && (
        <span
          aria-hidden
          title="Aucun cadreur sur ce créneau"
          style={{
            position: 'absolute',
            top: 3,
            bottom: 3,
            right: 2,
            width: 2,
            borderRadius: 2,
            backgroundImage:
              'repeating-linear-gradient(to bottom, rgba(255,255,255,0.34) 0 3px, transparent 3px 6px)',
            pointerEvents: 'none',
            zIndex: 1,
          }}
        />
      )}

      {/* Multi-colonnes non contiguës : badge ⧉ N — indique que ce bloc a
          des copies liées dans d'autres colonnes (même créneau). */}
      {spanBadge && (
        <div
          title="Ce créneau couvre des colonnes non voisines : mêmes infos, copies synchronisées."
          style={{
            position: 'absolute',
            top: 3,
            right: 4,
            fontSize: 9,
            fontWeight: 700,
            padding: '0 4px',
            borderRadius: 4,
            background: 'rgba(0,0,0,0.35)',
            color: '#fff',
            pointerEvents: 'none',
            zIndex: 2,
          }}
        >
          {spanBadge}
        </div>
      )}
      {/* Mini-icône d'incohérence horaire (toujours visible, même sur
          les petits blocs). Icône Clock pour signaler "problème horaire"
          et distinguer des alertes (AlertTriangle). Le badge texte
          au-dessous prend le relais quand height >= 40 et mode large. */}
      {sourceTimingIssue && (height < 40 || hideBadges) && (
        <div
          title={`${SOURCE_TIMING_ISSUE_LABELS[sourceTimingIssue]} : ce créneau lié est hors plage du créneau source.`}
          style={{
            position: 'absolute',
            top: 3,
            right: 4,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 14,
            height: 14,
            borderRadius: '50%',
            background:
              sourceTimingIssueSeverity(sourceTimingIssue) === 'severe'
                ? '#DC2626'
                : '#F59E0B',
            color: '#FFFFFF',
            pointerEvents: 'none',
            boxShadow: '0 0 0 1.5px rgba(0,0,0,0.25)',
          }}
        >
          <Clock size={9} strokeWidth={3} />
        </div>
      )}

      {/* Top-right : badge durée + indicateur lié (UX-2). FEST-5.5.5 :
          caché en mode étroit (< 80px) pour laisser la place au titre. */}
      {height >= 40 && !hideBadges && (
        <div
          style={{
            position: 'absolute',
            top: 4,
            right: 6,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            pointerEvents: 'none',
            color: hexToTextColor(color),
            opacity: 0.75,
          }}
        >
          {isLinked && <LinkIcon size={10} />}
          {/* Badge incohérence horaire vs source. Icône Clock pour
              différencier des alertes (AlertTriangle). */}
          {sourceTimingIssue && (
            <span
              title={`${SOURCE_TIMING_ISSUE_LABELS[sourceTimingIssue]} : ce créneau lié ne tient pas dans les horaires du créneau source.`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 2,
                fontSize: 9,
                fontWeight: 700,
                padding: '1px 5px',
                borderRadius: 3,
                background:
                  sourceTimingIssueSeverity(sourceTimingIssue) === 'severe'
                    ? '#DC2626'
                    : '#F59E0B',
                color: '#FFFFFF',
                opacity: 1,
              }}
            >
              <Clock size={9} strokeWidth={3} />
              {SOURCE_TIMING_ISSUE_LABELS[sourceTimingIssue]}
            </span>
          )}
          <span
            style={{
              fontSize: 9,
              fontWeight: 500,
              padding: '1px 4px',
              borderRadius: 3,
              background: 'rgba(0,0,0,0.15)',
            }}
          >
            {formatDureeShort(creneau.heure_fin_min - creneau.heure_debut_min)}
          </span>
        </div>
      )}

      {/* Bottom-right : check vert si Fait (UX-2) */}
      {creneau.statut === 'fait' && height >= 40 && (
        <div
          style={{
            position: 'absolute',
            bottom: 4,
            right: 6,
            width: 14,
            height: 14,
            borderRadius: '50%',
            background: '#22C55E',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <Check size={10} style={{ color: 'white' }} strokeWidth={3} />
        </div>
      )}

      {/* Titre — gras, taille + wrap adaptatifs (FEST-5.5.5).
          Wrap multi-ligne via -webkit-line-clamp (compat tous browsers
          modernes), tronqué proprement avec "…" à la fin de la dernière
          ligne autorisée. */}
      <div
        style={{
          fontSize: titleFontSize,
          fontWeight: 600,
          color: hexToTextColor(color),
          lineHeight: 1.2,
          // Mode 1 ligne : nowrap + ellipsis classique.
          // Mode multi-ligne : line-clamp avec wrap aux espaces D'ABORD,
          //  casse de mot uniquement en dernier recours (overflowWrap au
          //  lieu de wordBreak agressif qui casse caractère par caractère).
          ...(titleMaxLines === 1
            ? {
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }
            : {
                display: '-webkit-box',
                WebkitLineClamp: titleMaxLines,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                wordBreak: 'normal',
                overflowWrap: 'break-word',
              }),
          paddingRight: height >= 40 && !hideBadges ? 50 : 0,
        }}
      >
        {isMultiLane && (
          <span style={{ marginRight: 4, opacity: 0.6 }}>↔</span>
        )}
        {hasConflict && (
          <AlertTriangle
            className="inline-block"
            style={{
              width: 11,
              height: 11,
              marginRight: 4,
              color: '#E24B4A',
              verticalAlign: '-1px',
            }}
          />
        )}
        {/* FEST-5.4 : icône alerte inline pour les petits blocs où le bandeau
            ne tient pas. Tooltip = texte de l'alerte. */}
        {showAlerteIconOnly && (
          alerteIsImportant ? (
            <AlertTriangle
              className="inline-block"
              title={creneau.alerte_text}
              style={{
                width: 11,
                height: 11,
                marginRight: 4,
                color: alerteColor,
                verticalAlign: '-1px',
              }}
            />
          ) : (
            <InfoIcon
              className="inline-block"
              title={creneau.alerte_text}
              style={{
                width: 11,
                height: 11,
                marginRight: 4,
                color: alerteColor,
                verticalAlign: '-1px',
              }}
            />
          )
        )}
        {creneau.titre || '(sans titre)'}
      </div>

      {/* Horaires + lieu (visible si height >= 36).
          FEST-5.5.5 : adaptatif.
          - WIDE   : "16:50 – 18:35 · Lieu" (1 ligne, format actuel)
          - NARROW : "16:50–18:35" (compact, lieu caché)
          - V_NARROW : "16:50" / "18:35" sur 2 lignes verticales */}
      {height >= 36 && (
        horairesVertical ? (
          <div
            style={{
              fontSize: horairesFontSize,
              color: hexToTextColor(color),
              opacity: 0.65,
              marginTop: 1,
              lineHeight: 1.15,
            }}
          >
            <div>{formatMinHHMM(creneau.heure_debut_min)}</div>
            <div>{formatMinHHMM(creneau.heure_fin_min)}</div>
          </div>
        ) : (
          <div
            style={{
              fontSize: horairesFontSize,
              color: hexToTextColor(color),
              opacity: 0.65,
              marginTop: 1,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              paddingRight: height >= 40 && !hideBadges ? 50 : 0,
            }}
          >
            {/* En mode NARROW : sans espace autour du tiret pour gagner de la place */}
            {isNarrow
              ? `${formatMinHHMM(creneau.heure_debut_min)}–${formatMinHHMM(creneau.heure_fin_min)}`
              : `${formatMinHHMM(creneau.heure_debut_min)} – ${formatMinHHMM(creneau.heure_fin_min)}`}
            {!hideLieu && creneau.lieu_text && <> · {creneau.lieu_text}</>}
          </div>
        )
      )}

      {/* FEST-5.4 + FEST-5.5.5 v3 : Ligne alerte APRÈS horaires — texte
          coloré seul, sans background. Wrap multi-ligne (jusqu'à 3) si la
          hauteur du bloc le permet. Priorité visuelle sur les avatars
          (Hugo). Tooltip = texte complet. */}
      {showAlerteLine && (
        <div
          title={creneau.alerte_text}
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 4,
            fontSize: 10,
            fontWeight: 500,
            color: alerteColor,
            marginTop: 2,
            overflow: 'hidden',
            pointerEvents: 'none',
            paddingRight: height >= 40 && !hideBadges ? 50 : 0,
          }}
        >
          {alerteIsImportant ? (
            <AlertTriangle
              size={10}
              style={{ flexShrink: 0, marginTop: 1 }}
            />
          ) : (
            <InfoIcon size={10} style={{ flexShrink: 0, marginTop: 1 }} />
          )}
          <span
            style={{
              flex: 1,
              minWidth: 0,
              lineHeight: 1.3,
              // Wrap multi-ligne via -webkit-line-clamp
              display: '-webkit-box',
              WebkitLineClamp: alerteMaxLines,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              wordBreak: 'normal',
              overflowWrap: 'break-word',
            }}
          >
            {creneau.alerte_text}
          </span>
        </div>
      )}

      {/* Avatars équipe (visible si height >= 60). Couleur déterministe par
          membre (PRES-1 colorFromUserId) → identification visuelle stable.
          FEST-3.2 raffinement Hugo : ne PAS afficher les avatars sur les
          blocs des lanes de type 'personne' (cadreur) → l'info est
          redondante (le bloc est déjà dans la lane du cadreur, on sait
          qu'il est attitré).
          FEST-5.5.5 : maxAvatars adaptatif selon la largeur (0 si very
          narrow, 2 si narrow, 4 si wide). Si maxAvatars=0 mais des
          membres existent → affiche juste un compteur compact "+N". */}
      {height >= 60 &&
        creneau.member_ids &&
        creneau.member_ids.length > 0 &&
        laneType !== 'personne' &&
        (maxAvatars > 0 ? (
        <div className="flex gap-0 mt-1.5" style={{ pointerEvents: 'none' }}>
          {creneau.member_ids.slice(0, maxAvatars).map((mid, idx) => {
            const m = membreInitiales.get(mid)
            const avatarColor = colorFromUserId(mid)
            return (
              <div
                key={mid}
                aria-label={m?.fullName || ''}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  background: avatarColor,
                  color: 'white',
                  fontSize: 9,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '1.5px solid ' + hexToBgFill(color),
                  marginLeft: idx === 0 ? 0 : -5,
                }}
              >
                {m?.initiales || '?'}
              </div>
            )
          })}
          {creneau.member_ids.length > maxAvatars && (
            <div
              style={{
                width: 20,
                height: 20,
                borderRadius: '50%',
                background: 'rgba(0,0,0,0.35)',
                color: 'white',
                fontSize: 9,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1.5px solid ' + hexToBgFill(color),
                marginLeft: -5,
              }}
            >
              +{creneau.member_ids.length - maxAvatars}
            </div>
          )}
        </div>
        ) : (
          /* FEST-5.5.5 : mode very narrow → juste un compteur +N à la place
             des avatars individuels (qui ne tiennent pas). */
          <div
            className="mt-1.5"
            style={{
              fontSize: 9,
              fontWeight: 600,
              color: hexToTextColor(color),
              opacity: 0.75,
              pointerEvents: 'none',
            }}
          >
            +{creneau.member_ids.length}
          </div>
        ))}
    </div>
  )
}

// ─── Helpers UI ────────────────────────────────────────────────────────────

// UX-2 : format court de durée pour le badge en haut-droite du bloc.
//   < 60min → "30min" / "45min"
//   exactement 60 → "1h"
//   minutes en plus → "1h45" (pas d'espace)
function formatDureeShort(min) {
  if (typeof min !== 'number' || min <= 0) return ''
  const h = Math.floor(min / 60)
  const m = Math.floor(min % 60)
  if (h === 0) return `${m}min`
  if (m === 0) return `${h}h`
  return `${h}h${String(m).padStart(2, '0')}`
}

// ─── Helpers couleur ────────────────────────────────────────────────────────

function hexToRgb(hex) {
  const clean = (hex || '').replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(clean)) return [136, 135, 128]
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function hexToBgFill(hex) {
  const [r, g, b] = hexToRgb(hex)
  // FIX V0 : 0.18 (au lieu de 0.12) pour mieux ressortir sur dark mode.
  // Sur fond très foncé, 0.12 était presque invisible.
  return `rgba(${r}, ${g}, ${b}, 0.18)`
}

function hexToTextColor(hex) {
  // Texte = couleur saturée du type, pleine opacité (lisible sur fond pâle)
  return hex
}
