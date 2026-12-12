/**
 * Budget Réel v2 — multi-lot (Chantier 5)
 * ─ Chaque ligne du devis = une ligne de suivi (pas de re-saisie)
 * ─ Tiers       = qui est en face : fournisseur, membre d'équipe, ou personne
 * ─ Coût prévu  = budget_convenu Équipe (tarif négocié) si défini,
 *                 sinon calcLine(devis_line).coutCharge
 * ─ Coût réel   = saisie inline → budget_reel entry (upsert)
 * ─ ADDITIFS par bloc pour dépenses hors-devis (lot_id injecté à la création)
 * ─ TVA 0 / 5,5 / 10 / 20 %, Validé, Payé par ligne
 * ─ Totaux par bloc + KPIs globaux + KPIs par lot
 * ─ Multi-lot : un accordéon par lot (refDevis propre à chaque lot).
 *   Additifs orphelins (lot_id IS NULL, legacy) regroupés dans « Hors lot ».
 */
import { useState, useEffect, useCallback, useMemo, Fragment } from 'react'
import {
  cascade,
  compterSaisies,
  resteOuEconomie,
  estCoutExterne,
} from '../../lib/budgetReelTotaux'
import { resolveTiers } from '../../lib/tiers'
import { lireToutesLesPages } from '../../lib/pagination'
import {
  cleLigne,
  lignesCochablesDuBloc,
  lotsDeLaSelection,
  cibleTiers,
  cibleFacturer,
  cibleValider,
  ciblePayer,
  totalAValider,
  phraseResultat,
} from '../../lib/selectionGroupee'
import BarreSelection from '../../features/budget-reel/components/BarreSelection'
import { notify } from '../../lib/notify'
import { confirm } from '../../lib/confirm'
import { payloadTiers } from '../../features/budget-reel/payloadTiers'
import {
  facturesRattachables,
  lignesARattacher,
  rattachementDeLaLigne,
  identiteFacture,
} from '../../lib/rattachementFacture'
import { Link } from 'react-router-dom'
import { useProjet } from '../ProjetLayout'
import { supabase } from '../../lib/supabase'
import { useProjectPermissions } from '../../hooks/useProjectPermissions'
import { OUTILS, ACTIONS } from '../../lib/permissions'
import { calcLine, calcSynthese, CATS_HUMAINS, TAUX_DEFAUT, fmtEur } from '../../lib/cotisations'
import { getBlocInfo } from '../../lib/blocs'
import { Activity, Check, ChevronDown, ChevronRight, Plus, Package } from 'lucide-react'
import { isIntermittentLike, refCout } from '../../features/budget-reel/utils'
import { Th, colonnesBloc, styleTableBloc } from '../../features/budget-reel/components/atoms'
import KpiBar from '../../features/budget-reel/components/KpiBar'
import LotScopeSelector from '../../components/LotScopeSelector'
import VueSelector from '../../features/budget-reel/components/VueSelector'
import FiltersBar from '../../features/budget-reel/components/FiltersBar'
import BlocFooter from '../../features/budget-reel/components/BlocFooter'
import LineRow from '../../features/budget-reel/components/LineRow'
import { RattacherGroupe } from '../../features/budget-reel/components/FactureSelect'
import { partagerLesLignes } from '../../lib/budgetReelAffichage'
import AdditifRow from '../../features/budget-reel/components/AdditifRow'
import VueParTiers from '../../features/budget-reel/components/VueParTiers'

// ── Palette déterministe alignée avec FacturesTab/DevisTab ─────────────────
const LOT_PALETTE = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#f97316',
  '#14b8a6',
]
function lotColor(lotId, orderedLots) {
  if (!lotId) return 'var(--txt-3)'
  const idx = orderedLots.findIndex((l) => l.id === lotId)
  return LOT_PALETTE[((idx >= 0 ? idx : 0) + LOT_PALETTE.length) % LOT_PALETTE.length]
}

// ══════════════════════════════════════════════════════════════════════════════
// COMPOSANT PRINCIPAL
// ══════════════════════════════════════════════════════════════════════════════
export default function BudgetReelTab() {
  const { project, projectId, lots, refDevisByLot } = useProjet()
  // BUDGET-PERM (2026-04-20) — gating granulaire via l'outil 'budget' (partagé
  // avec Factures + Dashboard). `canRead` ouvre la page, `canEdit` verrouille
  // toutes les saisies (coût réel, validation, TVA, additifs, fournisseurs).
  const { loading: permLoading, can: canDo } = useProjectPermissions(projectId)
  const canRead = canDo(OUTILS.BUDGET, ACTIONS.READ)
  const canEdit = canDo(OUTILS.BUDGET, ACTIONS.EDIT)

  // Les factures client du projet, pour le rattachement des coûts. Paginées :
  // PostgREST tronque à 1 000 lignes sans le dire.
  const [factures, setFactures] = useState([])

  // Lots actifs triés (non archivés) — base de l'affichage multi-lot
  const activeLots = useMemo(() => (lots || []).filter((l) => !l.archived), [lots])
  // Lots avec un refDevis (ceux où on peut charger cats/lines)
  const lotsWithRef = useMemo(
    () => activeLots.filter((l) => refDevisByLot?.[l.id]),
    [activeLots, refDevisByLot],
  )
  const isMultiLot = lotsWithRef.length > 1

  // Les deux axes du budget reel. La vue par tiers s'affichait SOUS la vue par
  // poste, toujours : la page montrait deux fois les memes couts, et il fallait
  // la defiler en entier pour atteindre celle qu'on venait lire.
  const [vue, setVue] = useState('poste')
  // IDs des devis de référence (un par lot signé)
  const refDevisIds = useMemo(
    () => lotsWithRef.map((l) => refDevisByLot[l.id].id),
    [lotsWithRef, refDevisByLot],
  )

  // ── State serveur ─────────────────────────────────────────────────────────
  const [cats, setCats] = useState([])
  const [lines, setLines] = useState([])
  const [membres, setMembres] = useState([])
  const [reel, setReel] = useState([])
  const [fournisseurs, setFournisseurs] = useState([])
  const [contactsAnciens, setContactsAnciens] = useState({})
  const [loading, setLoading] = useState(true)
  const [blocTermine, setBlocTermine] = useState({})

  // ── Persistance des states de pliage (par projet) ─────────────────────────
  const collapseStorageKey = `budgetReel.collapsedBlocs.${projectId || 'noproj'}`
  const [blocCollapsed, setBlocCollapsed] = useState(() => {
    try {
      const raw =
        typeof window !== 'undefined' ? window.localStorage.getItem(collapseStorageKey) : null
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })
  useEffect(() => {
    try {
      window.localStorage.setItem(collapseStorageKey, JSON.stringify(blocCollapsed))
    } catch {
      /* ignore */
    }
  }, [blocCollapsed, collapseStorageKey])
  const toggleBlocCollapsed = (catId) => setBlocCollapsed((p) => ({ ...p, [catId]: !p[catId] }))

  // Collapse lots (uniquement en multi-lot, sinon tout ouvert)
  const lotCollapseStorageKey = `budgetReel.collapsedLots.${projectId || 'noproj'}`
  const [lotCollapsed, setLotCollapsed] = useState(() => {
    try {
      const raw =
        typeof window !== 'undefined' ? window.localStorage.getItem(lotCollapseStorageKey) : null
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })
  useEffect(() => {
    try {
      window.localStorage.setItem(lotCollapseStorageKey, JSON.stringify(lotCollapsed))
    } catch {
      /* ignore */
    }
  }, [lotCollapsed, lotCollapseStorageKey])
  const toggleLotCollapsed = (lotId) => setLotCollapsed((p) => ({ ...p, [lotId]: !p[lotId] }))

  // ── Les factures client du projet ────────────────────────────────────────
  // Rechargées quand le projet change. Paginées, et triées sur l'id, qui est
  // unique : un tri sur un champ non unique fait sauter des lignes et en
  // répéter d'autres entre deux pages.
  useEffect(() => {
    if (!projectId || !canRead) return
    let annule = false
    ;(async () => {
      try {
        const lignes = await lireToutesLesPages((de, a) =>
          supabase
            .from('factures')
            .select('id, lot_id, statut, type, numero, objet, montant_ht')
            .eq('project_id', projectId)
            .order('id', { ascending: true })
            .range(de, a),
        )
        if (!annule) setFactures(lignes || [])
      } catch {
        if (!annule) setFactures([])
      }
    })()
    return () => {
      annule = true
    }
  }, [projectId, canRead])

  // Les factures rattachables, par lot, calculées une fois pour tout l'écran.
  // La clé '__sans_lot__' porte celles du projet sans lot, pour les lignes et
  // les additifs qui n'appartiennent à aucun lot.
  const facturesParLot = useMemo(() => {
    const parLot = { __sans_lot__: facturesRattachables(factures, null) }
    for (const lot of activeLots) parLot[lot.id] = facturesRattachables(factures, lot.id)
    return parLot
  }, [factures, activeLots])

  const facturesDuLot = useCallback(
    (lotId) => facturesParLot[lotId || '__sans_lot__'] || [],
    [facturesParLot],
  )

  // ── Scope KpiBar ('__all__' = somme de tous les lots, lotId = lot unique) ──
  const [kpiScope, setKpiScope] = useState('__all__')
  useEffect(() => {
    if (kpiScope === '__all__') return
    if (!lotsWithRef.some((l) => l.id === kpiScope)) setKpiScope('__all__')
  }, [kpiScope, lotsWithRef])

  // ── Filtres rapides (globaux à tous les lots) ─────────────────────────────
  // La selection groupee. Un Set de CLES, jamais d'objets : une ligne
  // rechargee depuis Supabase est un nouvel objet, et un Set d'objets perdrait
  // la selection a chaque rafraichissement.
  const [selection, setSelection] = useState(() => new Set())
  const estSelectionnee = useCallback((ligne) => selection.has(cleLigne(ligne)), [selection])
  const viderSelection = useCallback(() => setSelection(new Set()), [])
  /**
   * Coche ou decoche un bloc entier.
   *
   * Prend les lignes VISIBLES, jamais toutes celles du bloc : filtrer puis
   * cocher l'en-tete doit donner ce qui est a l'ecran, sinon le filtre ne
   * servirait a rien et on agirait sur des lignes qu'on ne voit pas.
   *
   * Tout coche si une seule manque, tout decoche sinon : c'est le geste
   * attendu quand on en a decoche une par erreur.
   */
  const basculerBloc = useCallback((lignesVisibles) => {
    const cles = (lignesVisibles || []).map(cleLigne)
    setSelection((p) => {
      const n = new Set(p)
      const toutesDedans = cles.length > 0 && cles.every((c) => n.has(c))
      for (const c of cles) {
        if (toutesDedans) n.delete(c)
        else n.add(c)
      }
      return n
    })
  }, [])

  const basculerLigne = useCallback((ligne) => {
    const cle = cleLigne(ligne)
    setSelection((p) => {
      const n = new Set(p)
      if (n.has(cle)) n.delete(cle)
      else n.add(cle)
      return n
    })
  }, [])

  const [filters, setFilters] = useState({
    estimees: false,
    nonPayees: false,
    ecart: false,
    additifs: false,
  })
  const toggleFilter = (k) => setFilters((f) => ({ ...f, [k]: !f[k] }))
  const clearFilters = () =>
    setFilters({ estimees: false, nonPayees: false, ecart: false, additifs: false })
  const anyFilter = filters.estimees || filters.nonPayees || filters.ecart || filters.additifs

  /**
   * On n'agit jamais sur une ligne qu'on ne voit pas.
   *
   * Changer un filtre, de lot, replier un bloc ou un lot fait sortir des
   * lignes de l'ecran. Sans ce vidage, on coche vingt-quatre lignes, on
   * filtre, et l'action groupee ecrit sur des lignes que plus personne ne
   * regarde.
   *
   * La version de devis n'est pas dans la liste : cet onglet n'a pas de
   * selecteur de version, elle se change dans l'onglet Devis, ce qui remonte
   * celui-ci et remet l'etat a zero de lui-meme.
   */
  useEffect(() => {
    viderSelection()
  }, [filters, kpiScope, blocCollapsed, lotCollapsed, viderSelection])

  // ── Chargement ────────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    if (!projectId || refDevisIds.length === 0) {
      setCats([])
      setLines([])
      setMembres([])
      setReel([])
      setFournisseurs([])
      setLoading(false)
      return
    }
    setLoading(true)
    // lireToutesLesPages LEVE, la ou `const { data }` ne levait jamais : sans
    // ce try/catch, une erreur de lecture laisserait le spinner tourner sans
    // fin, et l'ecran n'en dirait rien.
    try {
      const [cR, lR, mR, rR, fR] = await Promise.all([
        supabase
          .from('devis_categories')
          .select('*')
          .in('devis_id', refDevisIds)
          .order('sort_order'),
        lireToutesLesPages(() =>
          supabase
            .from('devis_lines')
            .select('*')
            .in('devis_id', refDevisIds)
            .order('sort_order')
            .order('id'),
        ).then((data) => ({ data })),
        // Paginee elle aussi : un membre manquant ne fait pas d'erreur, il
        // fait un « Fournisseur inconnu » a l'ecran, ce qui est pire.
        lireToutesLesPages(() =>
          supabase
            .from('projet_membres')
            .select('*, contact:contacts(nom, prenom, default_tva)')
            .eq('project_id', projectId)
            .order('id'),
        ).then((data) => ({ data })),
        // Pagine : PostgREST tronque a 1 000 lignes sans le dire, et un projet
        // fourni les depasse. Tri sur id, une cle unique : trier sur une
        // colonne a ex aequo laisse une ligne passer d'une page a l'autre, et
        // elle n'est alors jamais servie.
        lireToutesLesPages(() =>
          supabase.from('budget_reel').select('*').eq('project_id', projectId).order('id'),
        ).then((data) => ({ data })),
        // Triee sur id et non sur nom : le nom n'est pas unique a l'echelle
        // de la pagination, et deux homonymes feraient sauter une page.
        lireToutesLesPages(() =>
          supabase.from('fournisseurs').select('*').eq('org_id', project.org_id).order('id'),
        ).then((data) => ({ data })),
      ])
      setCats(cR.data || [])
      setLines(lR.data || [])
      setMembres(mR.data || [])
      setReel(rR.data || [])
      setFournisseurs(
        [...(fR.data || [])].sort((a, b) => (a.nom || '').localeCompare(b.nom || '')),
      )
    } catch (e) {
      console.error('[BudgetRéel] load:', e?.message || e)
      notify.error(e?.message || "Le budget réel n'a pas pu être lu")
    } finally {
      setLoading(false)
    }
  }, [projectId, refDevisIds, project?.org_id])

  useEffect(() => {
    load()
  }, [load])

  // ── Maps dérivées ─────────────────────────────────────────────────────────

  const reelByLine = useMemo(
    () =>
      Object.fromEntries(
        reel.filter((r) => r.devis_line_id && !r.is_additif).map((r) => [r.devis_line_id, r]),
      ),
    [reel],
  )
  const membreByLine = useMemo(
    () =>
      Object.fromEntries(membres.filter((m) => m.devis_line_id).map((m) => [m.devis_line_id, m])),
    [membres],
  )
  // Le contexte que resolveTiers consomme. Les PERSONNES viennent des membres
  // du projet, pas de toute la table contacts : voir le journal du chantier.
  const contexteTiers = useMemo(
    () => ({
      membreByLine,
      fournisseurById: Object.fromEntries(fournisseurs.map((f) => [f.id, f])),
      contactById: {
        // Les anciens d'abord, les membres actuels ensuite : si quelqu'un est
        // les deux, c'est la fiche de l'equipe qui gagne.
        ...contactsAnciens,
        ...Object.fromEntries(
          membres
            .filter((m) => m.contact_id)
            .map((m) => [
              m.contact_id,
              { nom: m.contact?.nom || m.nom, prenom: m.contact?.prenom || m.prenom },
            ]),
        ),
      },
      devisLineById: Object.fromEntries(lines.map((l) => [l.id, l])),
    }),
    [membreByLine, fournisseurs, membres, lines, contactsAnciens],
  )

  /**
   * Les personnes payees sur ce projet qui ne sont plus dans l'equipe.
   *
   * budget_reel.contact_id pointe sur contacts, pas sur projet_membres : il
   * survit au retrait du membre. Sans cette lecture, un cadreur remplace
   * apres le tournage s'affichait « Personne inconnue » dans la vue qui sert
   * justement a le payer. Le montant ne se perdait pas, le nom si.
   */
  useEffect(() => {
    const dansLEquipe = new Set(membres.map((m) => m.contact_id).filter(Boolean))
    const manquants = [
      ...new Set(reel.map((r) => r.contact_id).filter((id) => id && !dansLEquipe.has(id))),
    ]
    if (manquants.length === 0) {
      setContactsAnciens((p) => (Object.keys(p).length ? {} : p))
      return
    }
    let vivant = true
    supabase
      .from('contacts')
      .select('id, nom, prenom')
      .in('id', manquants)
      .then(({ data, error }) => {
        if (!vivant || error) return
        setContactsAnciens(
          Object.fromEntries((data || []).map((c) => [c.id, { nom: c.nom, prenom: c.prenom }])),
        )
      })
    return () => {
      vivant = false
    }
  }, [reel, membres])

  // devisId → lotId (pour retrouver le lot d'une catégorie/ligne)
  const lotIdByDevisId = useMemo(() => {
    const map = {}
    for (const lot of lotsWithRef) map[refDevisByLot[lot.id].id] = lot.id
    return map
  }, [lotsWithRef, refDevisByLot])

  // cats/lines regroupées par lot (pour le rendu par accordéon)
  const catsByLot = useMemo(() => {
    const map = {}
    for (const c of cats) {
      const lotId = lotIdByDevisId[c.devis_id]
      if (!lotId) continue
      if (!map[lotId]) map[lotId] = []
      map[lotId].push(c)
    }
    return map
  }, [cats, lotIdByDevisId])

  const linesByLot = useMemo(() => {
    const map = {}
    for (const l of lines) {
      const lotId = lotIdByDevisId[l.devis_id]
      if (!lotId) continue
      if (!map[lotId]) map[lotId] = []
      map[lotId].push(l)
    }
    return map
  }, [lines, lotIdByDevisId])

  // Additifs : groupés par lot_id direct (colonne DB) ; lot_id IS NULL → orphelins
  const additifsByLot = useMemo(() => {
    const map = {}
    for (const r of reel) {
      if (!r.is_additif) continue
      const key = r.lot_id || '__orphan__'
      if (!map[key]) map[key] = []
      map[key].push(r)
    }
    return map
  }, [reel])
  const orphanAdditifs = additifsByLot.__orphan__ || []

  /**
   * Les lignes cochees, retrouvees depuis les cles.
   *
   * On part de la selection et non des lignes visibles : la selection est
   * videe des que ce qui est visible change, donc tout ce qu'elle contient
   * est a l'ecran par construction.
   */
  const lignesSelectionnees = useMemo(() => {
    if (selection.size === 0) return []
    const res = []
    for (const l of lines) if (selection.has(cleLigne(l))) res.push(l)
    for (const r of reel) {
      if (!r.is_additif) continue
      const a = { ...r, isAdditif: true }
      if (selection.has(cleLigne(a))) res.push(a)
    }
    return res
  }, [selection, lines, reel])

  // ── Filtres : une ligne passe si tous les filtres actifs sont satisfaits ─
  const lineMatchesFilters = useCallback(
    (line) => {
      if (!anyFilter) return true
      const e = reelByLine[line.id]
      const cp = refCout(line, membreByLine[line.id])
      const isEstimee = !e || e.montant_ht == null
      if (filters.additifs) return false // "Additifs" exclut les lignes devis
      if (filters.estimees && !isEstimee) return false
      if (filters.nonPayees && (isEstimee || e?.paye)) return false
      if (filters.ecart) {
        if (isEstimee || cp <= 0) return false
        const ratio = Math.abs(e.montant_ht - cp) / cp
        if (ratio <= 0.1) return false
      }
      return true
    },
    [anyFilter, filters, reelByLine, membreByLine],
  )
  const additifMatchesFilters = useCallback(
    (a) => {
      if (!anyFilter) return true
      if (filters.additifs) {
        if (filters.nonPayees && a.paye) return false
        return true
      }
      return false
    },
    [anyFilter, filters],
  )

  // ── Mutations ─────────────────────────────────────────────────────────────

  function defaultTvaForLine(line) {
    if (!line) return 0
    const m = membreByLine[line.id]
    if (m && m.contact && Number.isFinite(Number(m.contact?.default_tva))) {
      return Number(m.contact.default_tva)
    }
    if (line.fournisseur_id) {
      const f = fournisseurs.find((x) => x.id === line.fournisseur_id)
      if (f && Number.isFinite(Number(f?.default_tva))) return Number(f.default_tva)
    }
    return 0
  }

  function withAutoValide(fields, existing) {
    const next = { ...fields }
    const alreadyValide = existing?.valide === true
    const setsAmount = Object.prototype.hasOwnProperty.call(fields, 'montant_ht')
    const setsPaye = fields.paye === true
    if (!alreadyValide && next.valide !== false && (setsAmount || setsPaye)) {
      next.valide = true
    }
    return next
  }

  async function saveLineReel(lineId, fieldsRaw) {
    // BUDGET-PERM — sans droit édition, no-op (la RLS bloquerait de toute façon)
    if (!canEdit) return
    const existing = reelByLine[lineId]
    const fields = withAutoValide(fieldsRaw, existing)
    if (existing && !String(existing.id).startsWith('__tmp_')) {
      const upd = { ...existing, ...fields }
      setReel((p) => p.map((r) => (r.id === existing.id ? upd : r)))
      const { error } = await supabase.from('budget_reel').update(fields).eq('id', existing.id)
      if (error) {
        console.error('[BudgetRéel] update:', error.message)
        setReel((p) => p.map((r) => (r.id === existing.id ? existing : r)))
      }
    } else {
      const line = lines.find((l) => l.id === lineId)
      const cat = cats.find((c) => c.id === line?.category_id)
      const lotId = lotIdByDevisId[line?.devis_id] || null
      const payload = {
        project_id: projectId,
        devis_line_id: lineId,
        lot_id: lotId, // ← nouveau : synchronise avec le lot du devis parent
        bloc_name: cat?.name ?? '',
        // Le regime de la ligne de devis voyage avec elle. Sans lui, la ligne
        // de budget reel naissait sans regime, le trigger lui donnait la
        // nature « sans_tiers » faute de mieux, et un fournisseur bien
        // identifie s'affichait « Sans tiers » dans la vue par tiers.
        regime: line?.regime ?? null,
        montant_ht: 0,
        tva_rate: defaultTvaForLine(line),
        valide: false,
        paye: false,
        is_additif: false,
        description: line?.produit || '',
        ...fields,
      }
      const tempId = `__tmp_${lineId}`
      setReel((p) => [...p.filter((r) => r.id !== tempId), { ...payload, id: tempId }])

      const { data, error } = await supabase.from('budget_reel').insert(payload).select().single()

      if (!error && data) {
        setReel((p) => p.map((r) => (r.id === tempId ? data : r)))
        return
      }

      console.warn('[BudgetRéel] insert failed, trying fallback:', error?.message)
      const { data: found } = await supabase
        .from('budget_reel')
        .select('*')
        .eq('project_id', projectId)
        .eq('devis_line_id', lineId)
        .eq('is_additif', false)
        .maybeSingle()

      if (found) {
        const upd = { ...found, ...fields }
        setReel((p) => p.map((r) => (r.id === tempId ? upd : r)))
        await supabase.from('budget_reel').update(fields).eq('id', found.id)
        setReel((p) => p.map((r) => (r.id === tempId ? { ...upd, id: found.id } : r)))
      } else {
        console.error('[BudgetRéel] échec définitif:', error?.message)
        setReel((p) => p.filter((r) => r.id !== tempId))
      }
    }
  }

  async function clearLineReel(lineId) {
    if (!canEdit) return
    const existing = reelByLine[lineId]
    if (!existing) return
    setReel((p) => p.filter((r) => r.id !== existing.id))
    if (String(existing.id).startsWith('__tmp_')) return
    const { error } = await supabase.from('budget_reel').delete().eq('id', existing.id)
    if (error) {
      console.error('[BudgetRéel] clear:', error.message)
      setReel((p) => [...p, existing])
    }
  }

  async function confirmLineAtPrevu(lineId) {
    if (!canEdit) return
    const line = lines.find((l) => l.id === lineId)
    if (!line) return
    const cp = refCout(line, membreByLine[lineId])
    await saveLineReel(lineId, { montant_ht: cp })
  }

  async function confirmBlocAtPrevu(catId) {
    if (!canEdit) return
    const targets = lines
      .filter((l) => l.category_id === catId)
      .filter((l) => {
        const e = reelByLine[l.id]
        return !e || e.montant_ht == null
      })
    for (const l of targets) {
      const cp = refCout(l, membreByLine[l.id])
      await saveLineReel(l.id, { montant_ht: cp })
    }
  }

  // Un additif est créé depuis un bloc (catId) → on récupère le lot_id via le devis du bloc
  async function addAdditif(catId) {
    if (!canEdit) return
    const cat = cats.find((c) => c.id === catId)
    const lotId = lotIdByDevisId[cat?.devis_id] || null
    const { data } = await supabase
      .from('budget_reel')
      .insert({
        project_id: projectId,
        lot_id: lotId,
        bloc_name: cat?.name || '',
        montant_ht: 0,
        tva_rate: 0,
        valide: false,
        paye: false,
        qonto_ok: false,
        is_additif: true,
        description: '',
        fournisseur: '',
      })
      .select()
      .single()
    if (data) setReel((p) => [...p, data])
  }

  async function updateAdditif(id, fieldsRaw) {
    if (!canEdit) return
    const existing = reel.find((r) => r.id === id)
    const fields = withAutoValide(fieldsRaw, existing)
    setReel((p) => p.map((r) => (r.id === id ? { ...r, ...fields } : r)))
    await supabase.from('budget_reel').update(fields).eq('id', id)
  }

  async function deleteAdditif(id) {
    if (!canEdit) return
    if (!confirm('Supprimer cet additif ?')) return
    await supabase.from('budget_reel').delete().eq('id', id)
    setReel((p) => p.filter((r) => r.id !== id))
  }

  async function applyFournisseurToBloc(currentLineId, fournisseurId, nomNouveau) {
    if (!canEdit) return
    let fId = fournisseurId
    if (!fId && nomNouveau) {
      const { data, error } = await supabase
        .from('fournisseurs')
        .insert({ nom: nomNouveau, org_id: project.org_id })
        .select()
        .single()
      if (error) {
        console.error('[Fournisseur] create:', error)
        return
      }
      setFournisseurs((p) => [...p, data].sort((a, b) => a.nom.localeCompare(b.nom)))
      fId = data.id
    }
    const currentLine = lines.find((l) => l.id === currentLineId)
    if (!currentLine) return
    const targetIds = lines
      .filter((l) => l.category_id === currentLine.category_id)
      .filter((l) => !CATS_HUMAINS.includes(l.regime))
      .filter((l) => l.id === currentLineId || !l.fournisseur_id)
      .map((l) => l.id)
    setLines((p) => p.map((l) => (targetIds.includes(l.id) ? { ...l, fournisseur_id: fId } : l)))
    const { error } = await supabase
      .from('devis_lines')
      .update({ fournisseur_id: fId })
      .in('id', targetIds)
    if (error) {
      console.error('[Fournisseur] bulk assign:', error)
      load()
    }
  }

  async function selectFournisseur(lineId, fournisseurId, nomNouveau) {
    if (!canEdit) return
    let fId = fournisseurId
    if (!fId && nomNouveau) {
      const { data, error } = await supabase
        .from('fournisseurs')
        .insert({ nom: nomNouveau, org_id: project.org_id })
        .select()
        .single()
      if (error) {
        console.error('[Fournisseur] create:', error)
        return
      }
      setFournisseurs((p) => [...p, data].sort((a, b) => a.nom.localeCompare(b.nom)))
      fId = data.id
    }
    setLines((p) => p.map((l) => (l.id === lineId ? { ...l, fournisseur_id: fId } : l)))
    const { error } = await supabase
      .from('devis_lines')
      .update({ fournisseur_id: fId })
      .eq('id', lineId)
    if (error) {
      console.error('[Fournisseur] assign:', error)
      setLines((p) => p.map((l) => (l.id === lineId ? { ...l, fournisseur_id: null } : l)))
    }
  }

  /** Cree le fournisseur si le choix en porte le nom sans identifiant. */
  async function resoudreFournisseur(choix) {
    if (choix?.id) return choix.id
    if (!choix?.nom) return null
    const { data, error } = await supabase
      .from('fournisseurs')
      .insert({ nom: choix.nom, org_id: project.org_id })
      .select()
      .single()
    if (error) {
      // L'unicite du nom par organisation est posee en base. Un homonyme a la
      // casse ou aux espaces pres rend donc un 23505, et jusqu'ici le menu se
      // fermait sur une cellule vide sans rien expliquer. Le garde-fou de
      // l'interface ne couvre pas le cas : il compare sans les accents, donc
      // il masque « Créer » pour CINÉCOM face a CINECOM, que la base
      // accepterait, et le laisse pour d'autres ecarts.
      if (error.code === '23505') {
        const existant = fournisseurs.find(
          (f) => (f.nom || '').trim().toLowerCase() === choix.nom.trim().toLowerCase(),
        )
        notify.error(
          existant
            ? `« ${existant.nom} » existe déjà. Choisis-le dans la liste.`
            : `Un fournisseur porte déjà ce nom. Cherche « ${choix.nom} » dans la liste.`,
        )
      } else {
        notify.error(error.message || "Le fournisseur n'a pas pu être créé")
      }
      return null
    }
    setFournisseurs((p) => [...p, data].sort((a, b) => a.nom.localeCompare(b.nom)))
    return data.id
  }

  /**
   * Poser ou retirer le tiers d'une ligne.
   *
   * Une PERSONNE va dans budget_reel, et suppose donc une saisie existante.
   * Un FOURNISSEUR va dans budget_reel quand la saisie existe, sinon dans
   * devis_lines comme avant : creer la ligne de budget reel juste pour y
   * poser un tiers la compterait comme saisie et remplacerait son cout prevu
   * par zero dans la projection.
   */
  async function selectTiers(lineId, choix) {
    if (!canEdit) return
    const entry = reelByLine[lineId]

    if (!choix) {
      if (entry) await saveLineReel(lineId, { fournisseur_id: null, contact_id: null })
      await selectFournisseur(lineId, null, null)
      return
    }

    if (choix.type === 'contact') {
      if (!entry) return // le selecteur ne le propose pas dans ce cas
      await saveLineReel(lineId, payloadTiers(choix))
      return
    }

    const fId = await resoudreFournisseur(choix)
    if (!fId) return
    if (entry) await saveLineReel(lineId, payloadTiers({ ...choix, id: fId }))
    else await selectFournisseur(lineId, fId, null)
  }

  /** Le meme choix sur les autres lignes vides du bloc. */
  async function applyTiersToBloc(currentLineId, choix) {
    if (!canEdit) return
    if (choix?.type === 'contact') {
      // Une personne ne s'applique pas en lot : chaque ligne humaine a son
      // propre prestataire, et les ecraser en bloc serait irreversible.
      await selectTiers(currentLineId, choix)
      return
    }
    const fId = await resoudreFournisseur(choix)
    if (!fId) return
    await applyFournisseurToBloc(currentLineId, fId, null)
  }

  // ── KPIs : fonction paramétrable (projet entier OU lot spécifique) ─────
  // Passer un scope { lotId } filtre lines/additifs pour ce lot uniquement.
  // Passer null retourne les KPIs globaux (toutes lignes, tous additifs).
  function computeKpis(scope) {
    const scopedLines = scope?.lotId ? linesByLot[scope.lotId] || [] : lines
    const scopedAdditifs = scope?.lotId
      ? additifsByLot[scope.lotId] || []
      : reel.filter((r) => r.is_additif)
    const scopedRefDevis = scope?.lotId ? refDevisByLot[scope.lotId] : null // résolu plus bas pour le mode global

    let coutPrevu = 0
    let coutReelConfirme = 0
    let coutReelProjete = 0
    let nbLignes = 0
    let nbLignesSaisies = 0
    let resteRegler = 0
    // Ce qui n'est rattache a aucune facture client. Suit le scope de lot,
    // comme ses voisins : en scope lot, c'est le non rattache de ce lot.
    let nonRattache = 0
    let tvaRecuperable = 0

    // Ce que la cascade consomme : le montant projete de chaque ligne, avec son
    // regime. L'interne n'est pas un cout, c'est du benefice : cascade() les
    // separe, et coutReelProjete ci-dessus continue de tout additionner pour
    // les ecrans qui n'ont pas encore ete reprise.
    const lignesCascade = []
    const lignesCascadePrevu = []

    for (const line of scopedLines) {
      const cp = refCout(line, membreByLine[line.id])
      coutPrevu += cp
      nbLignes += 1
      const e = reelByLine[line.id]
      const isSaisie = Boolean(e) && e.montant_ht != null
      if (isSaisie) {
        nbLignesSaisies += 1
        coutReelConfirme += e.montant_ht
        coutReelProjete += e.montant_ht
        // estCoutExterne : l'interne ne sort pas de la societe, donc il
        // n'est du a personne. La spec chiffre le cas : « son total du passe
        // de 2 960,17 € a 2 160,17 € ».
        if (!e.paye && e.montant_ht > 0 && estCoutExterne(line.regime)) {
          resteRegler += e.montant_ht
        }
        tvaRecuperable += ((e.montant_ht || 0) * (Number(e.tva_rate) || 0)) / 100
        // rattachementDeLaLigne, et pas un simple test sur facture_id : un
        // lot a facture unique rattache implicitement, et compter ces lignes
        // comme non rattachees annoncerait un travail qui n'existe pas.
        //
        // estCoutExterne, comme resteRegler trois lignes plus haut et comme
        // « Couts rattaches » cote Factures : l'interne ne sort pas de la
        // societe, donc il n'y a rien a rattacher a une facture. Sans ce
        // filtre, la barre annoncait « Non rattache 5 910 € », on rattachait
        // tout, et la page Factures ajoutait 0 € : deux nombres qu'on ne
        // pouvait pas reconcilier.
        // e.lot_id, et non line.lot_id : une ligne de devis ne porte pas de
        // lot, c'est la saisie du reel qui le porte. Avec line.lot_id, en
        // scope global chaque ligne tombait sur les factures SANS lot, dont
        // il n'y en a qu'une, donc tout paraissait implicitement rattache et
        // le compteur restait a zero.
        if (
          estCoutExterne(line.regime) &&
          !rattachementDeLaLigne(e, facturesDuLot(e.lot_id ?? null)).factureId
        ) {
          nonRattache += e.montant_ht || 0
        }
      } else {
        coutReelProjete += cp
      }
      // Le regime vit sur la ligne de devis, pas sur la saisie du reel.
      lignesCascade.push({
        regime: line.regime,
        montant_ht: isSaisie ? e.montant_ht : cp,
      })
      lignesCascadePrevu.push({ regime: line.regime, montant_ht: cp })
    }
    for (const a of scopedAdditifs) {
      coutReelConfirme += a.montant_ht || 0
      coutReelProjete += a.montant_ht || 0
      if (!a.paye && estCoutExterne(a.regime)) resteRegler += a.montant_ht || 0
      if (
        estCoutExterne(a.regime) &&
        !rattachementDeLaLigne(a, facturesDuLot(a.lot_id ?? null)).factureId
      ) {
        nonRattache += a.montant_ht || 0
      }
      tvaRecuperable += ((a.montant_ht || 0) * (Number(a.tva_rate) || 0)) / 100
      lignesCascade.push({ regime: a.regime, montant_ht: a.montant_ht })
      lignesCascadePrevu.push({ regime: a.regime, montant_ht: a.montant_ht })
    }

    // Vente HT :
    // - Mode lot : via refDevisByLot + cats/lines de ce lot.
    // - Mode global : somme des ventes de chaque lot (additive).
    let venteHT = 0
    let tvaRate = 20
    let acomptePct = 30
    let globalAdj = {
      marge_globale_pct: 0,
      assurance_pct: 0,
      remise_globale_pct: 0,
      remise_globale_montant: 0,
    }

    if (scopedRefDevis) {
      // Lot : calcul direct sur refDevis de ce lot
      const lotCats = catsByLot[scope.lotId] || []
      const catDansMarge = {}
      for (const c of lotCats) catDansMarge[c.id] = c.dans_marge !== false
      const synthLines = scopedLines
        .filter((l) => l.use_line)
        .map((l) => ({
          ...l,
          dans_marge: catDansMarge[l.category_id] !== false,
        }))
      globalAdj = {
        marge_globale_pct: Number(scopedRefDevis.marge_globale_pct) || 0,
        assurance_pct: Number(scopedRefDevis.assurance_pct) || 0,
        remise_globale_pct: Number(scopedRefDevis.remise_globale_pct) || 0,
        remise_globale_montant: Number(scopedRefDevis.remise_globale_montant) || 0,
      }
      tvaRate = Number(scopedRefDevis.tva_rate) || 20
      acomptePct = Number(scopedRefDevis.acompte_pct) || 30
      const synth = calcSynthese(synthLines, tvaRate, acomptePct, TAUX_DEFAUT, globalAdj)
      venteHT = synth.totalHTFinal
    } else {
      // Global : additionne les ventes HT de chaque lot
      for (const lot of lotsWithRef) {
        const rd = refDevisByLot[lot.id]
        const lotCats = catsByLot[lot.id] || []
        const lotLines = linesByLot[lot.id] || []
        const catDansMarge = {}
        for (const c of lotCats) catDansMarge[c.id] = c.dans_marge !== false
        const synthLines = lotLines
          .filter((l) => l.use_line)
          .map((l) => ({
            ...l,
            dans_marge: catDansMarge[l.category_id] !== false,
          }))
        const adj = {
          marge_globale_pct: Number(rd.marge_globale_pct) || 0,
          assurance_pct: Number(rd.assurance_pct) || 0,
          remise_globale_pct: Number(rd.remise_globale_pct) || 0,
          remise_globale_montant: Number(rd.remise_globale_montant) || 0,
        }
        const synth = calcSynthese(
          synthLines,
          Number(rd.tva_rate) || 20,
          Number(rd.acompte_pct) || 30,
          TAUX_DEFAUT,
          adj,
        )
        venteHT += synth.totalHTFinal
      }
      // TVA : on applique le taux du premier refDevis (tous les lots devraient partager le même taux en pratique)
      tvaRate = Number(refDevisByLot[lotsWithRef[0]?.id]?.tva_rate) || 20
    }

    // La cascade : Vente - Couts externes = Marge brute, dont Interne et Reste.
    const casc = cascade(lignesCascade, venteHT)

    const tvaCollectee = (venteHT * tvaRate) / 100
    const tvaAReverser = Math.max(0, tvaCollectee - tvaRecuperable)
    const ecartCout = coutReelProjete - coutPrevu
    // Par la cascade, comme la marge reelle. Sans cela les deux nombres
    // affiches cote a cote n'avaient pas la meme formule : le prevu comptait
    // l'interne comme un cout, le reel non, et l'ecran annonçait une marge
    // meilleure que prevue au moment precis ou rien n'avait ete saisi.
    const margePrevue = cascade(lignesCascadePrevu, venteHT).margeBrute
    const margeReelle = venteHT - coutReelProjete
    const deltaMarge = margeReelle - margePrevue
    const avancement = coutPrevu > 0 ? (coutReelConfirme / coutPrevu) * 100 : 0
    // Ni « reste a engager » quand tout est confirme, ni 0 € quand on
    // depasse : resteOuEconomie nomme ce que le nombre est.
    const ecartEngage = resteOuEconomie(coutPrevu, coutReelConfirme, nbLignes, nbLignesSaisies)
    const resteAEngager = ecartEngage.type === 'reste' ? ecartEngage.montant : 0

    return {
      venteHT,
      coutsExternes: casc.coutsExternes,
      margeBrute: casc.margeBrute,
      interne: casc.interne,
      resteMarge: casc.reste,
      pctMargeBrute: casc.pctMargeBrute,
      coutPrevu,
      coutReelConfirme,
      coutReelProjete,
      margePrevue,
      margeReelle,
      deltaMarge,
      ecartCout,
      avancement,
      resteAEngager,
      ecartEngage,
      resteRegler,
      nonRattache,
      nbLignes,
      nbLignesSaisies,
      tvaCollectee,
      tvaRecuperable,
      tvaAReverser,
    }
  }

  // KPIs globaux (projet entier) — on les garde toujours sous la main pour d'autres usages
  const globalKpis = useMemo(
    () => computeKpis(null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      lines,
      reel,
      reelByLine,
      // Sans ca, le compteur du non rattache reste fige au premier rendu :
      // les factures arrivent apres, par une requete.
      facturesParLot,
      membreByLine,
      lotsWithRef,
      refDevisByLot,
      catsByLot,
      linesByLot,
      additifsByLot,
    ],
  )

  // Les KPI de chaque lot etaient calcules DANS le corps du rendu, un appel
  // complet par lot et par rendu, en plus des deux memos qui encadrent celui-ci.
  // Le moindre clic relancait l'ensemble, et la colonne de rattachement a venir
  // ajoutera un parcours de plus. Memes dependances que globalKpis, parce que
  // c'est la meme fonction.
  const kpisParLot = useMemo(
    () => {
      const table = {}
      for (const lot of lotsWithRef) table[lot.id] = computeKpis({ lotId: lot.id })
      return table
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      lines,
      reel,
      reelByLine,
      // Sans ca, le compteur du non rattache reste fige au premier rendu :
      // les factures arrivent apres, par une requete.
      facturesParLot,
      membreByLine,
      lotsWithRef,
      refDevisByLot,
      catsByLot,
      linesByLot,
      additifsByLot,
    ],
  )

  // KPIs affichés dans la barre principale — dépendent du scope choisi par l'utilisateur
  const displayedKpis = useMemo(
    () => (kpiScope === '__all__' ? globalKpis : computeKpis({ lotId: kpiScope })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      kpiScope,
      globalKpis,
      lines,
      reel,
      reelByLine,
      // Sans ca, le compteur du non rattache reste fige au premier rendu :
      // les factures arrivent apres, par une requete.
      facturesParLot,
      membreByLine,
      lotsWithRef,
      refDevisByLot,
      catsByLot,
      linesByLot,
      additifsByLot,
    ],
  )

  // refDevis pour le header de la KpiBar :
  // - scope lot : on prend le refDevis de ce lot (on voit "Devis V{n}" exact)
  // - scope agrégé : on prend celui du premier lot (indicatif, on sait qu'on somme)
  const displayedHeaderRefDevis = useMemo(() => {
    if (kpiScope !== '__all__') {
      const rd = refDevisByLot[kpiScope]
      if (rd) return rd
    }
    const firstRef = lotsWithRef[0] ? refDevisByLot[lotsWithRef[0].id] : null
    if (firstRef) return firstRef
    return { version_number: '?', status: '' }
  }, [kpiScope, lotsWithRef, refDevisByLot])

  // ── Scope : lots visibles + données RecapPaiements filtrées ───────────────
  // En mode agrégé, on garde strictement le comportement actuel.
  // En mode lot, on ne rend que ce lot, et on filtre lines/reel en amont
  // de RecapPaiements pour qu'il ne groupe que les lignes & additifs du lot.
  const visibleLots = useMemo(
    () => (kpiScope === '__all__' ? lotsWithRef : lotsWithRef.filter((l) => l.id === kpiScope)),
    [kpiScope, lotsWithRef],
  )
  const recapData = useMemo(() => {
    if (kpiScope === '__all__') return { lines, reel }
    const scopedLineIds = new Set((linesByLot[kpiScope] || []).map((l) => l.id))
    return {
      lines: lines.filter((l) => scopedLineIds.has(l.id)),
      reel: reel.filter((r) => {
        if (r.is_additif) return r.lot_id === kpiScope
        // devis_line_id, PAS line_id : la colonne line_id n'existe pas dans
        // budget_reel, donc ce filtre ecartait TOUTE ligne non-additive des
        // qu'on regardait un lot, et le recap ne montrait que les additifs.
        return scopedLineIds.has(r.devis_line_id)
      }),
    }
  }, [kpiScope, lines, reel, linesByLot])

  /**
   * Ce que la vue par tiers consomme : une ligne par ligne de devis, plus les
   * additifs. Les lignes sans saisie y figurent a leur cout prevu, marquees
   * « estime » : ce qu'on devra reste de l'argent qu'on devra, et les cacher
   * ferait mentir le total de la vue.
   */
  const lignesParTiers = useMemo(() => {
    const dessus = recapData.lines.map((line) => {
      const e = reelByLine[line.id]
      const prevu = refCout(line, membreByLine[line.id])
      return {
        id: line.id,
        isAdditif: false,
        devis_line_id: line.id,
        regime: line.regime,
        description: line.produit,
        bloc_name: cats.find((c) => c.id === line.category_id)?.name || '',
        fournisseur_id: e?.fournisseur_id,
        contact_id: e?.contact_id,
        tiers_nature: e?.tiers_nature,
        // prevu et montant_ht sont deux colonnes distinctes de la vue : les
        // confondre melangeait du prevu et du reel sous un seul nombre, qui
        // n'etait ni l'un ni l'autre.
        prevu,
        montant_ht: e?.montant_ht ?? prevu,
        // defaultTvaForLine, pas 20 : il rend 0 quand le tiers n'a pas de
        // taux connu, et c'est ce 0 que les totaux de TVA utilisent. Annoncer
        // 20 % ici aurait fait dire a la vue l'inverse de l'en-tete.
        tva_rate: e?.tva_rate ?? defaultTvaForLine(line),
        facture_fournisseur_statut: e?.facture_fournisseur_statut || 'attendue',
        paye: Boolean(e?.paye),
        estime: !e,
      }
    })
    // Un additif n'a pas de cout prevu : il est hors devis par definition,
    // donc son prevu est son montant, et son ecart est nul.
    const additifs = recapData.reel
      .filter((r) => r.is_additif)
      .map((r) => ({
        ...r,
        isAdditif: true,
        estime: false,
        prevu: r.montant_ht,
        tva_rate: r.tva_rate ?? 0,
        facture_fournisseur_statut: r.facture_fournisseur_statut || 'attendue',
      }))
    return [...dessus, ...additifs]
  }, [recapData, reelByLine, membreByLine, cats])

  /**
   * Poser les memes champs sur toutes les lignes d'un tiers, et/ou repartir
   * un total sur elles.
   *
   * Une seule fonction la ou il y en avait six : chaque ligne porte deja son
   * identite (isAdditif), donc la distinction personne/fournisseur qui
   * doublait chaque handler n'a plus lieu d'etre.
   *
   * ELLE NE CREE AUCUNE LIGNE DE BUDGET REEL. Le groupe « Sans tiers » peut
   * contenir toutes les lignes du devis : un clic y creait vingt-six lignes
   * au cout prevu, que withAutoValide passait en « valide », et l'ecran
   * sautait de « 0/26 confirmees » a « 26/26 » sans que personne n'ait saisi
   * quoi que ce soit. C'est le cout exact que le choix du tiers avait refuse
   * de payer, revenu par la porte des actions de groupe.
   *
   * Et elle demande confirmation au-dela de TROIS lignes : repartir un total
   * reecrit des montants d'argent, sans annulation possible.
   */
  /**
   * Le cout reel d'UNE ligne, pose depuis la vue par tiers.
   *
   * Le total d'un tiers s'y modifiait deja, mais il se repartit au prorata sur
   * toutes ses lignes. Quand une seule a bouge (une location negociee parce
   * qu'on paie autre chose au meme prestataire), le prorata repartait l'ecart
   * sur des lignes qui n'avaient pas change. Ici on ecrit la ligne visee, et
   * rien d'autre.
   *
   * Aucune replication n'est necessaire : les deux vues lisent le meme etat
   * `reel`, donc la vue par poste se met a jour en meme temps.
   */
  async function setMontantLigne(ligne, montant) {
    if (!canEdit) return
    if (!Number.isFinite(montant) || montant < 0) return
    const champs = { montant_ht: montant }
    if (ligne?.isAdditif) await updateAdditif(ligne.id, champs)
    else await saveLineReel(ligne.id, champs)
  }

  /**
   * La facture a laquelle UNE ligne se rattache.
   *
   * N'ecrit que `facture_id` : ni montant, ni validation, ni paiement. Un
   * rattachement est une information sur une depense qui existe deja, jamais
   * la confirmation de cette depense.
   */
  async function setFactureLigne(ligne, factureId) {
    if (!canEdit) return
    const champs = { facture_id: factureId || null }
    if (ligne?.isAdditif) await updateAdditif(ligne.id, champs)
    else await saveLineReel(ligne.id, champs)
  }

  /**
   * Le rattachement d'un groupe de lignes, en une fois.
   *
   * Prend une LISTE DE LIGNES, jamais un identifiant de bloc ou de lot : les
   * boutons de bloc et de lot ne sont que deux facons de constituer cette
   * liste, et une selection manuelle en sera une troisieme sans toucher a ce
   * chemin d'ecriture.
   *
   * Ne passe pas par setGroupe, qui cree des lignes et confirme des montants.
   */
  async function rattacherLeGroupe(lignesDuGroupe, factureId) {
    if (!canEdit) return
    const cibles = lignesARattacher(lignesDuGroupe, reelByLine, factures)
    if (cibles.length === 0) {
      notify.error('Aucune ligne saisie à rattacher dans ce groupe.')
      return
    }
    if (cibles.length > 3) {
      const cible = factureId ? factures.find((f) => f.id === factureId) : null
      const ident = cible ? identiteFacture(cible) : null
      const nom = ident
        ? `${ident.titre}${ident.detail ? ` (${ident.detail})` : ''}`
        : 'aucune facture'
      const ok = await confirm({
        title: 'Rattacher les coûts',
        message: `Rattacher ${cibles.length} coûts à ${nom} ?`,
        confirmLabel: 'Rattacher',
      })
      if (!ok) return
    }
    for (const ligne of cibles) await setFactureLigne(ligne, factureId)
    notify.success(
      cibles.length === 1 ? '1 coût rattaché.' : `${cibles.length} coûts rattachés.`,
    )
  }

  /**
   * Le meme tiers sur toutes les lignes cochees.
   *
   * `cibleTiers` ecarte ce que `selectTiers` ne saurait pas traiter : un
   * contact ne s'ecrit que sur une ligne deja saisie, ou la fonction sort
   * sans rien faire. Sans ce partage, dix lignes cochees, trois ecrites, et
   * l'ecran dirait « fait ».
   */
  async function tiersGroupe(choix) {
    if (!canEdit) return
    const { cibles, ignorees } = cibleTiers(lignesSelectionnees, reelByLine, choix)
    if (cibles.length === 0) {
      notify.error(phraseResultat('', ignorees, 'poser un tiers'))
      viderSelection()
      return
    }
    if (cibles.length > 3) {
      const nom = choix?.nom || choix?.label || 'ce tiers'
      const ok = await confirm({
        title: 'Poser le tiers',
        message: `Poser ${nom} sur ${cibles.length} lignes ?`,
        confirmLabel: 'Poser',
      })
      if (!ok) return
    }
    // Le fournisseur se resout UNE fois. Un choix « creer » n'a pas d'id :
    // resolu dans la boucle, il tentait un INSERT par ligne, et l'unicite du
    // nom par organisation renvoyait un 23505 a chaque tour. Cinq lignes
    // donnaient une ecriture, quatre toasts d'erreur, et un succes annoncant
    // cinq.
    let aPoser = choix
    if (choix?.type === 'fournisseur') {
      const fId = await resoudreFournisseur(choix)
      if (!fId) return
      aPoser = { ...choix, id: fId }
    }
    for (const ligne of cibles) await selectTiers(ligne.id, aPoser)
    notify.success(
      phraseResultat(
        `${cibles.length} tiers pos${cibles.length > 1 ? 'és' : 'é'}`,
        ignorees,
        'poser un tiers',
      ),
    )
    viderSelection()
  }

  /**
   * La meme facture sur toutes les lignes cochees.
   *
   * Ne delegue PAS a `rattacherLeGroupe`, qui refiltre par `lignesARattacher`
   * et ecarterait les lignes deja rattachees : sur un projet qui avance, elles
   * sont la majorite, et le bouton n'aurait rien a faire. Une selection dit
   * « ces lignes-la », changement de facture compris. Le chemin d'ecriture,
   * lui, reste le meme : `setFactureLigne`.
   */
  async function factureGroupe(factureId) {
    if (!canEdit) return
    const { cibles, ignorees } = cibleFacturer(lignesSelectionnees, reelByLine)
    if (cibles.length === 0) {
      notify.error(phraseResultat('', ignorees, 'rattacher'))
      viderSelection()
      return
    }
    if (cibles.length > 3) {
      const cible = factureId ? factures.find((f) => f.id === factureId) : null
      const ident = cible ? identiteFacture(cible) : null
      const nom = ident
        ? `${ident.titre}${ident.detail ? ` (${ident.detail})` : ''}`
        : 'aucune facture'
      const ok = await confirm({
        title: 'Rattacher les coûts',
        message: `Rattacher ${cibles.length} coûts à ${nom} ?`,
        confirmLabel: 'Rattacher',
      })
      if (!ok) return
    }
    for (const ligne of cibles) await setFactureLigne(ligne, factureId)
    notify.success(
      phraseResultat(
        `${cibles.length} coût${cibles.length > 1 ? 's' : ''} rattaché${cibles.length > 1 ? 's' : ''}`,
        ignorees,
        'rattacher',
      ),
    )
    viderSelection()
  }

  /**
   * Valider au cout prevu toutes les lignes estimees cochees.
   *
   * La confirmation nomme LE NOMBRE ET LA SOMME. Le bouton de bloc se
   * contente du nombre parce qu'il ne quitte pas un bloc ; une selection
   * traverse les blocs, et « 7 lignes » ne dit pas si c'est 400 € ou
   * 40 000 €. C'est de l'argent qu'on inscrit comme reel.
   */
  async function validerGroupe() {
    if (!canEdit) return
    const { cibles, ignorees } = cibleValider(lignesSelectionnees, reelByLine)
    if (cibles.length === 0) {
      notify.error(phraseResultat('', ignorees, 'valider'))
      viderSelection()
      return
    }
    const total = totalAValider(cibles, (l) => refCout(l, membreByLine[l.id]))
    const n = cibles.length
    const ok = await confirm({
      title: 'Valider au coût prévu',
      message:
        `Confirmer ${n} ligne${n > 1 ? 's' : ''} au coût prévu ? ` +
        `${fmtEur(total)} ${n > 1 ? 'seront écrits' : 'sera écrit'}.`,
      confirmLabel: 'Valider',
    })
    if (!ok) return
    for (const ligne of cibles) await confirmLineAtPrevu(ligne.id)
    notify.success(
      phraseResultat(`${n} ligne${n > 1 ? 's' : ''} validée${n > 1 ? 's' : ''}`, ignorees, 'valider'),
    )
    viderSelection()
  }

  /**
   * Marquer payees les lignes cochees.
   *
   * MARQUE, ne bascule pas : `paye: true`, jamais `paye: !paye`. Une
   * selection melangee deviendrait sinon moitie payee moitie non, au hasard
   * de son etat de depart. Basculer une ligne reste possible par sa pastille.
   */
  async function payerGroupe() {
    if (!canEdit) return
    const { cibles, ignorees } = ciblePayer(lignesSelectionnees, reelByLine)
    if (cibles.length === 0) {
      notify.error(phraseResultat('', ignorees, 'marquer payé'))
      viderSelection()
      return
    }
    const n = cibles.length
    if (n > 3) {
      const ok = await confirm({
        title: 'Marquer payé',
        message: `Marquer ${n} lignes payées ?`,
        confirmLabel: 'Marquer payé',
      })
      if (!ok) return
    }
    for (const ligne of cibles) {
      if (ligne.isAdditif) {
        await updateAdditif(ligne.id, { paye: true })
      } else {
        const e = reelByLine[ligne.id]
        await saveLineReel(ligne.id, {
          paye: true,
          montant_ht: e?.montant_ht ?? 0,
          valide: e?.valide ?? false,
          tva_rate: e?.tva_rate ?? 20,
        })
      }
    }
    notify.success(
      phraseResultat(
        `${n} ligne${n > 1 ? 's' : ''} marquée${n > 1 ? 's' : ''} payée${n > 1 ? 's' : ''}`,
        ignorees,
        'marquer payé',
      ),
    )
    viderSelection()
  }

  async function setGroupe(lignesDuGroupe, fields, libelle, totalAReparti) {
    if (!canEdit) return

    // Seules les lignes qui existent deja. Une ligne estimee n'a rien a
    // confirmer, et la saisir ici serait une decision prise a la place de
    // Hugo sur un montant qu'il n'a pas vu.
    const cibles = (lignesDuGroupe || []).filter((l) => l.isAdditif || reelByLine[l.id])
    const ignorees = (lignesDuGroupe || []).length - cibles.length
    if (cibles.length === 0) {
      notify.error(
        ignorees > 0
          ? "Aucun montant n'est encore saisi sur ces lignes : saisis-les d'abord."
          : 'Rien à modifier.',
      )
      return
    }

    if (cibles.length > 3) {
      const quoi =
        totalAReparti !== undefined && totalAReparti !== null
          ? `Répartir ${fmtEur(totalAReparti)} sur ${cibles.length} lignes ?`
          : `${libelle || 'Appliquer ce changement'} sur ${cibles.length} lignes ?`
      if (!confirm(`${quoi}\nCette action ne peut pas être annulée.`)) return
    }

    // Le prorata se fait sur les montants deja saisis. L'ancien code
    // melangeait des euros et des 1 dans le meme vecteur de poids, donc une
    // ligne a 0 € pesait autant qu'une ligne a 1 €.
    let parts = null
    if (totalAReparti !== undefined && totalAReparti !== null) {
      const poids = cibles.map((l) => Math.max(0, Number(l.montant_ht) || 0))
      const somme = poids.reduce((s, w) => s + w, 0)
      parts = cibles.map((_, i) =>
        somme > 0 ? poids[i] / somme : 1 / cibles.length,
      )
    }

    for (let i = 0; i < cibles.length; i++) {
      const l = cibles[i]
      const champs = { ...(fields || {}) }
      if (parts) champs.montant_ht = Math.round(totalAReparti * parts[i] * 100) / 100
      if (l.isAdditif) await updateAdditif(l.id, champs)
      else await saveLineReel(l.id, champs)
    }

    if (ignorees > 0) {
      notify.info?.(
        `${ignorees} ligne${ignorees > 1 ? 's' : ''} sans montant saisi ${ignorees > 1 ? 'ont' : 'a'} été laissée${ignorees > 1 ? 's' : ''} de côté.`,
      )
    }
  }

  // ── Compteurs filtres (globaux) ───────────────────────────────────────────
  const filterCounts = useMemo(() => {
    let estimees = 0
    let nonPayees = 0
    let ecart = 0
    for (const line of lines) {
      const e = reelByLine[line.id]
      const cp = refCout(line, membreByLine[line.id])
      const isEstimee = !e || e.montant_ht == null
      if (isEstimee) {
        estimees += 1
        continue
      }
      if (!e.paye) nonPayees += 1
      if (cp > 0) {
        const ratio = Math.abs(e.montant_ht - cp) / cp
        if (ratio > 0.1) ecart += 1
      }
    }
    const additifs = reel.filter((r) => r.is_additif).length
    return { estimees, nonPayees, ecart, additifs }
  }, [lines, reel, reelByLine, membreByLine])

  // ── Render ────────────────────────────────────────────────────────────────

  // BUDGET-PERM — attente de la résolution des permissions projet
  if (permLoading) {
    return (
      <div className="flex items-center justify-center p-16">
        <div
          className="w-6 h-6 border-2 rounded-full animate-spin"
          style={{ borderColor: 'var(--blue)', borderTopColor: 'transparent' }}
        />
      </div>
    )
  }

  // BUDGET-PERM — prestataire sans droit 'budget' : refus explicite
  if (!canRead) {
    return (
      <div className="p-12 text-center">
        <p className="text-sm" style={{ color: 'var(--txt-3)' }}>
          Accès refusé, vous n&apos;avez pas accès au suivi budgétaire de ce projet.
        </p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-16">
        <div
          className="w-6 h-6 border-2 rounded-full animate-spin"
          style={{ borderColor: 'var(--blue)', borderTopColor: 'transparent' }}
        />
      </div>
    )
  }

  if (lotsWithRef.length === 0) {
    return (
      /* Le vide d'un module entier est son contenu principal : il explique et
         il offre d'agir. Sans le lien, il fallait deviner ou aller. */
      <div className="p-8">
        <p className="text-sm" style={{ color: 'var(--txt)' }}>
          Le suivi des dépenses démarre avec un devis de référence.
        </p>
        <p className="text-xs mt-1" style={{ color: 'var(--txt-3)' }}>
          Ce projet n&apos;en a pas encore. Un devis « envoyé » ou « accepté » suffit.
        </p>
        <Link
          to={`/projets/${projectId}/devis`}
          className="mt-3 px-3 text-xs rounded-lg font-medium"
          // Un <Link> ne reçoit pas le plancher tactile de index.css, qui ne
          // vise que button, .ui-btn, .rail-item et les rôles ARIA.
          style={{
            background: 'var(--blue)',
            color: 'var(--bg)',
            minHeight: 44,
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          Ouvrir les devis
        </Link>
      </div>
    )
  }

  // Handlers factorisés (évite de repasser 15 props à chaque section)
  const handlers = {
    saveLineReel,
    clearLineReel,
    confirmLineAtPrevu,
    confirmBlocAtPrevu,
    selectFournisseur,
    applyFournisseurToBloc,
    selectTiers,
    applyTiersToBloc,
    addAdditif,
    updateAdditif,
    deleteAdditif,
    toggleBlocCollapsed,
    setFactureLigne,
    rattacherLeGroupe,
    estSelectionnee,
    basculerLigne,
    lignesSelectionnees,
    tiersGroupe,
    factureGroupe,
    validerGroupe,
    payerGroupe,
    basculerBloc,
    viderSelection,
  }

  // Sous-titre dynamique du header : compteurs lots + total réel.
  // La MEME regle que le bloc de lot, via compterSaisies : une entree qui
  // porte un montant, meme nul. L'ancienne exigeait un montant strictement
  // positif, d'ou « 11 lignes saisies » ici en face de « 16/16 » plus bas.
  const totalLignesReelles = compterSaisies(
    Object.keys(reelByLine).map((id) => ({ id })),
    reelByLine,
  ).saisies
  const headerSubtitle =
    lotsWithRef.length > 0
      ? `${lotsWithRef.length} lot${lotsWithRef.length > 1 ? 's' : ''}${totalLignesReelles > 0 ? ` · ${totalLignesReelles} ligne${totalLignesReelles > 1 ? 's' : ''} saisie${totalLignesReelles > 1 ? 's' : ''}` : ''} · suivi des dépenses réelles`
      : 'Aucun devis de référence'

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
            style={{ background: 'var(--amber-bg)' }}
          >
            <Activity className="w-5 h-5" style={{ color: 'var(--amber)' }} />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-bold" style={{ color: 'var(--txt)' }}>
              Budget réel
            </h1>
            <p className="text-xs truncate" style={{ color: 'var(--txt-3)' }}>
              {headerSubtitle}
            </p>
          </div>
        </div>
      </div>

      {/* ── Body : padding cohérent avec MaterielTab/LivrablesTab ─────────── */}
      <div className="p-4 sm:p-6 space-y-5 flex-1"
      // La barre est en fixed : sans cette marge elle recouvre la derniere
      // ligne et le bouton d'ajout d'additif des qu'on est defile en bas.
      style={lignesSelectionnees.length > 0 ? { paddingBottom: 72 } : undefined}>
        {/* ── Notice lecture seule (BUDGET-PERM) ─────────────────────────── */}
        {!canEdit && (
          <div
            className="rounded-lg px-3 py-2 text-xs"
            style={{
              background: 'var(--bg-elev)',
              color: 'var(--txt-3)',
              border: '1px solid var(--brd-sub)',
            }}
          >
            Vous avez accès en lecture seule, demandez un accès édition pour saisir le budget réel.
          </div>
        )}

        {/* ── Axe de lecture, et scope de lot quand il y a de quoi choisir ── */}
        {/* Le sélecteur de vue s'affiche toujours, celui de scope seulement en
            multi-lot : les deux axes existent sur tous les projets, un seul lot
            n'offre rien à sélectionner. */}
        <div className="flex items-center gap-2 flex-wrap">
          <VueSelector vue={vue} onChange={setVue} />
          {isMultiLot && (
            <LotScopeSelector
              lotsWithRef={lotsWithRef}
              scope={kpiScope}
              onChange={setKpiScope}
              lotColor={lotColor}
            />
          )}
        </div>

        {/* ── KpiBar — réactive au scope (agrégé par défaut) ────────────── */}
        <KpiBar global={displayedKpis} refDevis={displayedHeaderRefDevis} />

        {/* ══ Vue par poste ══════════════════════════════════════════════ */}
        {vue === 'poste' && (
          <>
        {/* ── Filtres rapides ─────────────────────────────────────────────── */}
        {/* Dans cette vue seulement : recapData suit le scope de lot, pas les
            filtres rapides, donc ils n'agissent pas sur la vue par tiers. */}
        <FiltersBar
          filters={filters}
          counts={filterCounts}
          onToggle={toggleFilter}
          onClear={clearFilters}
          anyFilter={anyFilter}
          onCollapseAll={() => {
            const next = {}
            for (const c of cats) next[c.id] = true
            setBlocCollapsed(next)
            // En multi-lot, on plie aussi les lots
            if (isMultiLot) {
              const nextLots = {}
              for (const lot of lotsWithRef) nextLots[lot.id] = true
              setLotCollapsed(nextLots)
            }
          }}
          onExpandAll={() => {
            setBlocCollapsed({})
            setLotCollapsed({})
          }}
          anyCollapsed={
            Object.values(blocCollapsed).some(Boolean) || Object.values(lotCollapsed).some(Boolean)
          }
        />

        {/* ── Sections par lot (filtrées selon le scope) ──────────────────── */}
        {visibleLots.map((lot) => (
          <LotBlocsSection
            key={lot.id}
            lot={lot}
            orderedLots={lotsWithRef}
            refDevis={refDevisByLot[lot.id]}
            cats={catsByLot[lot.id] || []}
            lines={linesByLot[lot.id] || []}
            additifs={additifsByLot[lot.id] || []}
            reelByLine={reelByLine}
            membreByLine={membreByLine}
            fournisseurs={fournisseurs}
            membresProjet={membres}
            contexteTiers={contexteTiers}
            anyFilter={anyFilter}
            lineMatchesFilters={lineMatchesFilters}
            additifMatchesFilters={additifMatchesFilters}
            blocCollapsed={blocCollapsed}
            blocTermine={blocTermine}
            setBlocTermine={setBlocTermine}
            isMultiLot={isMultiLot}
            isCollapsed={isMultiLot ? Boolean(lotCollapsed[lot.id]) : false}
            onToggleCollapse={() => toggleLotCollapsed(lot.id)}
            lotKpis={kpisParLot[lot.id]}
            handlers={handlers}
            facturesDuLot={facturesDuLot}
            factures={factures}
            canEdit={canEdit}
          />
        ))}

        {/* ── Additifs orphelins (legacy, lot_id IS NULL) — masqués en scope lot ── */}
        {kpiScope === '__all__' && orphanAdditifs.length > 0 && (
          <OrphanAdditifsSection
            additifs={orphanAdditifs.filter(additifMatchesFilters)}
            totalOrphans={orphanAdditifs.length}
            updateAdditif={updateAdditif}
            deleteAdditif={deleteAdditif}
            facturesSansLot={facturesDuLot(null)}
            toutesFactures={factures}
            canEdit={canEdit}
            estSelectionnee={estSelectionnee}
            basculerLigne={basculerLigne}
            viderSelection={viderSelection}
          />
        )}

        {/* La barre des actions groupees. Elle ne parait qu'avec une selection,
            et le lot unique de celle-ci decide des factures proposees. */}
        {canEdit && (
          <BarreSelection
            nombre={lignesSelectionnees.length}
            lignes={lignesSelectionnees}
            reelByLine={reelByLine}
            facturesDuLot={facturesDuLot(
              lotsDeLaSelection(
                cibleFacturer(lignesSelectionnees, reelByLine).cibles,
                reelByLine,
              )[0],
            )}
            fournisseurs={fournisseurs}
            membres={membres}
            onTiers={tiersGroupe}
            onFacture={factureGroupe}
            onValider={validerGroupe}
            onPayer={payerGroupe}
            onVider={viderSelection}
          />
        )}

          </>
        )}

        {/* ══ Vue par tiers (groupée par personne × lot / fournisseur × lot) ══ */}
        {vue === 'tiers' && (
          <VueParTiers
            lignes={lignesParTiers}
            contexteTiers={contexteTiers}
            canEdit={canEdit}
            onSetGroupe={setGroupe}
            onSetLigne={setMontantLigne}
          />
        )}
      </div>
      {/* /body */}
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════════════════
// SOUS-COMPOSANT : Section d'un lot (accordéon + blocs + additifs du lot)
// ══════════════════════════════════════════════════════════════════════════════
function LotBlocsSection({
  lot,
  orderedLots,
  refDevis,
  cats,
  lines,
  additifs,
  reelByLine,
  membreByLine,
  fournisseurs,
  membresProjet,
  contexteTiers,
  anyFilter,
  lineMatchesFilters,
  additifMatchesFilters,
  blocCollapsed,
  blocTermine,
  setBlocTermine,
  isMultiLot,
  isCollapsed,
  onToggleCollapse,
  lotKpis,
  handlers,
  // Les factures rattachables, par lot, et le droit d'ecrire. Le composant
  // n'est pas dans la portee du composant principal : sans ces deux props,
  // la colonne Facture client s'affiche sans jamais pouvoir ecrire.
  facturesDuLot,
  factures,
  canEdit,
}) {
  const color = lotColor(lot.id, orderedLots)
  // Toutes les lignes du lot, additifs marques comme tels : la liste que le
  // bouton de rattachement du lot constitue.
  const lignesDuLot = [
    ...(lines || []),
    ...(additifs || []).map((a) => ({ ...a, isAdditif: true })),
  ]

  // Quels blocs ont leurs lignes sans coût dépliées. Par bloc, et pas remonté
  // plus haut : c'est de l'affichage, personne d'autre n'en a besoin.
  const [sansCoutDeplie, setSansCoutDeplie] = useState({})

  // Regroupe additifs par catégorie (via bloc_name) — les additifs sont rattachés
  // à une cat par leur bloc_name, pas par category_id
  function additifsForCat(cat) {
    return additifs.filter((a) => a.bloc_name === cat?.name)
  }
  function linesForCat(catId) {
    return lines.filter((l) => l.category_id === catId)
  }

  // Contenu des blocs (code migré de la version mono-lot, inchangé fonctionnellement)
  const blocsContent = (
    <>
      {cats.map((cat, iCat) => {
        const allCatLines = linesForCat(cat.id)
        const allCatAdditifs = additifsForCat(cat)
        if (allCatLines.length === 0 && allCatAdditifs.length === 0) return null
        const catLines = allCatLines.filter(lineMatchesFilters)
        const catAdditifs = allCatAdditifs.filter(additifMatchesFilters)
        if (anyFilter && catLines.length === 0 && catAdditifs.length === 0) return null

        // Les lignes saisies a zero se replient : elles sont traitees, elles ne
        // coutent rien, elles n'ont plus rien a dire. Une ligne jamais saisie
        // reste visible, elle : c'est du travail a faire, pas du bruit.
        const partageSansCout = partagerLesLignes(catLines, reelByLine)
        const sansCoutOuvert = Boolean(sansCoutDeplie[cat.id])
        const lignesAffichees = sansCoutOuvert ? catLines : partageSansCout.visibles
        // Le vendu se calcule avec la formule du reste de l'ecran, jamais une
        // autre : un second calcul finirait par diverger du premier.
        const venduReplie = partageSansCout.repliees.reduce((somme, l) => {
          const c = calcLine(l)
          return somme + c.prixVenteHT + c.chargesFacturees
        }, 0)

        const blocInfo = getBlocInfo(cat.name)
        const isTermine = Boolean(blocTermine[cat.id])
        const isBlocCollapsed = Boolean(blocCollapsed[cat.id])
        // Ce que la case d'en-tete coche : les lignes a l'ecran, pas toutes
        // celles du bloc. Donc rien si le bloc est replie, et les lignes
        // AFFICHEES, qui excluent les saisies a zero euro repliees dans
        // « lignes sans cout ».
        const lignesDuBloc = lignesCochablesDuBloc(lignesAffichees, catAdditifs, isBlocCollapsed)

        let venteBloc = 0
        let prevuBloc = 0
        let reelBloc = 0
        let resteBloc = 0
        // Le bloc avait le meme defaut que l'en-tete : son benefice retranchait
        // l'interne comme un cout, donc un bloc qui ne porte que du travail de
        // Hugo affichait « marge 0 % » sur 800 € de benefice.
        const lignesBloc = []
        const lignesBlocPrevu = []
        for (const line of allCatLines) {
          const calc = calcLine(line)
          const cp = refCout(line, membreByLine[line.id])
          venteBloc += calc.prixVenteHT + calc.chargesFacturees
          prevuBloc += cp
          const e = reelByLine[line.id]
          const lineReel = e?.montant_ht != null ? e.montant_ht : cp
          reelBloc += lineReel
          if (!e?.paye && lineReel > 0) resteBloc += lineReel
          lignesBloc.push({ regime: line.regime, montant_ht: lineReel })
          lignesBlocPrevu.push({ regime: line.regime, montant_ht: cp })
        }
        for (const a of allCatAdditifs) {
          reelBloc += a.montant_ht || 0
          if (!a.paye) resteBloc += a.montant_ht || 0
          lignesBloc.push({ regime: a.regime, montant_ht: a.montant_ht })
          lignesBlocPrevu.push({ regime: a.regime, montant_ht: a.montant_ht })
        }
        const cascPrevu = cascade(lignesBlocPrevu, venteBloc)
        const cascReel = cascade(lignesBloc, venteBloc)
        const beneficePrevis = cascPrevu.margeBrute
        const beneficeReel = cascReel.margeBrute
        const nbEstimes = allCatLines.filter((l) => {
          const e = reelByLine[l.id]
          return !e || e.montant_ht == null
        }).length
        const nbMasquees =
          allCatLines.length - catLines.length + (allCatAdditifs.length - catAdditifs.length)

        return (
          /* Le bloc n'est plus une carte dans une carte dans une carte : il
             perd sa bordure et son fond propres, et un filet le sépare du
             suivant. Trois niveaux de bordures imbriquées, c'était trois fois
             la même information. */
          <div
            key={cat.id}
            className="rounded-xl overflow-hidden"
            style={iCat > 0 ? { borderTop: '1px solid var(--brd-sub)', paddingTop: 4 } : undefined}
          >
            {/* En-tête bloc (cliquable pour replier/déplier) */}
            <div
              className="flex items-center gap-3 px-4 py-2.5"
              onClick={() => handlers.toggleBlocCollapsed(cat.id)}
              style={{
                borderBottom: isBlocCollapsed ? 'none' : '1px solid var(--brd-sub)',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              {isBlocCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--txt-3)' }} />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--txt-3)' }} />
              )}
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ background: blocInfo.color }}
              />
              {/* Du texte, pas des capitales colorées. Et le nombre de lignes
                  toujours affiché, pas seulement quand le bloc est replié :
                  c'est là qu'on le cherche. */}
              {/* La case du bloc : elle ne coche que ce qui est VISIBLE.
                  Elle disparait donc avec le repli, parce que l'en-tete, lui,
                  reste rendu : sans ca, un clic cochait vingt-neuf lignes dont
                  aucune n'etait a l'ecran. A moitie remplie quand une partie
                  seulement est cochee. */}
              {canEdit && !isBlocCollapsed && (
                <input
                  type="checkbox"
                  className="case-selection"

                  checked={lignesDuBloc.length > 0 && lignesDuBloc.every(handlers.estSelectionnee)}
                  ref={(el) => {
                    if (!el) return
                    const n = lignesDuBloc.filter(handlers.estSelectionnee).length
                    el.indeterminate = n > 0 && n < lignesDuBloc.length
                  }}
                  onChange={(ev) => {
                    ev.stopPropagation()
                    handlers.basculerBloc(lignesDuBloc)
                  }}
                  onClick={(ev) => ev.stopPropagation()}
                  aria-label={`Sélectionner le bloc ${blocInfo.label}`}
                />
              )}
              <span className="text-xs font-semibold flex-1" style={{ color: 'var(--txt)' }}>
                {blocInfo.label}
                <span className="ml-2" style={{ color: 'var(--txt-3)', fontWeight: 400 }}>
                  {allCatLines.length + allCatAdditifs.length} ligne
                  {allCatLines.length + allCatAdditifs.length > 1 ? 's' : ''}
                </span>
              </span>
              {canEdit && (
                <RattacherGroupe
                  nombre={lignesARattacher(
                    [
                      ...allCatLines,
                      ...allCatAdditifs.map((a) => ({ ...a, isAdditif: true })),
                    ],
                    reelByLine,
                    null,
                  ).length}
                  factures={facturesDuLot(lot.id)}
                  onRattacher={(id) =>
                    handlers.rattacherLeGroupe(
                      [
                        ...allCatLines,
                        ...allCatAdditifs.map((a) => ({ ...a, isAdditif: true })),
                      ],
                      id,
                    )
                  }
                />
              )}
              {nbEstimes >= 2 && (
                <button
                  onClick={(ev) => {
                    ev.stopPropagation()
                    if (
                      confirm(
                        `Confirmer ${nbEstimes} ligne${nbEstimes > 1 ? 's' : ''} au coût prévu ?`,
                      )
                    )
                      handlers.confirmBlocAtPrevu(cat.id)
                  }}
                  className="flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full transition-all"
                  style={{
                    background: 'rgba(255,174,0,.12)',
                    color: 'var(--amber)',
                    border: '1px solid rgba(255,174,0,.35)',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,174,0,.22)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(255,174,0,.12)')}
                  title="Créer une entrée budget réel au coût prévu pour les lignes non saisies"
                >
                  <Check className="w-2.5 h-2.5" />
                  Confirmer les {nbEstimes} restantes
                </button>
              )}
              <button
                onClick={(ev) => {
                  ev.stopPropagation()
                  setBlocTermine((p) => ({ ...p, [cat.id]: !isTermine }))
                }}
                className="flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full transition-all"
                style={{
                  background: isTermine ? 'rgba(0,200,117,.15)' : 'transparent',
                  color: isTermine ? 'var(--green)' : 'var(--txt-3)',
                  border: `1px solid ${isTermine ? 'rgba(0,200,117,.3)' : 'var(--brd)'}`,
                }}
              >
                {isTermine && <Check className="w-2.5 h-2.5" />}
                TERMINÉ
              </button>
            </div>

            {!isBlocCollapsed && (
              <div className="overflow-x-auto">
                <table className="w-full" style={styleTableBloc(canEdit)}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--brd-sub)' }}>
                      {colonnesBloc(canEdit).map((c) => (
                        <Th
                          key={c.cle}
                          left={c.align === 'left'}
                          right={c.align === 'right'}
                          style={c.width ? { width: c.width } : undefined}
                        >
                          {c.label}
                        </Th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const blocFournLines = allCatLines.filter(
                        (l) => !CATS_HUMAINS.includes(l.regime),
                      )
                      const emptyInBloc = blocFournLines.filter((l) => !l.fournisseur_id).length
                      return lignesAffichees.map((line, idx) => {
                        const calc = calcLine(line)
                        const memb = membreByLine[line.id]
                        const entry = reelByLine[line.id]
                        const cp = refCout(line, memb)
                        const hasConvenu = memb?.budget_convenu != null
                        const ecart = entry?.montant_ht != null ? entry.montant_ht - cp : null
                        const venduHT = calc.prixVenteHT + calc.chargesFacturees
                        const isHuman = CATS_HUMAINS.includes(line.regime)
                        const otherEmptyInBloc = isHuman
                          ? 0
                          : Math.max(0, emptyInBloc - (line.fournisseur_id ? 0 : 1))
                        return (
                          <LineRow
                            key={line.id}
                            line={line}
                            lignesDuBloc={allCatLines}
                            prixVenteHT={venduHT}
                            coutPrevu={cp}
                            hasConvenu={hasConvenu}
                            isIntermittent={isIntermittentLike(line.regime)}
                            isHuman={isHuman}
                            entry={entry}
                            ecart={ecart}
                            odd={idx % 2 === 1}
                            tiers={resolveTiers(
                              {
                                id: line.id,
                                devis_line_id: line.id,
                                regime: line.regime,
                                fournisseur_id: entry?.fournisseur_id,
                                contact_id: entry?.contact_id,
                                tiers_nature: entry?.tiers_nature,
                              },
                              contexteTiers,
                            )}
                            fournisseurs={fournisseurs}
                            membresProjet={membresProjet}
                            otherEmptyInBloc={otherEmptyInBloc}
                            onSave={(fields) => handlers.saveLineReel(line.id, fields)}
                            onClear={() => handlers.clearLineReel(line.id)}
                            onConfirmAtPrevu={() => handlers.confirmLineAtPrevu(line.id)}
                            onSelectTiers={(choix) => handlers.selectTiers(line.id, choix)}
                            onApplyTiersToBloc={(choix) =>
                              handlers.applyTiersToBloc(line.id, choix)
                            }
                            facturesDuLot={facturesDuLot(lot.id)}
                            toutesFactures={factures}
                            lotDeLaLigne={lot.id}
                            nomDuLot={lot.title}
                            onSelectFacture={
                              canEdit
                                ? (id) => handlers.setFactureLigne({ id: line.id }, id)
                                : undefined
                            }
                            selectionActive={canEdit}
                            selectionnee={handlers.estSelectionnee(line)}
                            onToggleSelection={() => handlers.basculerLigne(line)}
                          />
                        )
                      })
                    })()}

                    {partageSansCout.repliees.length > 0 && (
                      <tr>
                        <td colSpan={canEdit ? 7 : 6} className="px-4 py-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              // Replier « lignes sans cout » cache des
                              // lignes, donc ca vide la selection comme
                              // n'importe quel autre repli. Cet etat est
                              // local a la section, le useEffect de vidage
                              // ne peut pas le voir.
                              handlers.viderSelection()
                              setSansCoutDeplie((p) => ({ ...p, [cat.id]: !sansCoutOuvert }))
                            }}
                            className="flex items-center gap-1.5 text-[11px] transition-colors"
                            style={{ color: 'var(--txt-3)' }}
                          >
                            <span style={{ fontSize: 10 }}>{sansCoutOuvert ? '▾' : '▸'}</span>
                            {partageSansCout.repliees.length} ligne
                            {partageSansCout.repliees.length > 1 ? 's' : ''} sans coût
                            <span style={{ opacity: 0.6 }}>· {fmtEur(venduReplie)} vendus</span>
                          </button>
                        </td>
                      </tr>
                    )}

                    {catAdditifs.length > 0 && (
                      <tr>
                        <td colSpan={canEdit ? 7 : 6} className="px-4 pt-3 pb-1">
                          <span
                            className="text-[10px] font-bold uppercase tracking-widest"
                            style={{ color: 'var(--txt-3)' }}
                          >
                            Additifs
                          </span>
                        </td>
                      </tr>
                    )}
                    {catAdditifs.map((a, idx) => (
                      <AdditifRow
                        key={a.id}
                        entry={a}
                        odd={idx % 2 === 1}
                        onChange={(f) => handlers.updateAdditif(a.id, f)}
                        onDelete={() => handlers.deleteAdditif(a.id)}
                        facturesDuLot={facturesDuLot(a.lot_id ?? null)}
                        toutesFactures={factures}
                        nomDuLot={a.lot_id ? lot.title : null}
                        onSelectFacture={
                          canEdit
                            ? (id) =>
                                handlers.setFactureLigne({ id: a.id, isAdditif: true }, id)
                            : undefined
                        }
                        selectionActive={canEdit}
                        selectionnee={handlers.estSelectionnee({ ...a, isAdditif: true })}
                        onToggleSelection={() =>
                          handlers.basculerLigne({ ...a, isAdditif: true })
                        }
                      />
                    ))}

                    {nbMasquees > 0 && (
                      <tr>
                        <td
                          colSpan={canEdit ? 7 : 6}
                          className="px-4 py-1.5 text-center text-[10px] italic"
                          style={{ color: 'var(--txt-3)', background: 'rgba(0,122,255,.04)' }}
                        >
                          {nbMasquees} ligne{nbMasquees > 1 ? 's' : ''} masquée
                          {nbMasquees > 1 ? 's' : ''} par les filtres actifs
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td colSpan={canEdit ? 7 : 6} className="px-4 py-2">
                        <button
                          onClick={() => handlers.addAdditif(cat.id)}
                          className="flex items-center gap-1.5 text-[10px] px-2.5 py-1.5 rounded-lg transition-all"
                          style={{ color: 'var(--txt-3)', border: '1px dashed var(--brd)' }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.color = 'var(--blue)'
                            e.currentTarget.style.borderColor = 'rgba(0,122,255,.4)'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.color = 'var(--txt-3)'
                            e.currentTarget.style.borderColor = 'var(--brd)'
                          }}
                        >
                          <Plus className="w-3 h-3" /> Additif hors-devis
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            <BlocFooter
              venteBloc={venteBloc}
              prevuBloc={prevuBloc}
              reelBloc={reelBloc}
              beneficePrevis={beneficePrevis}
              beneficeReel={beneficeReel}
              resteBloc={resteBloc}
              interneBloc={cascReel.interne}
              structureBloc={cascReel.reste}
            />
          </div>
        )
      })}
    </>
  )

  // Mono-lot : pas d'accordéon, mais une carte quand même. Les blocs ont perdu
  // la leur pour ne plus empiler trois bordures ; en multi-lot c'est la carte
  // du lot qui les porte, et en mono-lot il n'y en a aucune. Sans celle-ci, six
  // tableaux flotteraient à nu sur le fond de page, et c'est le cas de la
  // majorité des projets.
  if (!isMultiLot) {
    return (
      <div
        className="rounded-xl p-4 space-y-4"
        style={{ border: '1px solid var(--brd)', background: 'var(--bg-surf)' }}
      >
        {/* Le bouton de rattachement du lot, qui vit sinon dans l'en-tete de
            l'accordeon. Le mono-lot n'a pas d'accordeon, donc sans cette
            barre le cas le plus courant, qui est la majorite des projets,
            n'aurait que les boutons de bloc : cinq menus a ouvrir la ou un
            seul suffit. Meme piege que le selecteur de vue, rendu sous
            isMultiLot a ses debuts. */}
        {canEdit && lignesARattacher(lignesDuLot, reelByLine, null).length > 0 && (
          <div className="flex justify-end">
            <RattacherGroupe
              nombre={lignesARattacher(lignesDuLot, reelByLine, null).length}
              factures={facturesDuLot(lot.id)}
              onRattacher={(id) => handlers.rattacherLeGroupe(lignesDuLot, id)}
            />
          </div>
        )}
        {blocsContent}
      </div>
    )
  }

  // Multi-lot : accordéon avec header coloré + mini-KPI lot
  const margeColor =
    lotKpis.margeReelle < 0
      ? 'var(--red)'
      : lotKpis.deltaMarge < -0.01
        ? 'var(--amber)'
        : 'var(--green)'
  const ecartColor =
    lotKpis.ecartCout > 0.01
      ? 'var(--red)'
      : lotKpis.ecartCout < -0.01
        ? 'var(--green)'
        : 'var(--txt-3)'

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ border: '1px solid var(--brd)', background: 'var(--bg-surf)' }}
    >
      {/* Header accordéon lot */}
      <div
        className="flex items-center gap-3 px-4 py-3"
        onClick={onToggleCollapse}
        style={{
          background: 'var(--bg-elev)',
          borderBottom: isCollapsed ? 'none' : '1px solid var(--brd-sub)',
          cursor: 'pointer',
          userSelect: 'none',
        }}
      >
        {isCollapsed ? (
          <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--txt-3)' }} />
        ) : (
          <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--txt-3)' }} />
        )}
        <span className="w-3 h-3 rounded-full shrink-0" style={{ background: color }} />
        <Package className="w-3.5 h-3.5 shrink-0" style={{ color }} />
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold tracking-wide truncate" style={{ color: 'var(--txt)' }}>
            {lot.title}
          </p>
          <p className="text-[10px] mt-0.5" style={{ color: 'var(--txt-3)' }}>
            Devis V{refDevis.version_number}
            {refDevis.status === 'accepte' ? ' · accepté' : ''}
            {' · '}
            {lotKpis.nbLignes} ligne{lotKpis.nbLignes > 1 ? 's' : ''}
            {' · '}
            {lotKpis.nbLignesSaisies}/{lotKpis.nbLignes} saisies
          </p>
        </div>
        {/* Mini-KPI : vente · prévu→réel · marge */}
        <div className="flex items-center gap-5 shrink-0" style={{ fontSize: 11 }}>
          <KpiChip label="Vente HT" value={fmtEur(lotKpis.venteHT)} color="var(--blue)" />
          <KpiChip
            label="Prévu → Réel"
            value={
              <span>
                <span style={{ color: 'var(--amber)' }}>{fmtEur(lotKpis.coutPrevu)}</span>
                <span style={{ color: 'var(--txt-3)' }}> → </span>
                <span style={{ color: ecartColor, fontWeight: 700 }}>
                  {fmtEur(lotKpis.coutReelProjete)}
                </span>
              </span>
            }
          />
          {/* margeBrute, pas margeReelle : le troisieme endroit qui comptait
              l'interne comme un cout, apres l'en-tete et le pied de bloc. */}
          <KpiChip label="Marge brute" value={fmtEur(lotKpis.margeBrute)} color={margeColor} />
          {/* Le meme bouton qu'en tete de bloc, pour tout le lot. Le clic ne
              doit pas replier l'accordeon : le composant arrete lui-meme la
              propagation. */}
          {canEdit && (
            <RattacherGroupe
              nombre={lignesARattacher(lignesDuLot, reelByLine, null).length}
              factures={facturesDuLot(lot.id)}
              onRattacher={(id) => handlers.rattacherLeGroupe(lignesDuLot, id)}
            />
          )}
        </div>
      </div>

      {/* Contenu accordéon */}
      {!isCollapsed && <div className="p-4 space-y-4">{blocsContent}</div>}
    </div>
  )
}

// Chip compact pour les mini-KPI dans le header lot
function KpiChip({ label, value, color }) {
  return (
    <div className="flex flex-col items-end">
      <span
        className="text-[10px] font-semibold uppercase tracking-widest"
        style={{ color: 'var(--txt-3)' }}
      >
        {label}
      </span>
      <span className="tabular-nums font-semibold" style={{ color: color || 'var(--txt)' }}>
        {value}
      </span>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════════════════
// SOUS-COMPOSANT : Additifs orphelins (legacy, lot_id IS NULL)
// ══════════════════════════════════════════════════════════════════════════════
function OrphanAdditifsSection({
  additifs,
  totalOrphans,
  updateAdditif,
  deleteAdditif,
  // Ces additifs n'ont pas de lot : leurs cibles sont les factures du projet
  // sans lot, deja filtrees par le parent.
  facturesSansLot,
  toutesFactures,
  canEdit,
  estSelectionnee,
  basculerLigne,
  viderSelection,
}) {
  const [collapsed, setCollapsed] = useState(false)
  if (totalOrphans === 0) return null
  // Regroupés par bloc_name pour garder un minimum de structure
  const byBloc = {}
  for (const a of additifs) {
    const key = a.bloc_name || '—'
    if (!byBloc[key]) byBloc[key] = []
    byBloc[key].push(a)
  }
  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ border: '1px dashed var(--brd)', background: 'var(--bg-surf)' }}
    >
      <div
        className="flex items-center gap-3 px-4 py-2.5"
        onClick={() => {
          // Meme raison que pour « lignes sans cout » : cet etat est local.
          viderSelection?.()
          setCollapsed((c) => !c)
        }}
        style={{
          background: 'var(--bg-elev)',
          borderBottom: collapsed ? 'none' : '1px solid var(--brd-sub)',
          cursor: 'pointer',
          userSelect: 'none',
        }}
      >
        {collapsed ? (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--txt-3)' }} />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--txt-3)' }} />
        )}
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ background: 'var(--txt-3)' }}
        />
        <span
          className="text-[11px] font-bold uppercase tracking-widest flex-1"
          style={{ color: 'var(--txt-3)' }}
        >
          Hors lot · additifs non rattachés
          <span
            className="ml-2 normal-case tracking-normal"
            style={{ color: 'var(--txt-3)', fontWeight: 500, fontSize: 10 }}
          >
            · {totalOrphans} additif{totalOrphans > 1 ? 's' : ''}
          </span>
        </span>
      </div>
      {!collapsed && (
        <div className="overflow-x-auto">
          <table className="w-full" style={styleTableBloc(canEdit)}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--brd-sub)' }}>
                {colonnesBloc(canEdit).map((c) => (
                  <Th
                    key={c.cle}
                    left={c.align === 'left'}
                    right={c.align === 'right'}
                    style={c.width ? { width: c.width } : undefined}
                  >
                    {/* Les additifs orphelins n'ont pas de prévu : seulement un réel. */}
                    {c.cle === 'cout' ? 'Coût réel' : c.label}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(byBloc).map(([blocName, arr]) => (
                <Fragment key={blocName}>
                  <tr>
                    <td colSpan={canEdit ? 7 : 6} className="px-4 pt-3 pb-1">
                      <span
                        className="text-[10px] font-bold uppercase tracking-widest"
                        style={{ color: 'var(--txt-3)' }}
                      >
                        {blocName}
                      </span>
                    </td>
                  </tr>
                  {arr.map((a, idx) => (
                    <AdditifRow
                      key={a.id}
                      entry={a}
                      odd={idx % 2 === 1}
                      onChange={(f) => updateAdditif(a.id, f)}
                      onDelete={() => deleteAdditif(a.id)}
                      facturesDuLot={facturesSansLot}
                      toutesFactures={toutesFactures}
                      onSelectFacture={
                        canEdit
                          ? (id) => updateAdditif(a.id, { facture_id: id || null })
                          : undefined
                      }
                      selectionActive={canEdit}
                      selectionnee={estSelectionnee({ ...a, isAdditif: true })}
                      onToggleSelection={() => basculerLigne({ ...a, isAdditif: true })}
                    />
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
