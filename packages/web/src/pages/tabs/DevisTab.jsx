/**
 * Onglet DEVIS — vue par lot (accordéon)
 *
 * Hiérarchie :
 *   Projet
 *     └── Lots (contrats commerciaux indépendants : "Aftermovie", "Social media", …)
 *            └── Versions de devis (V1, V2, V3… indépendantes par lot)
 *
 * Le statut d'un lot est DÉRIVÉ des statuts de ses devis (voir lib/lots.js).
 */
import { useState, useEffect, useMemo, useRef } from 'react'
import { useParams, Link, useNavigate, useOutletContext } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useProjectPermissions } from '../../hooks/useProjectPermissions'
import { OUTILS, ACTIONS } from '../../lib/permissions'
import { notify } from '../../lib/notify'
import { confirm, prompt } from '../../lib/confirm'
import { planifierReaffectation, messageDeplacement } from '../../lib/budgetReelFiliation'
import { lireToutesLesPages } from '../../lib/pagination'
import { duplicateDevisVersion } from '../../lib/devisDuplicate'
import { fmtEur, fmtPct } from '../../lib/cotisations'
import {
  LOT_STATUS,
  formatNumeroDevis,
  devisAccepteApresFigeage,
  messageDeplacementBudget,
} from '../../lib/lots'
import DevisEditor, { BLOCS_CANONIQUES } from '../DevisEditor'
import {
  Plus,
  Copy,
  Pencil,
  Trash2,
  FileText,
  LayoutTemplate,
  Sparkles,
  TrendingUp,
  Layers,
  Star,
  Package,
  ChevronDown,
  ChevronRight,
  Archive,
  ArchiveRestore,
  MoreVertical,
  Eye,
  AlertTriangle,
} from 'lucide-react'

const STATUS_MAP = {
  brouillon: { label: 'Brouillon', cls: 'text-gray-500 bg-gray-100' },
  envoye: { label: 'Envoyé', cls: 'text-blue-600 bg-blue-50' },
  accepte: { label: 'Accepté', cls: 'text-green-600 bg-green-50' },
  refuse: { label: 'Refusé', cls: 'text-red-500 bg-red-50' },
}

export default function DevisTab() {
  const { devisId, id: projectId } = useParams()
  const { profile } = useAuth()
  const navigate = useNavigate()

  // ── Permissions (BUDGET-PERM — 2026-04-20) ─────────────────────────────
  // Gate UI côté client :
  //   - canRead : obligatoire pour voir la page (défense en profondeur —
  //     ProjetLayout masque déjà l'onglet si canSee('devis') est false).
  //   - canEdit : cache les CTAs de création/modification/suppression de
  //     lots et de devis. Les rôles internes attachés bypass tout.
  // Note : l'éditeur de devis (DevisEditor) continue à fonctionner en
  // lecture pour un user avec canRead seul — la RLS empêche les mutations
  // côté serveur.
  const { loading: permLoading, can: canDo } = useProjectPermissions(projectId)
  const canRead = canDo(OUTILS.DEVIS, ACTIONS.READ)
  const canEdit = canDo(OUTILS.DEVIS, ACTIONS.EDIT)
  const {
    lots,
    setLots,
    devisByLot,
    refDevisByLot,
    refSynthByLot,
    lotStatusMap,
    devisList,
    setDevisList,
    devisStats,
    project,
    reload,
  } = useOutletContext()

  // ⚠️ Tous les hooks DOIVENT être déclarés AVANT tout return conditionnel —
  // sinon on risque « Rendered fewer hooks than expected » quand la navigation
  // transite du listing vers l'éditeur plein écran (devisId dans l'URL).

  // ── Recharge les stats quand on sort de l'éditeur vers la liste ───────────
  // Sinon les montants affichés dans la liste restent ceux du dernier load et
  // l'utilisateur doit F5 après une modif.
  const prevDevisIdRef = useRef(devisId)
  useEffect(() => {
    if (prevDevisIdRef.current && !devisId) {
      reload()
    }
    prevDevisIdRef.current = devisId
  }, [devisId, reload])

  // ── État local : accordéon déplié/replié par lot (persisté) ────────────────
  const storageKey = `captiv.devisLotsExpanded.${projectId}`
  const [expandedLots, setExpandedLots] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      return saved ? JSON.parse(saved) : null
    } catch {
      return null
    }
  })

  // Init : par défaut tous les lots non archivés sont dépliés
  useEffect(() => {
    if (expandedLots === null && lots.length) {
      const initial = {}
      for (const lot of lots) if (!lot.archived) initial[lot.id] = true
      setExpandedLots(initial)
    }
  }, [lots, expandedLots])

  // Persistance
  useEffect(() => {
    if (expandedLots !== null) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(expandedLots))
      } catch {
        /* quota ou mode privé : on ignore */
      }
    }
  }, [expandedLots, storageKey])

  // ── Tracking lien client : vues par devis (Envoi client Phase 1) ───────────
  const [viewsByDevis, setViewsByDevis] = useState({})
  useEffect(() => {
    const ids = (devisList || [])
      .filter((d) => d.sent_at || d.status === 'envoye' || d.status === 'accepte')
      .map((d) => d.id)
    if (!ids.length) return undefined
    let alive = true
    supabase
      .from('devis_public_events')
      .select('devis_id, created_at')
      .in('devis_id', ids)
      .eq('type', 'view')
      .then(({ data }) => {
        if (!alive || !data) return
        const map = {}
        for (const e of data) {
          const m = map[e.devis_id] || (map[e.devis_id] = { views: 0, lastViewAt: null })
          m.views += 1
          if (!m.lastViewAt || e.created_at > m.lastViewAt) m.lastViewAt = e.created_at
        }
        setViewsByDevis(map)
      })
    return () => {
      alive = false
    }
  }, [devisList])

  const isExpanded = (lotId) => (expandedLots || {})[lotId] === true
  const toggleLot = (lotId) =>
    setExpandedLots((prev) => ({ ...(prev || {}), [lotId]: !(prev || {})[lotId] }))

  // ── Partitions : lots actifs / archivés ────────────────────────────────────
  const activeLots = useMemo(() => lots.filter((l) => !l.archived), [lots])
  const archivedLots = useMemo(() => lots.filter((l) => l.archived), [lots])
  const [showArchived, setShowArchived] = useState(false)

  // ── KPI agrégés sur tous les lots actifs ───────────────────────────────────
  const globalStats = useMemo(() => {
    let totalHT = 0
    let totalTTC = 0
    let marge = 0
    let lotsWithRef = 0
    for (const lot of activeLots) {
      const s = refSynthByLot[lot.id]
      if (s) {
        totalHT += s.totalHTFinal || 0
        totalTTC += s.totalTTC || 0
        marge += s.margeFinale || 0
        lotsWithRef++
      }
    }
    return {
      totalHT,
      totalTTC,
      marge,
      pctMarge: totalHT ? marge / totalHT : 0,
      lotsWithRef,
    }
  }, [activeLots, refSynthByLot])

  const totalVersions = devisList.length
  // Couleur de la valeur "Marge moyenne" — CSS vars de l'app pour suivre
  // auto le thème dark/light.
  const margeTone = !globalStats.lotsWithRef
    ? 'var(--txt-3)'
    : globalStats.pctMarge > 0.2
      ? 'var(--green)'
      : globalStats.pctMarge < 0
        ? 'var(--red)'
        : 'var(--amber)'

  // ─────────────────────────────────────────────────────────────────────────
  // Actions LOT
  // ─────────────────────────────────────────────────────────────────────────
  async function createLot(defaultTitle = '') {
    const title = await prompt({
      title: 'Nouveau lot',
      message: 'Nom du lot (ex : « Aftermovie », « Vidéos réseaux sociaux ») :',
      placeholder: 'Nom du lot',
      initialValue: defaultTitle,
      required: true,
      confirmLabel: 'Créer',
    })
    if (title === null) return
    const clean = title.trim()
    if (!clean) return
    const maxOrder = lots.reduce((m, l) => Math.max(m, l.sort_order || 0), 0)
    const { data, error } = await supabase
      .from('devis_lots')
      .insert({
        project_id: projectId,
        title: clean,
        sort_order: maxOrder + 10,
      })
      .select()
      .single()
    if (error) {
      console.error('[createLot]', error)
      notify.error('Impossible de créer le lot : ' + error.message)
      return null
    }
    setLots((p) => [...p, data])
    setExpandedLots((prev) => ({ ...(prev || {}), [data.id]: true }))
    return data
  }

  async function renameLot(lot, e) {
    e?.stopPropagation()
    const next = await prompt({
      title: 'Renommer le lot',
      message: 'Nom du lot :',
      placeholder: 'Nom du lot',
      initialValue: lot.title || '',
      required: true,
      confirmLabel: 'Enregistrer',
    })
    if (next === null) return
    const clean = next.trim()
    if (!clean || clean === lot.title) return
    const { error } = await supabase
      .from('devis_lots')
      .update({ title: clean })
      .eq('id', lot.id)
    if (error) {
      console.error('[renameLot]', error)
      notify.error('Impossible de renommer le lot')
      return
    }
    setLots((p) => p.map((l) => (l.id === lot.id ? { ...l, title: clean } : l)))
  }

  // Déplacer le budget d'un lot vers une version acceptée plus récente. Le
  // client accepte depuis la page publique, donc le déplacement se confirme
  // ici, après coup.
  /**
   * Le budget du lot change de devis de référence, et les coûts suivent.
   *
   * La version cible est une copie : ses lignes sont des lignes neuves, et
   * `budget_reel.devis_line_id` pointe encore sur celles de l'ancienne. Sans
   * ré-affectation, les coûts disparaissaient des deux vues tout en restant en
   * base, alors que le message promettait l'inverse. Mesuré le 12/12/2026 sur
   * le jeu de test : 26 580,08 € devenus invisibles d'un coup.
   *
   * `devis_lines.source_line_id` porte la filiation, posée à la duplication.
   * Les devis dupliqués avant son existence n'en ont pas : leurs coûts ne
   * peuvent pas suivre, et le message le dit AVANT de demander confirmation,
   * plutôt que de le constater après.
   */
  async function deplacerBudget(lot, devisCible) {
    if (!devisCible) return

    // Les lignes de la version cible et celles des versions traversées : un
    // saut de la V1 à la V3 remonte la filiation en deux temps.
    // Paginees, et triees sur l'id, qui est unique : PostgREST tronque a
    // 1 000 lignes sans le dire, et un lot garni sur trois ou quatre versions
    // les depasse. Une ligne cible tronquee ferait classer ses couts en
    // orphelins, donc disparaitre, ce qui est exactement le bug que ce code
    // repare.
    const idsDuLot = (devisByLot[lot.id] || []).map((d) => d.id)
    const lignesDuLot = await lireToutesLesPages((de, a) =>
      supabase
        .from('devis_lines')
        .select('id, devis_id, source_line_id')
        .in('devis_id', idsDuLot.length ? idsDuLot : [devisCible.id])
        .order('id', { ascending: true })
        .range(de, a),
    )

    const cibles = (lignesDuLot || []).filter((l) => l.devis_id === devisCible.id)
    const autres = (lignesDuLot || []).filter((l) => l.devis_id !== devisCible.id)

    const coutsDuLot = await lireToutesLesPages((de, a) =>
      supabase
        .from('budget_reel')
        .select('id, devis_line_id, is_additif, montant_ht')
        .eq('lot_id', lot.id)
        .order('id', { ascending: true })
        .range(de, a),
    )

    const plan = planifierReaffectation(coutsDuLot, cibles, autres)

    const parId = new Map((coutsDuLot || []).map((c) => [c.id, Number(c.montant_ht) || 0]))
    const eurosOrphelins = plan.orphelins.reduce((somme, id) => somme + (parId.get(id) || 0), 0)

    const ok = await confirm({
      title: 'Déplacer le budget du lot',
      message: messageDeplacement({
        nSuivent: plan.aDeplacer.length,
        nOrphelins: plan.orphelins.length,
        eurosOrphelins,
        devis: formatNumeroDevis(lot, devisCible),
        formatEuros: fmtEur,
      }),
      confirmLabel: 'Déplacer',
    })
    if (!ok) return

    // Les coûts d'abord : si le lot bascule et qu'une ré-affectation échoue
    // ensuite, l'écran se vide. Dans l'autre sens, un échec laisse le lot sur
    // l'ancienne version, où tout s'affiche encore.
    let deplaces = 0
    for (const { reelId, versLigne } of plan.aDeplacer) {
      const { error: errReel } = await supabase
        .from('budget_reel')
        .update({ devis_line_id: versLigne })
        .eq('id', reelId)
      if (errReel) {
        console.error('[deplacerBudget] réaffectation', errReel)
        // Dire ce qui a bouge, pas seulement ce qui n'a pas bouge. Les
        // premiers couts pointent deja sur la version cible pendant que le
        // lot reference encore l'ancienne, donc ils ont disparu de l'ecran.
        // Relancer les rattrape : la regle saute ceux qui sont deja en place.
        notify.error(
          deplaces === 0
            ? "Les coûts n'ont pas pu suivre : le budget n'a pas été déplacé."
            : `Interrompu après ${deplaces} coût${deplaces > 1 ? 's' : ''} sur ` +
              `${plan.aDeplacer.length}. Le budget n'a pas été déplacé, et ces ` +
              `${deplaces > 1 ? 'coûts ne s\'affichent plus' : 'coût ne s\'affiche plus'} ` +
              `tant que vous ne relancez pas.`,
        )
        return
      }
      deplaces += 1
    }

    const { data, error } = await supabase
      .from('devis_lots')
      .update({ budget_fige_devis_id: devisCible.id, budget_fige_at: new Date().toISOString() })
      .eq('id', lot.id)
      .select('id, budget_fige_devis_id, budget_fige_at')
    // Une écriture refusée par la RLS renvoie error: null et zéro ligne.
    if (error || !data?.length) {
      console.error('[deplacerBudget]', error)
      notify.error('Impossible de déplacer le budget de ce lot')
      return
    }
    setLots((p) => p.map((l) => (l.id === lot.id ? { ...l, ...data[0] } : l)))
    notify.success?.(
      plan.aDeplacer.length
        ? `Budget déplacé, ${plan.aDeplacer.length} coût${plan.aDeplacer.length > 1 ? 's ont suivi' : ' a suivi'}`
        : 'Budget déplacé',
    )
  }

  async function toggleArchiveLot(lot, e) {
    e?.stopPropagation()
    const next = !lot.archived
    if (next) {
      const ok = await confirm({
        title: 'Archiver le lot',
        message: `Archiver le lot « ${lot.title} » ? Son contenu reste accessible en lecture.`,
        confirmLabel: 'Archiver',
      })
      if (!ok) return
    }
    const { error } = await supabase
      .from('devis_lots')
      .update({ archived: next })
      .eq('id', lot.id)
    if (error) {
      console.error('[toggleArchiveLot]', error)
      notify.error('Impossible de modifier le lot')
      return
    }
    setLots((p) => p.map((l) => (l.id === lot.id ? { ...l, archived: next } : l)))
  }

  async function deleteLot(lot, e) {
    e?.stopPropagation()
    const lotDevis = devisByLot[lot.id] || []
    if (lotDevis.length) {
      notify.error(
        `Impossible : ${lotDevis.length} devis sont rattachés à ce lot. Supprimez-les d'abord.`,
      )
      return
    }
    const ok = await confirm({
      title: 'Supprimer le lot',
      message: `Supprimer définitivement le lot « ${lot.title} » ? Cette action est irréversible.`,
      confirmLabel: 'Supprimer',
      danger: true,
    })
    if (!ok) return
    const { error } = await supabase.from('devis_lots').delete().eq('id', lot.id)
    if (error) {
      console.error('[deleteLot]', error)
      notify.error('Impossible de supprimer le lot : ' + error.message)
      return
    }
    setLots((p) => p.filter((l) => l.id !== lot.id))
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Actions DEVIS (toujours scopées à un lot)
  // ─────────────────────────────────────────────────────────────────────────
  async function createDevis(lotId, templateId = null) {
    // Si aucun lot n'existe encore, on en crée un premier ("Principal")
    let targetLotId = lotId
    if (!targetLotId) {
      const newLot = await createLot('Principal')
      if (!newLot) return
      targetLotId = newLot.id
    }

    const lotDevis = devisByLot[targetLotId] || []
    const nextVer = lotDevis.reduce((m, d) => Math.max(m, d.version_number || 0), 0) + 1

    const { data: newDevis, error: devisErr } = await supabase
      .from('devis')
      .insert({
        project_id: projectId,
        lot_id: targetLotId,
        version_number: nextVer,
        title: project?.title,
        status: 'brouillon',
        created_by: profile?.id,
      })
      .select()
      .single()

    if (devisErr) {
      console.error('[createDevis]', devisErr)
      notify.error('Impossible de créer le devis : ' + devisErr.message)
      return
    }
    if (!newDevis) return

    if (templateId) {
      const { data: tplCats } = await supabase
        .from('template_categories')
        .select('*')
        .eq('template_id', templateId)
        .order('sort_order')

      for (const tplCat of tplCats || []) {
        const { data: newCat } = await supabase
          .from('devis_categories')
          .insert({ devis_id: newDevis.id, name: tplCat.name, sort_order: tplCat.sort_order })
          .select()
          .single()

        if (newCat) {
          const { data: tplLines } = await supabase
            .from('template_lines')
            .select('*')
            .eq('category_id', tplCat.id)
            .order('sort_order')

          if (tplLines?.length) {
            await supabase.from('devis_lines').insert(
              tplLines.map((l) => ({
                devis_id: newDevis.id,
                category_id: newCat.id,
                ref: l.ref,
                produit: l.produit,
                description: l.description,
                regime: l.regime,
                use_line: l.use_line,
                interne: l.interne,
                cout_egal_vente: l.cout_egal_vente,
                dans_marge: l.dans_marge,
                quantite: l.quantite,
                unite: l.unite,
                tarif_ht: l.tarif_ht,
                cout_ht: l.cout_ht,
                remise_pct: l.remise_pct,
                sort_order: l.sort_order,
              })),
            )
          }
        }
      }
    } else {
      // Devis vierge : 7 blocs canoniques
      for (let i = 0; i < BLOCS_CANONIQUES.length; i++) {
        await supabase.from('devis_categories').insert({
          devis_id: newDevis.id,
          name: BLOCS_CANONIQUES[i].key,
          sort_order: i * 10,
          dans_marge: true,
        })
      }
    }

    setDevisList((p) => [...p, newDevis])
    navigate(`/projets/${projectId}/devis/${newDevis.id}`)
  }

  async function deleteDevis(dvId, e) {
    e.preventDefault()
    e.stopPropagation()
    // Le devis sur lequel un lot est figé mérite un mot : sa suppression met
    // budget_fige_devis_id à NULL (ON DELETE SET NULL), donc le budget se
    // remettrait à suivre le dernier accepté sans bannière ni confirmation.
    const lotFige = lots.find((l) => l.budget_fige_devis_id === dvId)
    const ok = await confirm({
      title: 'Supprimer le devis',
      message: lotFige
        ? `Ce devis et toutes ses lignes seront supprimés définitivement. Le budget réel du lot « ${lotFige.title} » est figé sur lui : il se remettra à suivre la dernière version acceptée, sans autre avertissement.`
        : 'Ce devis et toutes ses lignes seront supprimés définitivement.',
      confirmLabel: 'Supprimer',
      danger: true,
    })
    if (!ok) return
    const { error } = await supabase.from('devis').delete().eq('id', dvId)
    if (error) {
      console.error('[deleteDevis]', error)
      notify.error('Impossible de supprimer le devis')
      return
    }
    setDevisList((p) => p.filter((d) => d.id !== dvId))
  }

  /**
   * Dupliquer un devis en nouvelle version.
   *
   * Le corps de cette fonction etait une copie integrale de
   * `duplicateDevisVersion`, que l'en-tete de ce module disait pourtant deja
   * partagee : la factorisation n'avait jamais ete terminee. Les deux copies
   * ont diverge le 12/12/2026, quand la filiation `source_line_id` n'a ete
   * posee que dans une des deux, et que la duplication faite depuis CETTE page
   * ne la posait donc pas. Il ne reste qu'une implementation.
   */
  async function duplicateDevis(srcDv, e) {
    e.preventDefault()
    e.stopPropagation()
    try {
      const newDevis = await duplicateDevisVersion(srcDv.id, { createdBy: profile?.id })
      if (!newDevis) return
      setDevisList((p) => [...p, newDevis])
      navigate(`/projets/${projectId}/devis/${newDevis.id}`)
    } catch (err) {
      console.error('[duplicateDevis]', err)
      notify.error('Impossible de dupliquer le devis : ' + (err?.message || 'erreur inconnue'))
    }
  }

  async function renameDevis(dv, e) {
    e.preventDefault()
    e.stopPropagation()
    const next = await prompt({
      title: 'Renommer la version',
      message: 'Nom de cette version (laisser vide pour réinitialiser) :',
      placeholder: 'Nom de la version',
      initialValue: dv.title || '',
      confirmLabel: 'Enregistrer',
    })
    if (next === null) return
    const newTitle = next.trim() || null
    const { error } = await supabase.from('devis').update({ title: newTitle }).eq('id', dv.id)
    if (error) {
      console.error('[renameDevis]', error)
      notify.error('Impossible de renommer le devis')
      return
    }
    setDevisList((p) => p.map((d) => (d.id === dv.id ? { ...d, title: newTitle } : d)))
  }

  async function updateStatus(dvId, status, e) {
    e.stopPropagation()
    await supabase.from('devis').update({ status }).eq('id', dvId)
    setDevisList((p) => p.map((d) => (d.id === dvId ? { ...d, status } : d)))
    reload()
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Rendu
  // ─────────────────────────────────────────────────────────────────────────

  // Attente du chargement des permissions avant tout rendu "business".
  // Sans ça, un prestataire sans droit verrait l'UI flash puis disparaître.
  if (permLoading) {
    return (
      <div className="p-6 text-sm text-gray-500">Chargement…</div>
    )
  }

  // Défense en profondeur : ProjetLayout masque déjà l'onglet si canSee est
  // false, mais on garde un fallback ici au cas où quelqu'un atterrirait
  // directement sur l'URL /projets/:id/devis.
  if (!canRead) {
    return (
      <div className="p-6 text-sm text-gray-500">
        Vous n&apos;avez pas la permission d&apos;accéder aux devis de ce projet.
      </div>
    )
  }

  // Si un devisId est dans l'URL → afficher l'éditeur en plein écran.
  // Ce return DOIT venir après tous les hooks (useState/useMemo/useEffect)
  // pour garantir que le nombre de hooks appelés reste stable entre les
  // rendus (sinon : « Rendered fewer hooks than expected »).
  if (devisId) {
    return (
      <div className="flex-1 overflow-hidden flex flex-col h-full">
        <DevisEditor embedded />
      </div>
    )
  }

  const hasAnyLot = lots.length > 0
  const hasAnyDevis = devisList.length > 0

  // Sous-titre dynamique du header : compteurs lots/versions/HT.
  const headerSubtitle = !hasAnyLot
    ? 'Aucun lot pour ce projet'
    : [
        `${activeLots.length} lot${activeLots.length > 1 ? 's' : ''}`,
        totalVersions > 0 && `${totalVersions} version${totalVersions > 1 ? 's' : ''}`,
        globalStats.lotsWithRef > 0 && `${fmtEur(globalStats.totalHT)} HT`,
      ]
        .filter(Boolean)
        .join(' · ')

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
            style={{ background: 'var(--blue-bg)' }}
          >
            <FileText className="w-5 h-5" style={{ color: 'var(--blue)' }} />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold" style={{ color: 'var(--txt)' }}>
              Devis
            </h1>
            <p className="text-xs truncate" style={{ color: 'var(--txt-3)' }}>
              {headerSubtitle}
              {project?.clients?.nom_commercial && ` · ${project.clients.nom_commercial}`}
            </p>
          </div>
        </div>
        {hasAnyLot && canEdit && (
          <button onClick={() => createLot('')} className="btn-secondary btn-sm shrink-0">
            <Package className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Nouveau lot</span>
          </button>
        )}
      </div>

      {/* ── Body : padding cohérent avec MaterielTab/LivrablesTab ─────────── */}
      <div className="p-4 sm:p-6 space-y-4 flex-1">

      {/* ── KPI SYNTHÈSE ──────────────────────────────────────────────────── */}
      {hasAnyDevis && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard
            icon={<Package className="w-3.5 h-3.5" style={{ color: 'var(--purple)' }} />}
            label="Lots actifs"
            value={activeLots.length}
            sub={archivedLots.length ? `${archivedLots.length} archivé(s)` : null}
          />
          <KpiCard
            icon={<Layers className="w-3.5 h-3.5" style={{ color: 'var(--blue)' }} />}
            label="Versions"
            value={totalVersions}
            sub={totalVersions > 1 ? 'toutes lots confondus' : null}
          />
          <KpiCard
            icon={<FileText className="w-3.5 h-3.5" style={{ color: 'var(--txt-3)' }} />}
            label="Total HT (ref.)"
            value={globalStats.lotsWithRef ? fmtEur(globalStats.totalHT) : '—'}
            sub={
              globalStats.lotsWithRef
                ? `${fmtEur(globalStats.totalTTC)} TTC · ${globalStats.lotsWithRef} lot${globalStats.lotsWithRef > 1 ? 's' : ''}`
                : null
            }
          />
          <KpiCard
            icon={<TrendingUp className="w-3.5 h-3.5" style={{ color: 'var(--green)' }} />}
            label="Marge moyenne"
            value={globalStats.lotsWithRef ? fmtPct(globalStats.pctMarge) : '—'}
            valueColor={margeTone}
            sub={globalStats.lotsWithRef ? fmtEur(globalStats.marge) : null}
          />
        </div>
      )}

      {/* ── EMPTY STATE — aucun lot encore ────────────────────────────────── */}
      {!hasAnyLot ? (
        <>
          <div className="card overflow-hidden">
            <div className="p-10 sm:p-14 text-center">
              <div
                className="w-16 h-16 mx-auto mb-5 rounded-2xl flex items-center justify-center shadow-sm"
                style={{ background: 'linear-gradient(135deg, var(--blue-solid), var(--purple))' }}
              >
                <FileText className="w-8 h-8 text-white" />
              </div>
              <h3 className="text-base font-semibold mb-1.5" style={{ color: 'var(--txt)' }}>
                Aucun devis pour ce projet
              </h3>
              <p className="text-sm max-w-md mx-auto mb-6" style={{ color: 'var(--txt-2)' }}>
                Lancez-vous en créant votre premier devis. Un lot «&nbsp;Principal&nbsp;» sera créé
                automatiquement. Vous pourrez ajouter d&apos;autres lots plus tard (ex :
                «&nbsp;Aftermovie&nbsp;», «&nbsp;Vidéos réseaux sociaux&nbsp;»).
              </p>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                {canEdit && (
                  <button onClick={() => createDevis(null, null)} className="btn-primary">
                    <Plus className="w-4 h-4" />
                    Créer un devis vierge
                  </button>
                )}
                {canEdit && (
                  <button
                    disabled
                    className="btn-secondary opacity-60 cursor-not-allowed"
                    title="Disponible prochainement"
                  >
                    <LayoutTemplate className="w-4 h-4" />
                    Depuis un template
                    <span
                      className="ml-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                      style={{ background: 'var(--amber-bg)', color: 'var(--amber)' }}
                    >
                      Bientôt
                    </span>
                  </button>
                )}
                {!canEdit && (
                  <p className="text-xs italic" style={{ color: 'var(--txt-3)' }}>
                    Vous avez accès en lecture seule, demandez un accès édition pour créer des devis.
                  </p>
                )}
              </div>
            </div>
          </div>
          <TemplatesTeaser />
        </>
      ) : (
        // ── LISTE DES LOTS (accordéon) ───────────────────────────────────
        <>
          <div className="space-y-3">
            {activeLots.map((lot) => (
              <LotAccordion
                key={lot.id}
                lot={lot}
                devis={devisByLot[lot.id] || []}
                refDevis={refDevisByLot[lot.id]}
                refSynth={refSynthByLot[lot.id]}
                status={lotStatusMap[lot.id]}
                expanded={isExpanded(lot.id)}
                onToggle={() => toggleLot(lot.id)}
                onRename={(e) => renameLot(lot, e)}
                onArchive={(e) => toggleArchiveLot(lot, e)}
                onDelete={(e) => deleteLot(lot, e)}
                onDeplacerBudget={deplacerBudget}
                onCreateDevis={() => createDevis(lot.id, null)}
                onOpenDevis={(dv) => navigate(`/projets/${projectId}/devis/${dv.id}`)}
                onDuplicateDevis={duplicateDevis}
                onDeleteDevis={deleteDevis}
                onRenameDevis={renameDevis}
                onUpdateStatus={updateStatus}
                devisStats={devisStats}
                projectId={projectId}
                canEdit={canEdit}
                viewsByDevis={viewsByDevis}
              />
            ))}
          </div>

          {/* Bouton global "+ Nouveau lot" en bas si plusieurs lots */}
          {activeLots.length > 0 && canEdit && (
            <div className="flex items-center justify-center pt-1">
              <button
                onClick={() => createLot('')}
                className="btn-ghost btn-sm"
                style={{ color: 'var(--txt-3)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter un lot
              </button>
            </div>
          )}

          {/* ── Lots archivés ─────────────────────────────────────────── */}
          {archivedLots.length > 0 && (
            <div className="card overflow-hidden">
              <button
                onClick={() => setShowArchived((p) => !p)}
                className="w-full px-4 py-3 flex items-center gap-2 transition-colors"
                style={{ color: 'var(--txt-3)' }}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hov)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = '')}
              >
                {showArchived ? (
                  <ChevronDown className="w-4 h-4" style={{ color: 'var(--txt-3)' }} />
                ) : (
                  <ChevronRight className="w-4 h-4" style={{ color: 'var(--txt-3)' }} />
                )}
                <Archive className="w-3.5 h-3.5" style={{ color: 'var(--txt-3)' }} />
                <span
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--txt-3)' }}
                >
                  {archivedLots.length} lot{archivedLots.length > 1 ? 's' : ''} archivé
                  {archivedLots.length > 1 ? 's' : ''}
                </span>
              </button>
              {showArchived && (
                <div style={{ borderTop: '1px solid var(--brd-sub)' }}>
                  {archivedLots.map((lot) => (
                    <LotAccordion
                      key={lot.id}
                      lot={lot}
                      devis={devisByLot[lot.id] || []}
                      refDevis={refDevisByLot[lot.id]}
                      refSynth={refSynthByLot[lot.id]}
                      status={lotStatusMap[lot.id]}
                      expanded={isExpanded(lot.id)}
                      onToggle={() => toggleLot(lot.id)}
                      onRename={(e) => renameLot(lot, e)}
                      onArchive={(e) => toggleArchiveLot(lot, e)}
                      onDelete={(e) => deleteLot(lot, e)}
                      onCreateDevis={() => createDevis(lot.id, null)}
                      onOpenDevis={(dv) => navigate(`/projets/${projectId}/devis/${dv.id}`)}
                      onDuplicateDevis={duplicateDevis}
                      onDeleteDevis={deleteDevis}
                      onRenameDevis={renameDevis}
                      onUpdateStatus={updateStatus}
                      devisStats={devisStats}
                      projectId={projectId}
                      canEdit={canEdit}
                      isArchived
                      viewsByDevis={viewsByDevis}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          <TemplatesTeaser compact />
        </>
      )}
      </div>{/* /body */}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Accordéon d'un lot
// ─────────────────────────────────────────────────────────────────────────────
function LotAccordion({
  lot,
  devis,
  refDevis,
  refSynth,
  status,
  expanded,
  onToggle,
  onRename,
  onArchive,
  onDelete,
  onDeplacerBudget,
  onCreateDevis,
  onOpenDevis,
  onDuplicateDevis,
  onDeleteDevis,
  onRenameDevis,
  onUpdateStatus,
  devisStats,
  projectId,
  canEdit = true,
  isArchived = false,
  viewsByDevis = {},
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef(null)

  // Une version acceptée plus récente que celle sur laquelle le budget est
  // figé. Le client accepte depuis la page publique, sans que personne du
  // Desk soit là : on propose, on ne déplace jamais tout seul.
  const devisPlusRecent = devisAccepteApresFigeage(devis, lot)
  const devisFige = lot?.budget_fige_devis_id
    ? devis.find((d) => d.id === lot.budget_fige_devis_id)
    : null

  // Fermeture auto du menu au click extérieur
  useEffect(() => {
    if (!menuOpen) return
    const onClick = (ev) => {
      if (menuRef.current && !menuRef.current.contains(ev.target)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [menuOpen])

  const statusCfg = LOT_STATUS[status] || LOT_STATUS.brouillon
  const margeTone = !refSynth
    ? 'text-gray-400'
    : refSynth.pctMargeFinale > 0.2
      ? 'text-green-600'
      : refSynth.pctMargeFinale < 0
        ? 'text-red-600'
        : 'text-amber-600'

  return (
    <div className={`card overflow-hidden ${isArchived ? 'opacity-75' : ''}`}>
      {/* ── Header du lot ─────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50/50 transition-colors">
        <button
          onClick={onToggle}
          className="shrink-0 p-1 -m-1 text-gray-400 hover:text-gray-600 transition-colors"
          title={expanded ? 'Replier' : 'Déplier'}
        >
          {expanded ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronRight className="w-4 h-4" />
          )}
        </button>

        <div
          className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
          style={{ background: statusCfg.bg }}
        >
          <Package className="w-4 h-4" style={{ color: statusCfg.color }} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-gray-900 truncate">{lot.title}</h3>
            {canEdit && (
              <button
                onClick={onRename}
                title="Renommer ce lot"
                className="p-0.5 rounded text-gray-300 hover:text-gray-600 hover:bg-gray-100 transition-colors"
              >
                <Pencil className="w-3 h-3" />
              </button>
            )}
            <span
              className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider"
              style={{ color: statusCfg.color, background: statusCfg.bg }}
            >
              {statusCfg.label}
            </span>
            {isArchived && (
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-medium text-gray-500 bg-gray-100">
                <Archive className="w-2.5 h-2.5" />
                Archivé
              </span>
            )}
          </div>
          <p className="text-[11px] text-gray-400 mt-0.5">
            {lot.numero && `${lot.numero} · `}
            {devis.length} version{devis.length > 1 ? 's' : ''}
            {refDevis && ` · Réf. ${formatNumeroDevis(lot, refDevis) || `V${refDevis.version_number}`}`}
          </p>
        </div>

        {/* Montants synthèse lot (masqués sous md) */}
        {refSynth && (
          <div className="hidden md:flex items-center gap-5 shrink-0">
            <div className="text-right">
              <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold">HT</p>
              <p className="text-sm font-bold text-gray-900 tabular-nums">
                {fmtEur(refSynth.totalHTFinal)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold">
                Marge
              </p>
              <p className={`text-sm font-bold tabular-nums ${margeTone}`}>
                {fmtPct(refSynth.pctMargeFinale)}
              </p>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {!isArchived && canEdit && (
            <button
              onClick={onCreateDevis}
              title="Nouvelle version dans ce lot"
              className="btn-primary btn-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              Version
            </button>
          )}
          {canEdit && (
          <div className="relative" ref={menuRef}>
            <button
              onClick={(e) => {
                e.stopPropagation()
                setMenuOpen((p) => !p)
              }}
              title="Actions sur ce lot"
              className="btn-ghost btn-sm text-gray-400 hover:text-gray-700"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
            {menuOpen && (
              <div
                className="absolute right-0 top-full mt-1 w-52 bg-white border border-gray-200 rounded-lg shadow-lg z-10 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={(e) => {
                    setMenuOpen(false)
                    onRename(e)
                  }}
                  className="w-full px-3 py-2 text-left text-xs hover:bg-gray-50 flex items-center gap-2 text-gray-700"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Renommer le lot
                </button>
                {lot.public_token && (
                  <button
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setMenuOpen(false)
                      navigator.clipboard.writeText(
                        `${window.location.origin}/devis/lot/${lot.public_token}`,
                      )
                      notify.success('Lien de la proposition copié (versions envoyées du lot)')
                    }}
                    className="w-full px-3 py-2 text-left text-xs hover:bg-gray-50 flex items-center gap-2 text-gray-700"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Lien client du lot
                  </button>
                )}
                <button
                  onClick={(e) => {
                    setMenuOpen(false)
                    onArchive(e)
                  }}
                  className="w-full px-3 py-2 text-left text-xs hover:bg-gray-50 flex items-center gap-2 text-gray-700"
                >
                  {isArchived ? (
                    <>
                      <ArchiveRestore className="w-3.5 h-3.5" />
                      Désarchiver
                    </>
                  ) : (
                    <>
                      <Archive className="w-3.5 h-3.5" />
                      Archiver
                    </>
                  )}
                </button>
                {devis.length === 0 && (
                  <>
                    <div className="border-t border-gray-100 my-1" />
                    <button
                      onClick={(e) => {
                        setMenuOpen(false)
                        onDelete(e)
                      }}
                      className="w-full px-3 py-2 text-left text-xs hover:bg-red-50 flex items-center gap-2 text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer le lot
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          )}
        </div>
      </div>

      {/* ── Le budget suit encore une version précédente ──────────────── */}
      {/* Rien à proposer sur un lot archivé : le figeage y reste comme trace,
          et le rendu archivé ne passe pas onDeplacerBudget. */}
      {!isArchived && devisPlusRecent && devisFige && (
        <div
          className="flex items-center gap-2 px-4 py-2 border-t"
          style={{ background: 'var(--orange-bg)', borderColor: 'var(--orange-brd)' }}
        >
          <AlertTriangle
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: 'var(--orange)' }}
          />
          <p className="text-[11px] flex-1 min-w-0" style={{ color: 'var(--txt)' }}>
            {messageDeplacementBudget(lot, devisFige, devisPlusRecent)}
          </p>
          {canEdit && (
            <button
              onClick={(e) => {
                e.stopPropagation()
                onDeplacerBudget(lot, devisPlusRecent)
              }}
              className="btn-secondary btn-sm shrink-0"
              style={{ color: 'var(--orange)' }}
            >
              Déplacer le budget
            </button>
          )}
        </div>
      )}

      {/* ── Corps : liste des versions ───────────────────────────────── */}
      {expanded && (
        <div className="border-t border-gray-100">
          {devis.length === 0 ? (
            <div className="px-5 py-6 text-center">
              <p className="text-xs text-gray-500 mb-3">Aucune version dans ce lot.</p>
              {!isArchived && canEdit && (
                <button onClick={onCreateDevis} className="btn-primary btn-sm">
                  <Plus className="w-3.5 h-3.5" />
                  Créer la première version
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {(() => {
                // Ordre d'affichage : plus récent en haut (desc par version_number)
                const sorted = [...devis].sort(
                  (a, b) => (b.version_number || 0) - (a.version_number || 0),
                )
                const titleCounts = sorted.reduce((acc, d) => {
                  const t = (d.title || `Devis V${d.version_number}`).trim()
                  acc[t] = (acc[t] || 0) + 1
                  return acc
                }, {})
                return sorted.map((dv, idx) => {
                  const s = devisStats[dv.id]
                  const isRef = refDevis && refDevis.id === dv.id

                  // Diff vs version précédente (idx+1 dans sorted desc = celle juste avant)
                  const prevDv = sorted[idx + 1]
                  const prevStats = prevDv ? devisStats[prevDv.id] : null
                  const diffHT = s && prevStats ? s.totalHTFinal - prevStats.totalHTFinal : null
                  const diffMargePts =
                    s && prevStats
                      ? (s.pctMargeFinale - prevStats.pctMargeFinale) * 100
                      : null

                  const titleKey = (dv.title || `Devis V${dv.version_number}`).trim()
                  const isDuplicate = titleCounts[titleKey] > 1

                  const rowMargeTone = !s
                    ? 'text-gray-400'
                    : s.pctMargeFinale > 0.2
                      ? 'text-green-600'
                      : s.pctMargeFinale < 0
                        ? 'text-red-600'
                        : 'text-amber-600'

                  return (
                    <Link
                      key={dv.id}
                      to={`/projets/${projectId}/devis/${dv.id}`}
                      className="cible-tactile flex items-center gap-4 px-4 sm:px-5 py-3 hover:bg-blue-50/30 group transition-colors relative"
                      onClick={(e) => {
                        // Empêche la navigation si on a cliqué sur un bouton d'action
                        if (e.target.closest('button, select')) e.preventDefault()
                      }}
                    >
                      {isRef && (
                        <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-green-500" />
                      )}

                      <div
                        className={`
                          w-10 h-10 rounded-lg flex items-center justify-center shrink-0 font-bold text-xs
                          ring-1 ring-inset
                          ${
                            isRef
                              ? 'bg-green-50 text-green-700 ring-green-200'
                              : 'bg-blue-50 text-blue-600 ring-blue-100'
                          }
                        `}
                      >
                        V{dv.version_number}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-semibold text-gray-900 truncate">
                            {dv.title || `Devis V${dv.version_number}`}
                          </span>
                          {canEdit && (
                            <button
                              onClick={(e) => onRenameDevis(dv, e)}
                              title={
                                isDuplicate
                                  ? 'Plusieurs versions portent ce nom, renomme pour les distinguer'
                                  : 'Renommer cette version'
                              }
                              className={`p-1 rounded transition-colors ${
                                isDuplicate
                                  ? 'text-amber-500 hover:text-amber-600 hover:bg-amber-50'
                                  : 'text-gray-300 hover:text-gray-600 hover:bg-gray-100'
                              }`}
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                          {isRef && (
                            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-green-100 text-green-700 rounded font-bold uppercase tracking-wider">
                              <Star className="w-2.5 h-2.5 fill-current" />
                              Référence
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Créé le {new Date(dv.created_at).toLocaleDateString('fr-FR')}
                          {dv.updated_at &&
                            dv.updated_at !== dv.created_at &&
                            ` · Modifié ${new Date(dv.updated_at).toLocaleDateString('fr-FR')}`}
                          {dv.sent_at &&
                            ` · Envoyé le ${new Date(dv.sent_at).toLocaleDateString('fr-FR')}`}
                          {(dv.status === 'envoye' || dv.status === 'accepte') &&
                            (viewsByDevis[dv.id]?.views ? (
                              <span
                                className="text-blue-500"
                                title={
                                  viewsByDevis[dv.id].lastViewAt
                                    ? `Dernière consultation : ${new Date(viewsByDevis[dv.id].lastViewAt).toLocaleString('fr-FR')}`
                                    : undefined
                                }
                              >
                                {` · Vu ${viewsByDevis[dv.id].views} fois`}
                              </span>
                            ) : (
                              <span className="text-gray-300">{' · Jamais ouvert'}</span>
                            ))}
                        </p>
                      </div>

                      {s && (
                        <div className="hidden md:flex items-center gap-6 lg:gap-8">
                          <div className="text-right">
                            <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold">
                              HT
                            </p>
                            <p className="text-sm font-bold text-gray-900 tabular-nums">
                              {fmtEur(s.totalHTFinal)}
                            </p>
                            {diffHT !== null && (
                              <p
                                className={`text-[10px] tabular-nums mt-0.5 font-medium ${
                                  Math.abs(diffHT) < 0.01
                                    ? 'text-gray-300'
                                    : diffHT > 0
                                      ? 'text-green-500'
                                      : 'text-red-500'
                                }`}
                                title={`Écart vs V${prevDv.version_number}`}
                              >
                                {Math.abs(diffHT) < 0.01
                                  ? '='
                                  : `${diffHT > 0 ? '+' : ''}${fmtEur(diffHT)}`}
                              </p>
                            )}
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold">
                              Marge
                            </p>
                            <p className={`text-sm font-bold tabular-nums ${rowMargeTone}`}>
                              {fmtPct(s.pctMargeFinale)}
                            </p>
                            {diffMargePts !== null && (
                              <p
                                className={`text-[10px] tabular-nums mt-0.5 font-medium ${
                                  Math.abs(diffMargePts) < 0.05
                                    ? 'text-gray-300'
                                    : diffMargePts > 0
                                      ? 'text-green-500'
                                      : 'text-red-500'
                                }`}
                                title={`Écart vs V${prevDv.version_number}`}
                              >
                                {Math.abs(diffMargePts) < 0.05
                                  ? '='
                                  : `${diffMargePts > 0 ? '+' : ''}${diffMargePts.toFixed(1)} pts`}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      <div
                        className="flex items-center gap-2 shrink-0"
                        onClick={(e) => e.preventDefault()}
                      >
                        <select
                          value={dv.status}
                          onChange={(e) => onUpdateStatus(dv.id, e.target.value, e)}
                          disabled={!canEdit}
                          className={`
                            text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 cursor-pointer
                            focus:outline-none focus:border-blue-400 font-semibold
                            disabled:cursor-not-allowed disabled:opacity-70
                            ${STATUS_MAP[dv.status]?.cls || ''}
                          `}
                        >
                          {Object.entries(STATUS_MAP).map(([val, { label }]) => (
                            <option key={val} value={val}>
                              {label}
                            </option>
                          ))}
                        </select>

                        {canEdit && (
                          <div className="flex items-center gap-0.5">
                            <button
                              onClick={(e) => onDuplicateDevis(dv, e)}
                              title="Dupliquer cette version dans ce lot"
                              className="btn-ghost btn-sm text-gray-400 hover:text-blue-600"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={(e) => onDeleteDevis(dv.id, e)}
                              title="Supprimer ce devis"
                              className="btn-ghost btn-sm text-gray-400 hover:text-red-500"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </Link>
                  )
                })
              })()}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Sous-composants ─────────────────────────────────────────────────────────

function KpiCard({ icon, label, value, sub, valueColor }) {
  return (
    <div className="card p-3.5">
      <div className="flex items-center gap-1.5 mb-1.5">
        {icon}
        <p
          className="text-[10px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--txt-3)' }}
        >
          {label}
        </p>
      </div>
      <p
        className="text-xl font-bold tabular-nums"
        style={{ color: valueColor || 'var(--txt)' }}
      >
        {value}
      </p>
      {sub && (
        <p className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--txt-3)' }}>
          {sub}
        </p>
      )}
    </div>
  )
}

function TemplatesTeaser({ compact = false }) {
  return (
    <div className={`card overflow-hidden border-dashed ${compact ? '' : 'mt-1'}`}>
      <div className={`flex items-center gap-3 ${compact ? 'p-3.5' : 'p-4 sm:p-5'}`}>
        <div
          className={`shrink-0 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shadow-sm ${compact ? 'w-9 h-9' : 'w-11 h-11'}`}
        >
          <Sparkles className={`text-white ${compact ? 'w-4 h-4' : 'w-5 h-5'}`} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className={`font-semibold text-gray-900 ${compact ? 'text-xs' : 'text-sm'}`}>
              Templates de devis
            </h3>
            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">
              Bientôt
            </span>
          </div>
          <p className={`text-gray-500 mt-0.5 ${compact ? 'text-[11px]' : 'text-xs'}`}>
            Gagnez du temps en pré-remplissant vos devis depuis vos modèles favoris (Captation Live,
            Pub, Corporate…).
          </p>
        </div>
      </div>
    </div>
  )
}
