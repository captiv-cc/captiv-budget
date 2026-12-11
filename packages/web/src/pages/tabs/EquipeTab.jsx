/**
 * Onglet CREW v6
 * - canSeeFinance    : vente HT, coût estimé, salaire brut (intermittents)
 * - canSeeCrewBudget : budget convenu (coordinateur inclus)
 * - Dropdown portal avec détection haut/bas (no clipping)
 * - Salaire brut intermittent visible avec label "→ MovinMotion"
 * - Lien direct vers la ligne de devis correspondante
 */
import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useProjectPermissions } from '../../hooks/useProjectPermissions'
import { OUTILS, ACTIONS } from '../../lib/permissions'
import { notify } from '../../lib/notify'
import { calcLine, fmtEur, CATS_HUMAINS, REGIMES_SALARIES } from '../../lib/cotisations'
import { getBlocInfo } from '../../lib/blocs'
import { useProjet } from '../ProjetLayout'
import TechListView from '../../features/equipe/TechListView'
import LotFilter from '../../features/equipe/components/LotFilter'
import PresenceAvatars from '../../features/equipe/components/PresenceAvatars'
import { useEquipePresence } from '../../hooks/useEquipePresence'

// Palette partagée avec BudgetReelTab / FacturesTab pour les badges de lot
const LOT_PALETTE = [
  '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6',
  '#ec4899', '#06b6d4', '#f97316', '#14b8a6',
]
function lotColor(lotId, orderedLots) {
  const idx = orderedLots.findIndex((l) => l.id === lotId)
  return LOT_PALETTE[((idx >= 0 ? idx : 0) + LOT_PALETTE.length) % LOT_PALETTE.length]
}
import {
  Users,
  Trash2,
  Phone,
  Mail,
  Search,
  X,
  Link2,
  Save,
  Download,
  Check,
  AlertCircle,
  ChevronDown,
  Edit2,
  ExternalLink,
} from 'lucide-react'

// ─── Statuts — clés = valeurs exactes en DB (pas de contrainte violation) ────
const STEPS = [
  { key: 'non_applicable', label: 'À attribuer', color: 'var(--txt-3)', bg: 'var(--bg-elev)' },
  { key: 'a_integrer', label: 'Recherche', color: 'var(--blue)', bg: 'rgba(0,122,255,.12)' },
  { key: 'integre', label: 'Contacté', color: 'var(--purple)', bg: 'rgba(156,95,253,.12)' },
  { key: 'contrat_signe', label: 'Validé', color: 'var(--green)', bg: 'rgba(0,200,117,.12)' },
  { key: 'paie_terminee', label: 'Réglé', color: 'var(--amber)', bg: 'rgba(255,174,0,.12)' },
]

// Clés compatibles DB (paie_en_cours → même step que contrat_signe)
function getStep(key) {
  if (key === 'paie_en_cours') key = 'contrat_signe'
  return STEPS.find((s) => s.key === key) || STEPS[0]
}

// Cascade m → m.contact pour le prénom/nom : quand le membre est lié à un
// contact d'annuaire, ses propres prenom/nom côté projet_membres sont NULL
// (le canonique vit sur contacts). Sans cette cascade, l'OrphansBlock
// affichait "—" pour tous les membres rattachés à un contact (cf. fix
// 2026-05-07 — pareil pattern que SHARE-NAME-CASCADE côté RPC).
// NAME-PRIORITY-FIX (2026-05-13) : contact lié prioritaire (live, à jour si la
// BDD a été corrigée), fallback sur m.prenom pour les hors-annuaire. Pattern
// aligné sur crew.js#fullNameFromPersona. Avant : la priorité inverse faisait
// que les corrections sur le contact ne se propageaient pas en équipe.
function fullName(m) {
  const prenom = m?.contact?.prenom || m?.prenom || ''
  const nom = m?.contact?.nom || m?.nom || ''
  return `${prenom} ${nom}`.trim() || '—'
}
function initials(m) {
  const prenom = m?.contact?.prenom || m?.prenom || ''
  const nom = m?.contact?.nom || m?.nom || ''
  return ((prenom[0] || '') + (nom[0] || '')).toUpperCase() || '?'
}

function regimeStyle(regime) {
  if (!regime)
    return { bg: 'var(--bg-elev)', color: 'var(--txt-3)', border: '1px solid var(--brd-sub)' }
  const r = regime.toLowerCase()
  if (r.includes('intermittent'))
    return {
      bg: 'rgba(156,95,253,.14)',
      color: 'var(--purple)',
      border: '1px solid rgba(156,95,253,.3)',
    }
  if (r === 'interne')
    return {
      bg: 'rgba(0,122,255,.12)',
      color: 'var(--blue)',
      border: '1px solid rgba(0,122,255,.28)',
    }
  if (r.includes('salarié'))
    return {
      bg: 'rgba(255,174,0,.12)',
      color: 'var(--amber)',
      border: '1px solid rgba(255,174,0,.28)',
    }
  if (r.includes('micro') || r.includes('auto-entrepreneur'))
    return {
      bg: 'rgba(255,59,48,.09)',
      color: 'var(--red)',
      border: '1px solid rgba(255,59,48,.22)',
    }
  // Externe (défaut)
  return {
    bg: 'rgba(0,200,117,.1)',
    color: 'var(--green)',
    border: '1px solid rgba(0,200,117,.28)',
  }
}

// ─── Composant principal ──────────────────────────────────────────────────────
export default function EquipeTab() {
  const { project, projectId, lots, refDevisByLot } = useProjet()
  const { canSeeFinance, canSeeCrewBudget, org, isInternal } = useAuth()

  // ── EQUIPE-PERM (2026-05) — Permissions par projet ────────────────────────
  // Capabilities dérivées :
  //   canReadEquipe        : tout le monde qui a au moins read sur OUTILS.EQUIPE
  //   canEditEquipe        : edit sur OUTILS.EQUIPE — pilote tout le mode
  //                          édition (Crew list + add/remove/share/etc.)
  //   canSeeAttribution    : Attribution n'est visible qu'en mode edit
  //                          (en mode "vue prestataire" → cachée)
  //   canEditAnnuaire      : modifier les fiches contacts (table contacts)
  //                          → réservé aux rôles internes uniquement
  //   canDeleteEquipeMember: supprimer une attribution (projet_membres)
  //                          → réservé aux rôles internes (un prestataire
  //                          en canEdit ne peut PAS supprimer)
  //   canShareEquipeWeb    : créer / configurer des liens de partage public
  //                          → autorisé dès que canEditEquipe (admin + cp +
  //                          coord + prestataire en canEdit)
  const { can: canProject } = useProjectPermissions(projectId)
  const canEditEquipe = canProject(OUTILS.EQUIPE, ACTIONS.EDIT)
  const canSeeAttribution = canEditEquipe
  const canEditAnnuaire = isInternal
  const canDeleteEquipeMember = isInternal
  const canShareEquipeWeb = canEditEquipe

  // ── Présence collaborative (EQUIPE-RT-PRESENCE) ──────────────────────────
  // Channel Realtime Presence scopé au projet : qui est sur la page +
  // qui édite quelle row. Affiché dans le header (avatars) + soft lock
  // visuel sur les AttributionRow de la Crew list.
  const {
    othersOnPage,
    othersEditingByRow,
    setMyEditingRowId,
  } = useEquipePresence(projectId)

  // ── Multi-lot (Chantier 6) ────────────────────────────────────────────────
  const lotsWithRef = useMemo(
    () => (lots || []).filter((l) => !l.archived && refDevisByLot?.[l.id]),
    [lots, refDevisByLot],
  )
  const isMultiLot = lotsWithRef.length > 1
  const refDevisIds = useMemo(
    () => lotsWithRef.map((l) => refDevisByLot[l.id].id),
    [lotsWithRef, refDevisByLot],
  )
  // devisId → lotId
  const lotIdByDevisId = useMemo(() => {
    const map = {}
    for (const lot of lotsWithRef) map[refDevisByLot[lot.id].id] = lot.id
    return map
  }, [lotsWithRef, refDevisByLot])
  // lotId → { title, color } pour les badges
  const lotInfoMap = useMemo(() => {
    const map = {}
    for (const lot of lotsWithRef) {
      map[lot.id] = { title: lot.title, color: lotColor(lot.id, lotsWithRef) }
    }
    return map
  }, [lotsWithRef])

  const [crewLines, setCrewLines] = useState([])
  const [membres, setMembres] = useState([])
  const [catMap, setCatMap] = useState({}) // category_id → blocInfo
  // Note : le mapping category_id → devis_id n'est plus nécessaire, on passe par lineLotMap
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState(null)
  // ── Onglets équipe ─────────────────────────────────────────────────────
  // 3 modes : techlist (vue terrain) / attribution (vue par poste de devis)
  // / finances (vue par personne avec totaux financiers, gated canSeeCrewBudget).
  // EQUIPE-PERM : un prestataire en mode "vue" n'a accès QU'à la techlist —
  // les onglets Attribution + Finances sont masqués (cf. canSeeAttribution +
  // canSeeCrewBudget). Si l'utilisateur retombe sur un tab qu'il ne peut
  // plus voir (ex: ses droits ont changé), on le ramène sur 'techlist'.
  const [activeTab, setActiveTab] = useState('techlist') // 'techlist' | 'attribution' | 'finances'
  useEffect(() => {
    if (activeTab === 'attribution' && !canSeeAttribution) setActiveTab('techlist')
    if (activeTab === 'finances' && !canSeeCrewBudget) setActiveTab('techlist')
  }, [activeTab, canSeeAttribution, canSeeCrewBudget])

  // ── Persistance du collapse des lots (localStorage, par projet) ───────────
  const lotCollapseKey = `equipeTab.collapsedLots.${projectId || 'noproj'}`
  const [lotCollapsed, setLotCollapsed] = useState(() => {
    try {
      const raw =
        typeof window !== 'undefined' ? window.localStorage.getItem(lotCollapseKey) : null
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })
  useEffect(() => {
    try {
      window.localStorage.setItem(lotCollapseKey, JSON.stringify(lotCollapsed))
    } catch {
      /* ignore */
    }
  }, [lotCollapsed, lotCollapseKey])
  const toggleLotCollapsed = (lotId) =>
    setLotCollapsed((p) => ({ ...p, [lotId]: !p[lotId] }))

  // ── P3 — Filtre par lot partagé entre les 3 vues (localStorage / projet) ──
  const lotFilterKey = `equipe.lotFilter.${projectId || 'noproj'}`
  const [selectedLotId, setSelectedLotId] = useState(() => {
    try {
      const raw =
        typeof window !== 'undefined' ? window.localStorage.getItem(lotFilterKey) : null
      // null = "Tous" ; on stocke '' pour distinguer "Tous explicite" d'un
      // localStorage absent (valeur initiale). Au reload on retombe sur null.
      if (!raw || raw === '__all__') return null
      return raw
    } catch {
      return null
    }
  })
  // Reset le filtre quand on change de projet (sécurité — au cas où le
  // localStorage du projet précédent contient un lotId qui n'existe pas ici).
  useEffect(() => {
    setSelectedLotId((cur) => {
      if (!cur) return null
      // Si le lot stocké n'existe plus dans ce projet, on retombe sur "Tous".
      if (!lotsWithRef.some((l) => l.id === cur)) return null
      return cur
    })
  }, [projectId, lotsWithRef])
  useEffect(() => {
    try {
      window.localStorage.setItem(lotFilterKey, selectedLotId || '__all__')
    } catch {
      /* ignore */
    }
  }, [selectedLotId, lotFilterKey])

  const load = useCallback(async () => {
    if (!projectId) {
      setCrewLines([])
      setMembres([])
      setCatMap({})
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      // EQUIPE-PERM : on charge TOUJOURS projet_membres, indépendamment de
      // l'accès aux devis. Un prestataire peut ne pas voir les devis (RLS)
      // mais doit pouvoir consulter / contribuer à l'équipe. Si refDevisIds
      // est vide → on saute le fetch lignes/catégories (qui retournerait
      // [] de toute façon) et on n'affiche pas la vue Attribution.
      const promises = [
        supabase
          .from('projet_membres')
          .select(
            '*, contact:contacts(nom, prenom, email, telephone, specialite, tarif_jour_ref, user_id)',
          )
          .eq('project_id', projectId)
          .order('created_at'),
      ]
      if (refDevisIds.length > 0) {
        promises.push(
          supabase
            .from('devis_lines')
            .select('*')
            .in('devis_id', refDevisIds)
            .order('sort_order'),
          supabase
            .from('devis_categories')
            .select('id, name, devis_id')
            .in('devis_id', refDevisIds),
        )
      }
      const results = await Promise.all(promises)
      const memsRes = results[0]
      const linesRes = results[1] || { data: [] }
      const catsRes = results[2] || { data: [] }

      const crew = (linesRes.data || []).filter(
        (l) => l.is_crew === true || CATS_HUMAINS.includes(l.regime),
      )
      setCrewLines(crew)
      setMembres(memsRes.data || [])
      const map = {}
      for (const cat of catsRes.data || []) {
        map[cat.id] = getBlocInfo(cat.name)
      }
      setCatMap(map)
    } finally {
      setLoading(false)
    }
  }, [projectId, refDevisIds])

  useEffect(() => {
    if (projectId) load()
  }, [projectId, load])

  // ── Maps dérivées ─────────────────────────────────────────────────────────
  // lineId → lotId (via line.devis_id → lotIdByDevisId)
  const lineLotMap = useMemo(() => {
    const map = {}
    for (const l of crewLines) {
      const lotId = lotIdByDevisId[l.devis_id]
      if (lotId) map[l.id] = lotId
    }
    return map
  }, [crewLines, lotIdByDevisId])

  // Crew lines groupées par lot
  const crewLinesByLot = useMemo(() => {
    const map = {}
    for (const l of crewLines) {
      const lotId = lotIdByDevisId[l.devis_id]
      if (!lotId) continue
      if (!map[lotId]) map[lotId] = []
      map[lotId].push(l)
    }
    return map
  }, [crewLines, lotIdByDevisId])

  // ── P3 — Couleurs partagées + counters pour LotFilter ─────────────────────
  const lotColorMap = useMemo(() => {
    const map = {}
    for (const lot of lotsWithRef) map[lot.id] = lotColor(lot.id, lotsWithRef)
    return map
  }, [lotsWithRef])

  // Counters affichés sur les chips du filtre.
  // On compte les ATTRIBUTIONS PRINCIPALES (parent_membre_id IS NULL) car
  // c'est cohérent avec les rows visibles en Tech list, et ça reflète bien
  // la "taille" du lot vue par l'utilisateur.
  // - __all__ = total des principales (avec ad-hoc)
  // - [lotId] = principales dont la ligne de devis appartient au lot,
  //   OU rows ad-hoc avec lot_id direct (EQUIPE-P4.4)
  const lotCounters = useMemo(() => {
    const map = { __all__: 0 }
    for (const lot of lotsWithRef) map[lot.id] = 0
    for (const m of membres) {
      if (m.parent_membre_id) continue // on ignore les rattachées
      map.__all__ += 1
      // Priorité : devis_line → lineLotMap, sinon lot_id direct (ad-hoc)
      let lotId = null
      if (m.devis_line_id) {
        lotId = lineLotMap[m.devis_line_id]
      } else if (m.lot_id) {
        lotId = m.lot_id
      }
      if (lotId && map[lotId] != null) map[lotId] += 1
    }
    return map
  }, [membres, lotsWithRef, lineLotMap])

  // ── P3 — Membres / crewLines filtrés (Option A : strict) ──────────────────
  // - selectedLotId null → tout (ad-hoc inclus)
  // - selectedLotId set → uniquement ce qui est rattaché à ce lot
  //   (les attributions ad-hoc et les lignes des autres lots disparaissent)
  const filteredCrewLines = useMemo(() => {
    if (!selectedLotId) return crewLines
    return crewLines.filter((l) => lotIdByDevisId[l.devis_id] === selectedLotId)
  }, [crewLines, selectedLotId, lotIdByDevisId])
  const filteredMembres = useMemo(() => {
    if (!selectedLotId) return membres
    return membres.filter(
      (m) => m.devis_line_id && lineLotMap[m.devis_line_id] === selectedLotId,
    )
  }, [membres, selectedLotId, lineLotMap])

  function showToast(text, ok = true) {
    setToast({ text, ok })
    setTimeout(() => setToast(null), 2500)
  }

  function getMembre(line) {
    return (
      membres.find((m) => m.devis_line_id === line.id) ||
      membres.find(
        (m) =>
          !m.devis_line_id && m.specialite?.toLowerCase() === (line.produit || '').toLowerCase(),
      )
    )
  }

  // ── CRUD ──────────────────────────────────────────────────────────────────
  async function addMembre(line, contactOrData) {
    const payload = {
      project_id: projectId,
      devis_line_id: line.id,
      movinmotion_statut: 'a_integrer', // = "Recherche" dans l'affichage
      specialite: line.produit || '',
      regime: line.regime || 'Externe',
    }
    if (contactOrData?.id && contactOrData?.org_id !== undefined) {
      Object.assign(payload, {
        contact_id: contactOrData.id,
        nom: contactOrData.nom,
        prenom: contactOrData.prenom,
        email: contactOrData.email,
        telephone: contactOrData.telephone,
        tarif_jour: contactOrData.tarif_jour_ref,
        regime: contactOrData.regime || line.regime || 'Externe',
      })
    } else {
      Object.assign(payload, {
        nom: contactOrData.nom,
        prenom: contactOrData.prenom,
        regime: contactOrData.regime || line.regime || 'Externe',
      })
    }
    const { data, error } = await supabase
      .from('projet_membres')
      .insert(payload)
      .select(
        '*, contact:contacts(nom, prenom, email, telephone, specialite, tarif_jour_ref, user_id)',
      )
      .single()
    if (!error && data) {
      setMembres((p) => [...p, data])
      showToast(`${fullName(data)} attribué·e`)
    }
  }

  async function updateMembre(id, fields) {
    // EQUIPE-AUDIT-FIX-A : optimistic + rollback + notify.error si échec.
    // Avant : pas d'await ni try/catch → toast "Enregistré" même en cas
    // d'échec réseau, état UI désynchronisé persistant.
    const snapshot = membres
    setMembres((p) => p.map((m) => (m.id === id ? { ...m, ...fields } : m)))
    const { error } = await supabase.from('projet_membres').update(fields).eq('id', id)
    if (error) {
      setMembres(snapshot)
      notify.error("Échec d'enregistrement : " + error.message)
      return
    }
    showToast('Enregistré')
  }

  async function removeMembre(id) {
    if (!confirm('Désattribuer cette personne du poste ?')) return
    // EQUIPE-AUDIT-FIX-A : optimistic + rollback + notify.error si échec.
    const snapshot = membres
    setMembres((p) => p.filter((m) => m.id !== id))
    const { error } = await supabase.from('projet_membres').delete().eq('id', id)
    if (error) {
      setMembres(snapshot)
      notify.error('Échec de suppression : ' + error.message)
      return
    }
    showToast('Retiré', false)
  }

  async function saveToBDD(membre) {
    if (!org?.id) return
    const { data: ct, error } = await supabase
      .from('contacts')
      .insert({
        org_id: org.id,
        nom: membre.nom,
        prenom: membre.prenom,
        email: membre.email || null,
        telephone: membre.telephone || null,
        regime: membre.regime || 'Externe',
        specialite: membre.specialite || null,
        tarif_jour_ref: membre.tarif_jour || null,
        actif: true,
      })
      .select()
      .single()
    if (error) {
      notify.error('Erreur : ' + error.message)
      return
    }
    await updateMembre(membre.id, { contact_id: ct.id })
    showToast(`${fullName(membre)} sauvegardé dans la BDD Crew`)
  }

  // ── Stats ─────────────────────────────────────────────────────────────────
  // Calculées sur les données FILTRÉES par lot pour rester cohérentes avec
  // l'affichage des cards en dessous (vue Attribution).
  const _totalVente = filteredCrewLines.reduce((s, l) => s + (calcLine(l).prixVenteHT || 0), 0)
  const _totalCout = filteredCrewLines.reduce((s, l) => s + (calcLine(l).coutCharge || 0), 0)
  const nbAttribues = filteredCrewLines.filter((l) => getMembre(l)).length
  const nbValides = filteredMembres.filter((m) =>
    ['contrat_signe', 'paie_en_cours', 'paie_terminee'].includes(m.movinmotion_statut),
  ).length
  // Stats globales (pour le header de la page — toujours sur le périmètre
  // complet, le filtre n'a pas à les masquer).
  const nbAttribuesTotal = crewLines.filter((l) => getMembre(l)).length
  const nbValidesTotal = membres.filter((m) =>
    ['contrat_signe', 'paie_en_cours', 'paie_terminee'].includes(m.movinmotion_statut),
  ).length

  // ── Export CSV ────────────────────────────────────────────────────────────
  function exportCSV() {
    const rows = crewLines.map((line) => {
      const m = getMembre(line)
      const calc = calcLine(line)
      const step = m ? getStep(m.movinmotion_statut) : STEPS[0]
      const isIntermittent = REGIMES_SALARIES.includes(line.regime)
      const bloc = catMap[line.category_id]?.label || ''
      const lotId = lineLotMap[line.id]
      const lotTitle = lotId ? lotInfoMap[lotId]?.title || '' : ''
      return [
        lotTitle,
        bloc,
        line.produit || '',
        line.regime || '',
        canSeeFinance ? fmtEur(calc.prixVenteHT) : '',
        canSeeFinance && isIntermittent ? fmtEur(calc.coutReelHT) : '',
        canSeeFinance ? fmtEur(calc.coutCharge) : '',
        canSeeCrewBudget && m?.budget_convenu != null ? fmtEur(m.budget_convenu) : '',
        m ? fullName(m) : '',
        m?.email || '',
        m?.telephone || '',
        step.label,
      ]
    })
    const headers = [
      'Lot',
      'Bloc',
      'Poste',
      'Régime',
      'Vente HT',
      'Salaire brut',
      'Coût chargé',
      'Budget convenu',
      'Nom',
      'Email',
      'Téléphone',
      'Statut',
    ]
    const csv = [headers, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n')
    // EQUIPE-AUDIT-FIX-H : Blob + URL.createObjectURL au lieu de
    // `data:text/csv;...` — Chrome bloque silencieusement les data: URLs
    // au-delà de ~2 MB. Pour un projet avec beaucoup de membres ça pouvait
    // produire un download invisible. Le BOM U+FEFF en tête garantit
    // qu'Excel ouvre l'UTF-8 sans casser les accents.
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `crew-${project?.name || 'projet'}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  if (loading)
    return (
      <div className="flex items-center justify-center p-16">
        <div
          className="w-6 h-6 border-2 border-t-transparent rounded-full animate-spin"
          style={{ borderColor: 'var(--blue)', borderTopColor: 'transparent' }}
        />
      </div>
    )

  // EQUIPE-PERM : empty state affiché UNIQUEMENT quand il n'y a vraiment
  // rien — ni lots visibles, ni membres déjà ajoutés. Avant ce fix, dès
  // qu'un user (typiquement prestataire avec RLS limitée) ne voyait pas
  // les devis, on bloquait toute la page sur cet écran "Aucun devis"
  // alors qu'il pouvait avoir des projet_membres parfaitement visibles.
  if (lotsWithRef.length === 0 && membres.length === 0)
    return (
      <div className="flex items-center justify-center p-16">
        <div className="text-center">
          <AlertCircle
            className="w-10 h-10 mx-auto mb-3"
            style={{ color: 'var(--txt-3)', opacity: 0.4 }}
          />
          <p className="font-semibold text-sm" style={{ color: 'var(--txt-3)' }}>
            Aucun devis de référence
          </p>
          <p className="text-xs mt-1" style={{ color: 'var(--txt-3)', opacity: 0.7 }}>
            Créez au moins un lot avec un devis accepté pour composer l&apos;équipe
          </p>
        </div>
      </div>
    )

  return (
    <div className="flex flex-col min-h-full">
      {/* ── Header full-width avec border-bottom (pattern Matériel/Livrables) ── */}
      <div
        className="flex items-center justify-between gap-3 flex-wrap px-5 py-4"
        style={{ borderBottom: '1px solid var(--brd-sub)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: 'var(--purple-bg)' }}
          >
            <Users className="w-5 h-5" style={{ color: 'var(--purple)' }} />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold" style={{ color: 'var(--txt)' }}>
              Équipe
            </h1>
            <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
              {crewLines.length} poste{crewLines.length > 1 ? 's' : ''}
              {' · '}
              {nbAttribuesTotal}/{crewLines.length} attribué{nbAttribuesTotal > 1 ? 's' : ''}
              {' · '}
              {nbValidesTotal}/{membres.length} confirmé{nbValidesTotal > 1 ? 's' : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {/* EQUIPE-RT-PRESENCE — avatars des autres admins en ligne */}
          <PresenceAvatars othersOnPage={othersOnPage} />
          <button
            onClick={exportCSV}
            title="Exporter en CSV"
            className="flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg shrink-0 transition-all"
            style={{
              background: 'var(--bg-elev)',
              border: '1px solid var(--brd)',
              color: 'var(--txt-2)',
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
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
          </button>
        </div>
      </div>

      {/* ── Body : padding cohérent avec MaterielTab/LivrablesTab ─────────── */}
      <div className="p-4 sm:p-6 space-y-5 flex-1">

      {/* ── Bandeau d'avertissement : membres orphelins ─────────────────────
          Détection : membres avec un devis_line_id qui ne pointe vers aucune
          ligne du refDevis courant. Ces membres restent visibles dans la
          Crew list (parent direct sur projet_membres) mais sont invisibles
          dans Attribution + Finances (qui parcourent les lignes du devis).
          Le auto-heal côté ProjetLayout les rebind dans la majorité des cas,
          ce bandeau n'apparaît que si certains résistent (ambiguïté sur le
          produit, suppression de ligne, etc.). */}
      {(() => {
        const refLineIds = new Set(crewLines.map((l) => l.id))
        const orphans = membres.filter(
          (m) => m.devis_line_id && !refLineIds.has(m.devis_line_id),
        )
        if (orphans.length === 0) return null
        return (
          <div
            className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg"
            style={{
              background: 'var(--amber-bg, rgba(251,191,36,0.12))',
              border: '1px solid var(--amber, rgb(251,191,36))',
            }}
          >
            <AlertCircle
              className="w-4 h-4 shrink-0 mt-0.5"
              style={{ color: 'var(--amber, rgb(251,191,36))' }}
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold" style={{ color: 'var(--txt)' }}>
                {orphans.length} membre{orphans.length > 1 ? 's' : ''} non lié
                {orphans.length > 1 ? 's' : ''} à un poste devis
              </p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--txt-2)' }}>
                Ces membres apparaissent dans la Crew list mais sont absents des vues
                Attribution et Finances. Cause probable&nbsp;: une nouvelle version du
                devis a été validée sans rebind automatique de l&apos;attribution
                ({orphans
                  .slice(0, 3)
                  .map((m) => fullName(m))
                  .filter(Boolean)
                  .join(', ')}
                {orphans.length > 3 ? `, +${orphans.length - 3}` : ''}).
              </p>
              {canSeeAttribution && (
                <button
                  type="button"
                  onClick={() => setActiveTab('attribution')}
                  className="text-[11px] font-semibold mt-1.5 underline"
                  style={{ color: 'var(--amber, rgb(251,191,36))' }}
                >
                  Ouvrir Attribution pour ré-attribuer →
                </button>
              )}
            </div>
          </div>
        )
      })()}

      {/* ── P3 — Filtre par lot (multi-lot uniquement, partagé entre les
          3 vues, placé AU-DESSUS du toggle) ─────────────────────────────── */}
      {isMultiLot && (
        <LotFilter
          lots={lotsWithRef}
          lotColorMap={lotColorMap}
          counters={lotCounters}
          selectedLotId={selectedLotId}
          onChange={setSelectedLotId}
        />
      )}

      {/* ── Onglets Attribution / Équipe ─────────────────────────────────── */}
      <div
        className="flex gap-1 p-1 rounded-xl"
        style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd-sub)' }}
      >
        {[
          { k: 'techlist', l: 'Crew list', hint: 'Vue terrain : qui est là quand, secteur, présence, hébergement' },
          // EQUIPE-PERM : Attribution masquée pour un prestataire en mode
          // "vue" (canSeeAttribution = canEditEquipe).
          ...(canSeeAttribution
            ? [{ k: 'attribution', l: 'Attribution', hint: 'Gérer les postes du devis un par un' }]
            : []),
          // Vue Finances : visible uniquement par les rôles internes (admin /
          // chargé prod / coordinateur) car expose les budgets HT.
          ...(canSeeCrewBudget
            ? [{ k: 'finances', l: 'Finances', hint: 'Vue par personne avec totaux financiers' }]
            : []),
        ].map(({ k, l, hint }) => (
          <button
            key={k}
            onClick={() => setActiveTab(k)}
            title={hint}
            className="flex-1 py-2 text-sm font-medium rounded-lg transition-all"
            style={
              activeTab === k
                ? {
                    background: 'var(--bg-surf)',
                    color: 'var(--txt)',
                    boxShadow: '0 1px 4px rgba(0,0,0,.18)',
                    border: '1px solid var(--brd-sub)',
                  }
                : { color: 'var(--txt-3)', border: '1px solid transparent' }
            }
          >
            {l}
          </button>
        ))}
      </div>

      {/* ── Contenu selon onglet ─────────────────────────────────────────── */}
      {activeTab === 'techlist' ? (
        /* ── Tech list (EQUIPE-P1) — vue terrain ───────────────────────────── */
        <TechListView
          project={project}
          projectId={projectId}
          canEdit={canEditEquipe}
          // EQUIPE-PERM : capabilities granulaires propagées aux composants
          // descendants (drawer, share modal, etc.). Voir le bloc en haut
          // du fichier pour la doc.
          canEditAnnuaire={canEditAnnuaire}
          canDeleteEquipeMember={canDeleteEquipeMember}
          canShareEquipeWeb={canShareEquipeWeb}
          selectedLotId={selectedLotId}
          lineLotMap={lineLotMap}
          lotInfoMap={lotInfoMap}
          isMultiLot={isMultiLot}
          lotsWithRef={lotsWithRef}
          othersEditingByRow={othersEditingByRow}
          setMyEditingRowId={setMyEditingRowId}
        />
      ) : activeTab === 'finances' && canSeeCrewBudget ? (
        /* ── Finances (P2.4 — réactivée) — vue par personne avec totaux ───── */
        <EquipeFinancesView
          membres={membres}
          crewLines={crewLines}
          catMap={catMap}
          canSeeFinance={canSeeFinance}
          canSeeCrewBudget={canSeeCrewBudget}
          projectId={projectId}
          lineLotMap={lineLotMap}
          lotInfoMap={lotInfoMap}
          isMultiLot={isMultiLot}
          selectedLotId={selectedLotId}
          onUpdate={updateMembre}
          onRemove={removeMembre}
        />
      ) : (
        <>
          {/* KPIs vue Attribution — placés SOUS le toggle pour cohérence
              visuelle avec la vue Finances (qui place ses propres KPI au
              même endroit). Recalculés sur le périmètre filtré. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <KpiCard
              label="Postes"
              color={
                nbAttribues === filteredCrewLines.length && filteredCrewLines.length > 0
                  ? 'green'
                  : 'blue'
              }
              value={`${nbAttribues} / ${filteredCrewLines.length}`}
              sub="attribués"
            />
            <KpiCard
              label="Confirmés"
              color="purple"
              value={`${nbValides} / ${filteredMembres.length}`}
              sub="validés ou réglés"
            />
          </div>

          {filteredCrewLines.length === 0 ? (
            <div
              className="rounded-xl p-12 text-center"
              style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
            >
              <Users
                className="w-10 h-10 mx-auto mb-3"
                style={{ color: 'var(--txt-3)', opacity: 0.4 }}
              />
              <p className="font-semibold text-sm" style={{ color: 'var(--txt-3)' }}>
                {selectedLotId
                  ? 'Aucun poste crew dans ce lot'
                  : 'Aucun poste crew dans le devis'}
              </p>
              <p className="text-xs mt-1" style={{ color: 'var(--txt-3)', opacity: 0.7 }}>
                {selectedLotId
                  ? 'Désactivez le filtre pour voir les autres lots'
                  : 'Ajoutez des lignes avec régime Intermittent, Interne, Externe ou Salarié'}
              </p>
            </div>
          ) : (
            <AttributionView
              lotsWithRef={lotsWithRef}
              crewLinesByLot={crewLinesByLot}
              catMap={catMap}
              isMultiLot={isMultiLot}
              lotCollapsed={lotCollapsed}
              onToggleLot={toggleLotCollapsed}
              getMembre={getMembre}
              membres={membres}
              projectId={projectId}
              selectedLotId={selectedLotId}
              handlers={{ addMembre, updateMembre, removeMembre, saveToBDD }}
            />
          )}

        </>
      )}

      </div>{/* /body */}

      {/* ── Toast ────────────────────────────────────────────────────────── */}
      {toast && (
        <div
          className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2"
          style={{
            background: toast.ok ? 'var(--green)' : 'var(--bg-surf)',
            color: toast.ok ? 'white' : 'var(--txt)',
            border: '1px solid var(--brd)',
          }}
        >
          {toast.ok ? <Check className="w-4 h-4" /> : <X className="w-4 h-4" />}
          {toast.text}
        </div>
      )}
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════════════════
// BADGE DE LOT (partagé Attribution + Équipe)
// ══════════════════════════════════════════════════════════════════════════════
function LotBadge({ lotId, lotInfoMap }) {
  const info = lotId ? lotInfoMap[lotId] : null
  if (!info) return null
  return (
    <span
      style={{
        fontSize: 10,
        padding: '2px 7px',
        borderRadius: 3,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        background: `${info.color}1a`,
        color: info.color,
        border: `1px solid ${info.color}33`,
        fontWeight: 600,
        maxWidth: 140,
      }}
    >
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ background: info.color }}
      />
      <span className="truncate">{info.title}</span>
    </span>
  )
}

// ══════════════════════════════════════════════════════════════════════════════
// VUE ATTRIBUTION — Accordéon par lot (multi-lot) ou rendu flat (mono-lot)
// ══════════════════════════════════════════════════════════════════════════════
function AttributionView({
  lotsWithRef,
  crewLinesByLot,
  catMap,
  isMultiLot,
  lotCollapsed,
  onToggleLot,
  getMembre,
  membres,
  projectId,
  // P3 — filtre par lot (null = "Tous"). En mode mono-lot la prop est
  // ignorée (même rendu flat).
  selectedLotId = null,
  handlers,
}) {
  // Orphelins : membres sans devis_line_id et sans spécialité matchant un poste.
  // Conformément à l'Option A (strict), les orphelins ne sont visibles QUE
  // quand le filtre est désactivé ("Tous").
  const allCrewLines = Object.values(crewLinesByLot).flat()
  const orphans = selectedLotId
    ? []
    : membres.filter(
        (m) =>
          !m.devis_line_id &&
          !allCrewLines.some(
            (l) => m.specialite?.toLowerCase() === (l.produit || '').toLowerCase(),
          ),
      )


  const renderBlocsForLot = (lines) => {
    if (!lines || lines.length === 0) return null
    // Grouper par bloc canonique
    const groups = {}
    lines.forEach((line) => {
      const info = catMap[line.category_id] || {
        key: '__autre__',
        label: 'Autre',
        color: '#888',
        canonicalIdx: 999,
      }
      const k = info.key
      if (!groups[k]) groups[k] = { info, lines: [] }
      groups[k].lines.push(line)
    })
    const sortedGroups = Object.values(groups).sort(
      (a, b) => a.info.canonicalIdx - b.info.canonicalIdx,
    )
    return (
      <div className="space-y-6">
        {sortedGroups.map(({ info: bloc, lines: blocLines }) => (
          <div key={bloc.key}>
            <div className="flex items-center gap-2 mb-3 px-1">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ background: bloc.color }}
              />
              <span
                className="text-[11px] font-bold uppercase tracking-widest"
                style={{ color: bloc.color }}
              >
                {bloc.label}
              </span>
              <span className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
                · {blocLines.length} poste{blocLines.length > 1 ? 's' : ''}
              </span>
            </div>
            <div className="space-y-3">
              {blocLines.map((line) => (
                <PosteCard
                  key={line.id}
                  line={line}
                  bloc={bloc}
                  membre={getMembre(line)}
                  projectId={projectId}
                  onAdd={(c) => handlers.addMembre(line, c)}
                  onUpdate={handlers.updateMembre}
                  onRemove={handlers.removeMembre}
                  onSaveToBDD={handlers.saveToBDD}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    )
  }

  // Mono-lot : rendu flat (aucun accordéon)
  if (!isMultiLot) {
    const onlyLot = lotsWithRef[0]
    const lines = onlyLot ? crewLinesByLot[onlyLot.id] || [] : []
    return (
      <>
        {renderBlocsForLot(lines)}
        <OrphansBlock orphans={orphans} onRemove={handlers.removeMembre} />
      </>
    )
  }

  // Multi-lot : accordéon par lot avec mini-KPI.
  // Quand un filtre est actif, on n'affiche que le lot sélectionné. La
  // structure d'accordéon reste la même pour conserver la cohérence visuelle
  // (même chrome, juste un seul lot rendu).
  const visibleLots = selectedLotId
    ? lotsWithRef.filter((l) => l.id === selectedLotId)
    : lotsWithRef
  return (
    <div className="space-y-5">
      {visibleLots.map((lot) => {
        const lines = crewLinesByLot[lot.id] || []
        const color = lotColor(lot.id, lotsWithRef)
        // En mode filtré (1 seul lot affiché), on force l'expansion pour
        // éviter qu'un état "collapsed" résiduel ne masque le contenu du lot
        // que l'utilisateur vient justement de sélectionner.
        const collapsed = selectedLotId ? false : Boolean(lotCollapsed[lot.id])
        // Mini-KPI : attribués + validés (sur les postes du lot uniquement)
        const attrib = lines.filter((l) => getMembre(l)).length
        const lineIdSet = new Set(lines.map((l) => l.id))
        const lotMembres = membres.filter((m) => lineIdSet.has(m.devis_line_id))
        const valides = lotMembres.filter((m) =>
          ['contrat_signe', 'paie_en_cours', 'paie_terminee'].includes(m.movinmotion_statut),
        ).length
        return (
          <div
            key={lot.id}
            className="rounded-xl overflow-hidden"
            style={{
              border: `1px solid ${color}33`,
              background: 'var(--bg-surf)',
              borderLeft: `3px solid ${color}`,
            }}
          >
            {/* En-tête cliquable */}
            <button
              type="button"
              onClick={() => onToggleLot(lot.id)}
              className="w-full flex items-center gap-3 px-4 py-3 transition-colors"
              style={{
                background: `${color}0a`,
                borderBottom: collapsed ? 'none' : '1px solid var(--brd-sub)',
              }}
            >
              <ChevronDown
                className="w-4 h-4 shrink-0 transition-transform"
                style={{
                  color,
                  transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
                }}
              />
              <span className="text-sm font-semibold" style={{ color }}>
                {lot.title}
              </span>
              <span className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
                · {lines.length} poste{lines.length > 1 ? 's' : ''}
              </span>
              {/* Mini-KPI à droite */}
              <div className="ml-auto flex items-center gap-3 text-[11px]">
                <span style={{ color: 'var(--txt-3)' }}>
                  <span style={{ color: attrib === lines.length ? 'var(--green)' : color }}>
                    {attrib}
                  </span>
                  {' / '}
                  {lines.length} attribués
                </span>
                <span style={{ color: 'var(--txt-3)' }}>
                  <span style={{ color: 'var(--purple)' }}>{valides}</span> validés
                </span>
              </div>
            </button>
            {/* Contenu */}
            {!collapsed && (
              <div className="p-4">
                {lines.length === 0 ? (
                  <p className="text-xs text-center py-6" style={{ color: 'var(--txt-3)' }}>
                    Aucun poste crew dans ce lot
                  </p>
                ) : (
                  renderBlocsForLot(lines)
                )}
              </div>
            )}
          </div>
        )
      })}
      <OrphansBlock orphans={orphans} onRemove={handlers.removeMembre} />
    </div>
  )
}

function OrphansBlock({ orphans, onRemove }) {
  if (!orphans || orphans.length === 0) return null
  return (
    <div
      className="rounded-xl p-4"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <p
        className="text-[10px] font-bold uppercase tracking-widest mb-3"
        style={{ color: 'var(--txt-3)' }}
      >
        Membres sans poste lié au devis
      </p>
      <div className="space-y-2">
        {orphans.map((m) => (
          <div
            key={m.id}
            className="flex items-center gap-3 px-3 py-2 rounded-lg"
            style={{ background: 'var(--bg-elev)' }}
          >
            <Avatar m={m} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium" style={{ color: 'var(--txt)' }}>
                {fullName(m)}
              </p>
              {m.specialite && (
                <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
                  {m.specialite}
                </p>
              )}
            </div>
            <button
              onClick={() => onRemove(m.id)}
              className="p-1.5 rounded"
              style={{ color: 'var(--txt-3)' }}
              onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--red)')}
              onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════════════════
// CARTE POSTE
// ══════════════════════════════════════════════════════════════════════════════
function PosteCard({
  line,
  bloc,
  membre,
  projectId,
  onAdd,
  onUpdate,
  onRemove,
  onSaveToBDD,
}) {
  // En multi-lot le devisId varie par ligne → on le dérive directement de la ligne
  const devisId = line.devis_id
  const statut = membre ? membre.movinmotion_statut : 'non_applicable'
  const step = getStep(statut)

  const borderColor =
    statut === 'contrat_signe' || statut === 'paie_terminee' || statut === 'paie_en_cours'
      ? 'rgba(0,200,117,.35)'
      : statut === 'integre'
        ? 'rgba(156,95,253,.25)'
        : 'var(--brd)'

  const blocColor = bloc?.color || '#888'

  return (
    <div
      className="rounded-xl overflow-hidden transition-all"
      style={{
        border: `1px solid ${borderColor}`,
        background: 'var(--bg-surf)',
        borderLeft: `3px solid ${blocColor}`,
      }}
    >
      {/* ── En-tête ─────────────────────────────────────────────────────── */}
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{ borderBottom: '1px solid var(--brd-sub)' }}
      >
        {/* Statut */}
        {membre ? (
          <StatusBadge statut={statut} membreId={membre.id} onUpdate={onUpdate} />
        ) : (
          <span
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0"
            style={{ background: step.bg, color: step.color }}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: step.color }} />
            {step.label}
          </span>
        )}

        {/* Nom du poste + description */}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold truncate" style={{ color: 'var(--txt)' }}>
            {line.produit || '(sans nom)'}
          </p>
          {line.description && (
            <p
              className="text-[11px] truncate leading-tight mt-0.5"
              style={{ color: 'var(--txt-3)' }}
            >
              {line.description}
            </p>
          )}
        </div>

        {/* Régime */}
        {line.regime &&
          (() => {
            const rs = regimeStyle(line.regime)
            return (
              <span
                className="text-[10px] px-2 py-0.5 rounded-full font-semibold shrink-0"
                style={{ background: rs.bg, color: rs.color, border: rs.border }}
              >
                {line.regime}
              </span>
            )
          })()}

        {/* Lien vers la ligne de devis */}
        <Link
          to={`/projets/${projectId}/devis/${devisId}?line=${line.id}`}
          title="Voir dans le devis"
          className="p-1.5 rounded-lg transition-colors shrink-0"
          style={{ color: 'var(--txt-3)' }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'var(--bg-hov)'
            e.currentTarget.style.color = 'var(--blue)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent'
            e.currentTarget.style.color = 'var(--txt-3)'
          }}
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* ── Attribution ─────────────────────────────────────────────────── */}
      <div className="px-4 py-3">
        {membre ? (
          <PersonRow
            membre={membre}
            onRemove={onRemove}
            onSaveToBDD={onSaveToBDD}
          />
        ) : (
          <PersonSearch onAdd={onAdd} roleHint={line.produit} regime={line.regime} />
        )}
      </div>
    </div>
  )
}

// ─── Ligne personne attribuée ─────────────────────────────────────────────────
function PersonRow({
  membre: m,
  onRemove,
  onSaveToBDD,
}) {
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <div
        className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full"
        style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd-sub)' }}
      >
        <Avatar m={m} size="sm" />
        <span className="text-sm font-medium" style={{ color: 'var(--txt)' }}>
          {fullName(m)}
        </span>
        {m.contact_id && (
          <Link2
            className="w-2.5 h-2.5 shrink-0"
            title="Lié à la BDD Crew"
            style={{ color: 'var(--blue)', opacity: 0.6 }}
          />
        )}
        <button
          onClick={() => onRemove(m.id)}
          className="ml-0.5 transition-colors"
          style={{ color: 'var(--txt-3)' }}
          onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--red)')}
          onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
          title="Désattribuer"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      {m.email && (
        <a
          href={`mailto:${m.email}`}
          className="cible-tactile flex items-center gap-1 text-xs transition-colors"
          style={{ color: 'var(--txt-3)' }}
          onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--blue)')}
          onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
        >
          <Mail className="w-3 h-3" />
          {m.email}
        </a>
      )}
      {m.telephone && (
        <a
          href={`tel:${m.telephone}`}
          className="cible-tactile flex items-center gap-1 text-xs"
          style={{ color: 'var(--txt-3)' }}
        >
          <Phone className="w-3 h-3" />
          {m.telephone}
        </a>
      )}
      {m.tarif_jour != null && (
        <span className="text-xs ml-auto" style={{ color: 'var(--txt-3)' }}>
          {fmtEur(m.tarif_jour)}/j
        </span>
      )}
      {!m.contact_id && (
        <button
          onClick={() => onSaveToBDD(m)}
          className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg ml-auto transition-all"
          style={{
            background: 'var(--blue-bg)',
            color: 'var(--blue)',
            border: '1px solid rgba(0,122,255,.2)',
          }}
        >
          <Save className="w-3 h-3" /> Sauvegarder dans la BDD
        </button>
      )}
    </div>
  )
}

// ─── Recherche personne — portal avec détection haut/bas ─────────────────────
function PersonSearch({ onAdd, _roleHint, regime }) {
  const { org } = useAuth()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({})
  const [mode, setMode] = useState('bdd')
  const [libre, setLibre] = useState({ prenom: '', nom: '', regime: regime || 'Externe' })
  const triggerRef = useRef(null)

  useEffect(() => {
    if (!query) {
      setResults([])
      return
    }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('contacts')
        .select('*')
        .eq('org_id', org.id)
        .eq('actif', true)
        .or(`nom.ilike.%${query}%,prenom.ilike.%${query}%,specialite.ilike.%${query}%`)
        .limit(8)
      setResults(data || [])
    }, 200)
    return () => clearTimeout(t)
  }, [query, org.id])

  // Fermer sur clic extérieur
  useEffect(() => {
    if (!open) return
    function h(e) {
      const portal = document.getElementById('crew-search-portal')
      if (portal?.contains(e.target) || triggerRef.current?.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  function openDropdown() {
    if (!triggerRef.current) return
    const r = triggerRef.current.getBoundingClientRect()
    const spaceBelow = window.innerHeight - r.bottom - 8
    const spaceAbove = r.top - 8
    const maxAllowed = 400
    const minH = 180

    const goUp = spaceBelow < minH && spaceAbove > spaceBelow

    if (goUp) {
      // Ancre par le bas : le bas du dropdown colle sous le trigger
      // → aucun décalage quelle que soit la hauteur réelle
      setPos({
        bottom: window.innerHeight - r.top + 4,
        top: null,
        left: r.left,
        width: Math.max(r.width, 320),
        maxH: Math.max(minH, Math.min(spaceAbove, maxAllowed)),
      })
    } else {
      setPos({
        top: r.bottom + 4,
        bottom: null,
        left: r.left,
        width: Math.max(r.width, 320),
        maxH: Math.max(minH, Math.min(spaceBelow, maxAllowed)),
      })
    }
    setOpen(true)
  }

  async function pick(contact) {
    await onAdd(contact)
    setQuery('')
    setResults([])
    setOpen(false)
  }

  async function submitLibre(e) {
    e.preventDefault()
    if (!libre.prenom && !libre.nom) return
    await onAdd(libre)
    setLibre({ prenom: '', nom: '', regime: regime || 'Externe' })
    setOpen(false)
  }

  const dropdown = open
    ? createPortal(
        <div
          id="crew-search-portal"
          className="rounded-xl shadow-2xl"
          style={{
            position: 'fixed',
            zIndex: 9999,
            ...(pos.top != null ? { top: pos.top } : {}),
            ...(pos.bottom != null ? { bottom: pos.bottom } : {}),
            left: pos.left,
            width: pos.width,
            maxHeight: pos.maxH,
            overflow: 'hidden',
            background: 'var(--bg-surf)',
            border: '1px solid var(--brd)',
            boxShadow: '0 16px 48px rgba(0,0,0,.55)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Tabs */}
          <div className="flex" style={{ borderBottom: '1px solid var(--brd-sub)' }}>
            {[
              ['bdd', 'Depuis la BDD Crew'],
              ['libre', 'Saisie libre'],
            ].map(([k, l]) => (
              <button
                key={k}
                onClick={() => setMode(k)}
                className="flex-1 text-xs py-2.5 font-medium"
                style={
                  mode === k
                    ? { color: 'var(--blue)', borderBottom: '2px solid var(--blue)' }
                    : { color: 'var(--txt-3)', borderBottom: '2px solid transparent' }
                }
              >
                {l}
              </button>
            ))}
            <button
              onClick={() => setOpen(false)}
              className="px-3"
              style={{ color: 'var(--txt-3)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {mode === 'bdd' ? (
            <>
              {/* Search input dans le dropdown */}
              <div className="p-2" style={{ borderBottom: '1px solid var(--brd-sub)' }}>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--txt-3)' }}
                  />
                  <input
                    autoFocus
                    className="input pl-8 text-sm h-9 w-full"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Nom, prénom, spécialité…"
                  />
                </div>
              </div>
              <div className="max-h-60 overflow-y-auto">
                {!query && (
                  <p className="text-xs text-center py-6" style={{ color: 'var(--txt-3)' }}>
                    Tapez pour rechercher dans le Crew
                  </p>
                )}
                {query && results.length === 0 && (
                  <p className="text-xs text-center py-6" style={{ color: 'var(--txt-3)' }}>
                    Aucun résultat, essayez &quot;Saisie libre&quot;
                  </p>
                )}
                {results.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => pick(c)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-left"
                    style={{ borderTop: '1px solid var(--brd-sub)' }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hov)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                      style={{ background: 'linear-gradient(135deg, var(--blue-solid), var(--purple))' }}
                    >
                      {((c.prenom?.[0] || '') + (c.nom?.[0] || '')).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium" style={{ color: 'var(--txt)' }}>
                        {c.prenom} {c.nom}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
                        {[
                          c.specialite,
                          c.regime,
                          c.tarif_jour_ref != null ? fmtEur(c.tarif_jour_ref) + '/j' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <form onSubmit={submitLibre} className="p-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] mb-1 block" style={{ color: 'var(--txt-3)' }}>
                    Prénom
                  </label>
                  <input
                    className="input text-sm h-9 w-full"
                    value={libre.prenom}
                    autoFocus
                    onChange={(e) => setLibre((f) => ({ ...f, prenom: e.target.value }))}
                    placeholder="Jean"
                  />
                </div>
                <div>
                  <label className="text-[10px] mb-1 block" style={{ color: 'var(--txt-3)' }}>
                    Nom
                  </label>
                  <input
                    className="input text-sm h-9 w-full"
                    value={libre.nom}
                    onChange={(e) => setLibre((f) => ({ ...f, nom: e.target.value }))}
                    placeholder="Dupont"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] mb-1 block" style={{ color: 'var(--txt-3)' }}>
                  Régime
                </label>
                <select
                  className="input text-sm h-9 w-full"
                  value={libre.regime}
                  onChange={(e) => setLibre((f) => ({ ...f, regime: e.target.value }))}
                >
                  <option value="Externe">Externe</option>
                  <option value="Intermittent Technicien">Intermittent Technicien</option>
                  <option value="Intermittent Artiste">Intermittent Artiste</option>
                  <option value="Interne">Interne</option>
                  <option value="Salarié">Salarié</option>
                  <option value="Micro-entrepreneur">Micro-entrepreneur</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg text-sm font-medium"
                style={{ background: 'var(--blue-solid)', color: 'white' }}
              >
                Attribuer ce poste
              </button>
            </form>
          )}
        </div>,
        document.body,
      )
    : null

  return (
    <>
      <div
        ref={triggerRef}
        onClick={openDropdown}
        className="flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-all"
        style={{
          border: `1px dashed ${open ? 'var(--blue)' : 'var(--brd)'}`,
          background: open ? 'var(--blue-bg)' : 'transparent',
        }}
      >
        <Search
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: open ? 'var(--blue)' : 'var(--txt-3)' }}
        />
        <span className="text-sm" style={{ color: open ? 'var(--blue)' : 'var(--txt-3)' }}>
          Attribuer une personne…
        </span>
      </div>
      {dropdown}
    </>
  )
}

// ─── Badge statut cliquable ───────────────────────────────────────────────────
function StatusBadge({ statut, membreId, onUpdate }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({})
  const btnRef = useRef(null)
  const stepIdx = STEPS.findIndex((s) => s.key === statut)
  const step = STEPS[stepIdx] || STEPS[0]

  function handleClick(e) {
    e.preventDefault()
    // Toggle au re-clic + détection haut/bas pour éviter la troncature
    // quand le badge est près du bas du viewport (cf. dernière card de la
    // page Attribution qui sortait du cadre).
    if (open) {
      setOpen(false)
      return
    }
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect()
      // Hauteur estimée : 5 items × ~38px + bordures ≈ 200px
      const dropdownH = STEPS.length * 38 + 8
      const spaceBelow = window.innerHeight - r.bottom - 8
      const spaceAbove = r.top - 8
      const goUp = spaceBelow < dropdownH && spaceAbove > spaceBelow
      if (goUp) {
        // Ancre par le bas (le dropdown s'aligne au-dessus du trigger).
        setPos({
          bottom: window.innerHeight - r.top + 4,
          top: null,
          left: r.left,
        })
      } else {
        setPos({ top: r.bottom + 4, bottom: null, left: r.left })
      }
    }
    setOpen(true)
  }

  function handleContextMenu(e) {
    e.preventDefault()
    const next = STEPS[(stepIdx + 1) % STEPS.length]
    onUpdate(membreId, { movinmotion_statut: next.key })
  }

  useEffect(() => {
    if (!open) return
    function h(e) {
      const portal = document.getElementById('crew-status-portal')
      if (portal?.contains(e.target) || btnRef.current?.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  return (
    <>
      <button
        ref={btnRef}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        title="Clic : choisir l'étape · Clic droit : étape suivante"
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 transition-all hover:opacity-80"
        style={{ background: step.bg, color: step.color, whiteSpace: 'nowrap' }}
      >
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: step.color }} />
        {step.label}
        <ChevronDown className="w-2.5 h-2.5 opacity-50" />
      </button>

      {open &&
        createPortal(
          <div
            id="crew-status-portal"
            className="rounded-xl shadow-2xl overflow-hidden"
            style={{
              position: 'fixed',
              ...(pos.top != null ? { top: pos.top } : {}),
              ...(pos.bottom != null ? { bottom: pos.bottom } : {}),
              left: pos.left,
              zIndex: 9999,
              width: '180px',
              background: 'var(--bg-surf)',
              border: '1px solid var(--brd)',
              boxShadow: '0 12px 40px rgba(0,0,0,.5)',
            }}
          >
            {STEPS.map((s, i) => (
              <button
                key={s.key}
                onClick={() => {
                  onUpdate(membreId, { movinmotion_statut: s.key })
                  setOpen(false)
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-xs"
                style={{ borderTop: i > 0 ? '1px solid var(--brd-sub)' : undefined }}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hov)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color }} />
                <span
                  style={{
                    color: s.key === statut ? s.color : 'var(--txt-2)',
                    fontWeight: s.key === statut ? 700 : 400,
                  }}
                >
                  {s.label}
                </span>
                {s.key === statut && (
                  <Check className="w-3 h-3 ml-auto" style={{ color: s.color }} />
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}

// ══════════════════════════════════════════════════════════════════════════════
// VUE ÉQUIPE — récap par personne
// ══════════════════════════════════════════════════════════════════════════════

/** Regroupe les membres par personne (contact_id ou membre.id si saisie libre) */
/**
 * Regroupe les membres par (personne × lot).
 * Cohérent avec RecapPaiements (Chantier 5) : Julien staffé sur 2 lots
 * apparaît 2 fois (1 ligne par contrat), avec un lotId propre à chaque groupe.
 */
function groupByPerson(membres, crewLines, lineLotMap = {}) {
  const map = {}
  membres.forEach((m) => {
    const personKey = m.contact_id ? `c_${m.contact_id}` : `l_${m.id}`
    const lotId = m.devis_line_id ? lineLotMap[m.devis_line_id] || null : null
    const lotKey = lotId || '__nolot__'
    const key = `${personKey}@${lotKey}`
    if (!map[key]) {
      map[key] = {
        key,
        personKey,
        contact_id: m.contact_id,
        nom: m.nom,
        prenom: m.prenom,
        email: m.email,
        telephone: m.telephone,
        user_id: m.contact?.user_id || null,
        lotId,
        postes: [],
      }
    }
    const line = crewLines.find((l) => l.id === m.devis_line_id) || null
    map[key].postes.push({ membre: m, line })
  })
  return Object.values(map).sort((a, b) =>
    `${a.nom}${a.prenom}`.localeCompare(`${b.nom}${b.prenom}`),
  )
}

// Vue Finances par personne (P2.4 — réactivée).
//
// Regroupe les attributions par personne et affiche les totaux financiers
// agrégés (vente HT, coût estimé, budget convenu) + le détail ligne par
// ligne avec édition inline du `budget_convenu`. Visible uniquement par les
// rôles internes (admin/charge_prod/coordinateur) via canSeeCrewBudget.
function EquipeFinancesView({
  membres,
  crewLines,
  catMap = {},
  canSeeFinance,
  canSeeCrewBudget,
  projectId,
  lineLotMap = {},
  lotInfoMap = {},
  isMultiLot = false,
  // P3 — filtre par lot (null = "Tous", strict = ad-hoc visibles uniquement
  // quand selectedLotId est null)
  selectedLotId = null,
  onUpdate,
  onRemove,
}) {
  // Filtrage strict (Option A) :
  //   - selectedLotId null → tout (membres ad-hoc + lignes inclus)
  //   - selectedLotId set → uniquement les attributions liées au lot
  const filteredMembres = selectedLotId
    ? membres.filter(
        (m) => m.devis_line_id && lineLotMap[m.devis_line_id] === selectedLotId,
      )
    : membres
  const filteredCrewLines = selectedLotId
    ? crewLines.filter((l) => {
        // Une ligne appartient au lot si l'un de ses devis_id mappe vers le lot.
        // On dérive via l.id → lineLotMap[l.id] (= lotId), même si
        // lineLotMap a été construit différemment.
        return lineLotMap[l.id] === selectedLotId
      })
    : crewLines

  const persons = groupByPerson(filteredMembres, filteredCrewLines, lineLotMap)

  // KPIs financiers globaux — limités aux postes ATTRIBUÉS pour rester
  // cohérent avec la somme des cards par personne affichées en dessous
  // (sinon l'utilisateur ne comprend pas l'écart introduit par les postes
  // non attribués qui n'apparaissent dans aucune card).
  const attribuedLineIds = new Set(
    filteredMembres.map((m) => m.devis_line_id).filter(Boolean),
  )
  const attribuedLines = filteredCrewLines.filter((l) => attribuedLineIds.has(l.id))
  const totalVente = attribuedLines.reduce(
    (s, l) => s + (calcLine(l).prixVenteHT || 0),
    0,
  )
  const totalCout = attribuedLines.reduce(
    (s, l) => s + (calcLine(l).coutCharge || 0),
    0,
  )
  const totalConvenu = filteredMembres.reduce((s, m) => {
    const line = filteredCrewLines.find((l) => l.id === m.devis_line_id)
    if (m.budget_convenu != null) return s + m.budget_convenu
    if (!line) return s
    const c = calcLine(line)
    return (
      s +
      (REGIMES_SALARIES.includes(line.regime) || line.regime === 'Ext. Intermittent'
        ? c.coutReelHT
        : c.coutCharge)
    )
  }, 0)
  const hasCustomBudgetGlobal = filteredMembres.some((m) => m.budget_convenu != null)
  // Sous-titre informatif sur le périmètre couvert par les KPI
  const nbAttribues = attribuedLineIds.size
  const nbTotal = filteredCrewLines.length
  const perimeterSub =
    nbAttribues === nbTotal
      ? `${nbTotal} poste${nbTotal > 1 ? 's' : ''}`
      : `${nbAttribues} / ${nbTotal} postes attribués`

  if (filteredMembres.length === 0)
    return (
      <div
        className="rounded-xl p-12 text-center"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
      >
        <Users className="w-10 h-10 mx-auto mb-3" style={{ color: 'var(--txt-3)', opacity: 0.4 }} />
        <p className="font-semibold text-sm" style={{ color: 'var(--txt-3)' }}>
          {selectedLotId ? 'Aucun membre attribué dans ce lot' : 'Aucun membre attribué'}
        </p>
        <p className="text-xs mt-1" style={{ color: 'var(--txt-3)', opacity: 0.7 }}>
          {selectedLotId
            ? 'Désactivez le filtre pour voir les autres lots'
            : "Attribuez des personnes via l'onglet Attribution"}
        </p>
      </div>
    )

  return (
    <div className="space-y-4">
      {/* ── KPIs financiers globaux ──────────────────────────────────────── */}
      {(canSeeFinance || canSeeCrewBudget) && (
        <div
          className="grid gap-3"
          style={{
            gridTemplateColumns: `repeat(${canSeeFinance ? (canSeeCrewBudget ? 3 : 2) : 1}, 1fr)`,
          }}
        >
          {canSeeFinance && (
            <KpiCard
              label="Vente crew HT"
              color="blue"
              value={fmtEur(totalVente)}
              sub={perimeterSub}
            />
          )}
          {canSeeFinance && (
            <KpiCard
              label="Coût estimé"
              color="amber"
              value={fmtEur(totalCout)}
              sub="brut + charges"
            />
          )}
          {canSeeCrewBudget && (
            <KpiCard
              label="Budget convenu"
              color={hasCustomBudgetGlobal ? 'blue' : 'green'}
              value={fmtEur(totalConvenu)}
              sub={hasCustomBudgetGlobal ? 'montants saisis' : 'par défaut (devis)'}
            />
          )}
        </div>
      )}

      {/* ── Cartes par personne ──────────────────────────────────────────── */}
      <div className="space-y-3">
        {persons.map((p) => (
          <PersonCard
            key={p.key}
            person={p}
            catMap={catMap}
            canSeeFinance={canSeeFinance}
            canSeeCrewBudget={canSeeCrewBudget}
            projectId={projectId}
            lotInfoMap={lotInfoMap}
            isMultiLot={isMultiLot}
            onUpdate={onUpdate}
            onRemove={onRemove}
          />
        ))}
      </div>
    </div>
  )
}

function PersonCard({
  person,
  catMap = {},
  canSeeFinance,
  canSeeCrewBudget,
  projectId,
  lotInfoMap = {},
  isMultiLot = false,
  onUpdate,
  onRemove,
}) {
  // Calculs agrégés
  const totalVente = person.postes.reduce(
    (s, { line }) => s + (line ? calcLine(line).prixVenteHT : 0),
    0,
  )
  const totalCout = person.postes.reduce(
    (s, { line }) => s + (line ? calcLine(line).coutCharge : 0),
    0,
  )
  const totalBudget = person.postes.reduce((s, { membre: m, line }) => {
    if (m.budget_convenu != null) return s + m.budget_convenu
    if (!line) return s
    const c = calcLine(line)
    return (
      s +
      (REGIMES_SALARIES.includes(line.regime) || line.regime === 'Ext. Intermittent'
        ? c.coutReelHT
        : c.coutCharge)
    )
  }, 0)
  const hasCustomBudget = person.postes.some(({ membre: m }) => m.budget_convenu != null)

  // Statut global = le "moins avancé" parmi les postes
  const stepIdxMin = Math.min(
    ...person.postes.map(
      ({ membre: m }) => STEPS.findIndex((s) => s.key === m.movinmotion_statut) || 0,
    ),
  )
  const globalStep = STEPS[Math.max(0, stepIdxMin)]
  const borderColor =
    globalStep.key === 'contrat_signe' || globalStep.key === 'paie_terminee'
      ? 'rgba(0,200,117,.35)'
      : globalStep.key === 'integre'
        ? 'rgba(156,95,253,.25)'
        : 'var(--brd)'

  return (
    <div
      className="rounded-xl overflow-hidden transition-all"
      style={{ border: `1px solid ${borderColor}`, background: 'var(--bg-surf)' }}
    >
      {/* ── En-tête personne ─────────────────────────────────────────────── */}
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{ borderBottom: '1px solid var(--brd-sub)' }}
      >
        <Avatar m={person} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className="text-sm font-semibold" style={{ color: 'var(--txt)' }}>
              {fullName(person)}
            </p>
            {isMultiLot && (
              <LotBadge lotId={person.lotId} lotInfoMap={lotInfoMap} />
            )}
            {person.user_id && (
              <span
                title="Compte app actif, cette personne peut se connecter"
                className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold inline-flex items-center gap-0.5"
                style={{ background: 'rgba(0,200,117,.12)', color: 'var(--green)' }}
              >
                <span className="w-1 h-1 rounded-full" style={{ background: 'var(--green)' }} />
                Compte actif
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap mt-0.5">
            {person.email && (
              <a
                href={`mailto:${person.email}`}
                className="cible-tactile text-[11px] flex items-center gap-1 transition-colors"
                style={{ color: 'var(--txt-3)' }}
                onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--blue)')}
                onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
              >
                <Mail className="w-3 h-3" />
                {person.email}
              </a>
            )}
            {person.telephone && (
              <a
                href={`tel:${person.telephone}`}
                className="cible-tactile text-[11px] flex items-center gap-1"
                style={{ color: 'var(--txt-3)' }}
              >
                <Phone className="w-3 h-3" />
                {person.telephone}
              </a>
            )}
          </div>
        </div>
        <span
          className="text-[11px] font-semibold px-2 py-1 rounded-full"
          style={{
            background: 'var(--bg-elev)',
            color: 'var(--txt-3)',
            border: '1px solid var(--brd-sub)',
          }}
        >
          {person.postes.length} poste{person.postes.length > 1 ? 's' : ''}
        </span>
      </div>

      {/* ── Totaux financiers (toujours visibles) ────────────────────────── */}
      {(canSeeFinance || canSeeCrewBudget) && (
        <div
          className="flex text-xs"
          style={{ borderBottom: '1px solid var(--brd-sub)', background: 'var(--bg-elev)' }}
        >
          {canSeeFinance && (
            <div className="flex-1 px-4 py-2.5" style={{ borderRight: '1px solid var(--brd-sub)' }}>
              <p
                className="text-[10px] uppercase tracking-wide mb-0.5"
                style={{ color: 'var(--txt-3)' }}
              >
                Total vente HT
              </p>
              <p className="font-semibold" style={{ color: 'var(--txt)' }}>
                {fmtEur(totalVente)}
              </p>
            </div>
          )}
          {canSeeFinance && (
            <div className="flex-1 px-4 py-2.5" style={{ borderRight: '1px solid var(--brd-sub)' }}>
              <p
                className="text-[10px] uppercase tracking-wide mb-0.5"
                style={{ color: 'var(--txt-3)' }}
              >
                Total coût estimé
              </p>
              <p className="font-semibold" style={{ color: 'var(--amber)' }}>
                {fmtEur(totalCout)}
              </p>
            </div>
          )}
          {canSeeCrewBudget && (
            <div className="flex-1 px-4 py-2.5">
              <p
                className="text-[10px] uppercase tracking-wide mb-0.5"
                style={{ color: 'var(--txt-3)' }}
              >
                Total convenu
              </p>
              <p
                className="font-semibold"
                style={{ color: hasCustomBudget ? 'var(--blue)' : 'var(--txt-3)' }}
              >
                {fmtEur(totalBudget)}
              </p>
              {!hasCustomBudget && (
                <p className="text-[10px]" style={{ color: 'var(--txt-3)' }}>
                  par défaut devis
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Liste des postes ─────────────────────────────────────────────── */}
      <div className="divide-y" style={{ '--tw-divide-color': 'var(--brd-sub)' }}>
        {person.postes.map(({ membre: m, line }) => {
          const rs = line ? regimeStyle(line.regime) : null
          const calc = line ? calcLine(line) : null
          const isIntermittent = line
            ? REGIMES_SALARIES.includes(line.regime) || line.regime === 'Ext. Intermittent'
            : false
          const budgetRef = calc ? (isIntermittent ? calc.coutReelHT : calc.coutCharge) : 0
          const bloc = line ? catMap[line.category_id] : null
          return (
            <PosteFinanceRow
              key={m.id}
              m={m}
              line={line}
              bloc={bloc}
              calc={calc}
              rs={rs}
              isIntermittent={isIntermittent}
              budgetRef={budgetRef}
              canSeeFinance={canSeeFinance}
              canSeeCrewBudget={canSeeCrewBudget}
              projectId={projectId}
              onUpdate={onUpdate}
              onRemove={onRemove}
            />
          )
        })}
      </div>
    </div>
  )
}

// ─── Ligne poste dans PersonCard : statut + info + finance + budget convenu éditable ──
function PosteFinanceRow({
  m,
  line,
  bloc,
  calc,
  rs,
  isIntermittent,
  budgetRef,
  canSeeFinance,
  canSeeCrewBudget,
  projectId,
  onUpdate,
  onRemove,
}) {
  // En multi-lot le devisId varie par ligne → dériver depuis la line
  const devisId = line?.devis_id
  const [editBudget, setEditBudget] = useState(false)
  const [budgetVal, setBudgetVal] = useState(
    m.budget_convenu != null ? String(m.budget_convenu) : String(budgetRef || ''),
  )

  useEffect(() => {
    setBudgetVal(m.budget_convenu != null ? String(m.budget_convenu) : String(budgetRef || ''))
  }, [m.id, m.budget_convenu, budgetRef])

  async function saveBudget() {
    await onUpdate(m.id, { budget_convenu: budgetVal !== '' ? Number(budgetVal) : null })
    setEditBudget(false)
  }

  const budgetAlert =
    m.budget_convenu != null && calc
      ? m.budget_convenu > calc.prixVenteHT
        ? '⚠ dépasse la vente HT'
        : m.budget_convenu < budgetRef
          ? '⚠ sous le coût estimé'
          : null
      : null

  return (
    <div className="px-4 py-3 space-y-2">
      {/* Ligne 1 : statut + poste + régime + lien + suppr */}
      <div className="flex items-center gap-3">
        <StatusBadge statut={m.movinmotion_statut} membreId={m.id} onUpdate={onUpdate} />
        <div className="flex-1 min-w-0">
          {bloc && (
            <p
              className="text-[10px] font-semibold uppercase tracking-wide leading-none mb-0.5 truncate"
              style={{ color: bloc.color }}
            >
              {bloc.label}
            </p>
          )}
          <p className="text-sm font-medium truncate" style={{ color: 'var(--txt)' }}>
            {line?.produit || m.specialite || '—'}
          </p>
          {line?.description && (
            <p className="text-[11px] truncate" style={{ color: 'var(--txt-3)' }}>
              {line.description}
            </p>
          )}
        </div>
        {rs && (
          <span
            className="text-[10px] px-2 py-0.5 rounded-full font-semibold shrink-0 hidden sm:inline"
            style={{ background: rs.bg, color: rs.color, border: rs.border }}
          >
            {line.regime}
          </span>
        )}
        {line && (
          <Link
            to={`/projets/${projectId}/devis/${devisId}?line=${line.id}`}
            title="Voir dans le devis"
            className="p-1.5 rounded-lg transition-colors shrink-0"
            style={{ color: 'var(--txt-3)' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--bg-hov)'
              e.currentTarget.style.color = 'var(--blue)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent'
              e.currentTarget.style.color = 'var(--txt-3)'
            }}
          >
            <ExternalLink className="w-3 h-3" />
          </Link>
        )}
        <button
          onClick={() => onRemove(m.id)}
          className="p-1.5 rounded transition-colors shrink-0"
          style={{ color: 'var(--txt-3)' }}
          onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--red)')}
          onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
          title="Désattribuer ce poste"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      {/* Ligne 2 : données financières */}
      {calc && (canSeeFinance || canSeeCrewBudget) && (
        <div className="flex items-start gap-4 pl-1 flex-wrap">
          {/* Vente HT + détail prestation */}
          {canSeeFinance && (
            <div className="text-xs">
              <p className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--txt-3)' }}>
                Vente HT
              </p>
              <p className="font-semibold" style={{ color: 'var(--txt)' }}>
                {fmtEur(calc.prixVenteHT)}
              </p>
              {line?.quantite != null && line?.tarif_ht != null && (
                <p className="text-[10px] mt-0.5" style={{ color: 'var(--txt-3)', opacity: 0.7 }}>
                  {line.quantite} {line.unite || 'j'} × {fmtEur(line.tarif_ht)}
                </p>
              )}
            </div>
          )}

          {/* Coût estimé / Salaire brut */}
          {canSeeFinance && (
            <div className="text-xs">
              {isIntermittent ? (
                <>
                  <p
                    className="text-[10px] uppercase tracking-wide flex items-center gap-1"
                    style={{ color: 'var(--txt-3)' }}
                  >
                    Brut
                    <span
                      className="normal-case text-[10px] px-1 py-0.5 rounded font-semibold"
                      style={{ background: 'var(--purple-bg)', color: 'var(--purple)' }}
                    >
                      MovinMotion
                    </span>
                  </p>
                  <p className="font-semibold" style={{ color: 'var(--purple)' }}>
                    {fmtEur(calc.coutReelHT)}
                  </p>
                  <p className="text-[10px]" style={{ color: 'var(--txt-3)' }}>
                    + {fmtEur(calc.chargesPat)} →{' '}
                    <span style={{ color: 'var(--amber)' }}>{fmtEur(calc.coutCharge)}</span>
                  </p>
                </>
              ) : (
                <>
                  <p
                    className="text-[10px] uppercase tracking-wide"
                    style={{ color: 'var(--txt-3)' }}
                  >
                    Coût estimé
                  </p>
                  <p className="font-semibold" style={{ color: 'var(--amber)' }}>
                    {fmtEur(calc.coutCharge)}
                  </p>
                </>
              )}
            </div>
          )}

          {/* Budget convenu — éditable */}
          {canSeeCrewBudget && (
            <div className="text-xs">
              <p
                className="text-[10px] uppercase tracking-wide mb-0.5"
                style={{ color: 'var(--txt-3)' }}
              >
                {isIntermittent ? 'Brut convenu' : 'Budget convenu'}
              </p>
              {editBudget ? (
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    autoFocus
                    className="input text-xs h-6 w-24"
                    value={budgetVal}
                    onChange={(e) => setBudgetVal(e.target.value)}
                    onBlur={saveBudget}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveBudget()
                      if (e.key === 'Escape') setEditBudget(false)
                    }}
                    placeholder="0"
                  />
                  <span style={{ color: 'var(--txt-3)' }}>€</span>
                </div>
              ) : (
                <button
                  onClick={() => setEditBudget(true)}
                  className="group flex items-center gap-1 text-left"
                >
                  <span
                    className="font-semibold"
                    style={{ color: m.budget_convenu != null ? 'var(--blue)' : 'var(--txt-3)' }}
                  >
                    {fmtEur(m.budget_convenu ?? budgetRef)}
                  </span>
                  {m.budget_convenu == null && (
                    <span
                      className="text-[10px] px-1 py-0.5 rounded"
                      style={{
                        background: 'var(--bg-elev)',
                        color: 'var(--txt-3)',
                        border: '1px solid var(--brd-sub)',
                      }}
                    >
                      devis
                    </span>
                  )}
                  <Edit2
                    className="w-2.5 h-2.5 opacity-0 group-hover:opacity-60 transition-opacity"
                    style={{ color: 'var(--txt-3)' }}
                  />
                </button>
              )}
              {budgetAlert && (
                <p className="text-[10px] mt-0.5" style={{ color: 'var(--red)' }}>
                  {budgetAlert}
                </p>
              )}
            </div>
          )}

          {/* Checkbox MovinMotion — intermittents uniquement */}
          {isIntermittent && (
            <div className="flex items-center gap-1 ml-auto self-center">
              <label className="flex items-center gap-2 cursor-pointer select-none text-xs">
                <div className="relative flex items-center">
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={Boolean(m.movinmotion_contrat_ok)}
                    onChange={(e) => onUpdate(m.id, { movinmotion_contrat_ok: e.target.checked })}
                  />
                  <div
                    className="w-4 h-4 rounded flex items-center justify-center transition-all"
                    style={{
                      background: m.movinmotion_contrat_ok ? 'var(--purple)' : 'transparent',
                      border: `1.5px solid ${m.movinmotion_contrat_ok ? 'var(--purple)' : 'rgba(156,95,253,.4)'}`,
                    }}
                  >
                    {m.movinmotion_contrat_ok && (
                      <Check className="w-2.5 h-2.5" style={{ color: 'white' }} />
                    )}
                  </div>
                </div>
                <span
                  className="text-[10px] font-medium"
                  style={{
                    color: m.movinmotion_contrat_ok ? 'var(--purple)' : 'rgba(156,95,253,.6)',
                  }}
                >
                  MovinMotion
                </span>
              </label>
              <a
                href="https://app.movinmotion.com/company/7000000000000167/projects#/list"
                target="_blank"
                rel="noreferrer"
                title="Ouvrir MovinMotion"
                className="p-1 rounded transition-all"
                style={{ color: 'rgba(156,95,253,.5)' }} /* opacity variant kept */
                onMouseEnter={(e) => {
                  e.currentTarget.style.color = 'var(--purple)'
                  e.currentTarget.style.background = 'rgba(156,95,253,.1)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.color = 'rgba(156,95,253,.5)'
                  e.currentTarget.style.background = 'transparent'
                }}
              >
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function Avatar({ m, size = 'md' }) {
  const sz = size === 'sm' ? 'w-6 h-6 text-[10px]' : 'w-8 h-8 text-xs'
  return (
    <div
      className={`${sz} rounded-full flex items-center justify-center font-bold text-white shrink-0`}
      style={{ background: 'linear-gradient(135deg, var(--blue-solid), var(--purple))' }}
    >
      {initials(m)}
    </div>
  )
}

function KpiCard({ label, value, sub, color = 'blue' }) {
  const fg =
    { blue: 'var(--blue)', green: 'var(--green)', purple: 'var(--purple)', amber: 'var(--amber)' }[
      color
    ] || 'var(--blue)'
  return (
    <div
      className="rounded-xl p-3"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <p className="text-[10px] uppercase tracking-wide mb-0.5" style={{ color: 'var(--txt-3)' }}>
        {label}
      </p>
      <p className="text-base font-bold leading-tight" style={{ color: fg }}>
        {value}
      </p>
      {sub && (
        <p className="text-[10px] mt-0.5" style={{ color: 'var(--txt-3)' }}>
          {sub}
        </p>
      )}
    </div>
  )
}
