// ════════════════════════════════════════════════════════════════════════════
// MaterielTab — page "Matériel" d'un projet (refonte blocs)
// ════════════════════════════════════════════════════════════════════════════
//
// Version minimaliste orchestrant :
//   - un header global (MaterielHeader) avec versions + actions globales
//   - une liste de blocs (BlockList) empilés verticalement
//   - un panneau latéral (LoueurRecapPanel) sur demande
//
// Les états sont portés par `useMateriel(projectId)`, toute la logique
// métier se situe dans le hook / lib/materiel. Cette page ne fait que
// câbler les handlers + gérer deux états UI purs :
//   - `recapOpen` (slide-over récap loueurs)
//   - `detailed` (déjà persisté via localStorage dans le hook)
//
// Gating : `useProjectPermissions(projectId).can('materiel', 'edit')`.
// ════════════════════════════════════════════════════════════════════════════

import { useCallback, useMemo, useRef, useState } from 'react'
import { Package, Plus } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useMateriel } from '../../hooks/useMateriel'
import { useMaterielPresence } from '../../hooks/useMaterielPresence'
import { useProjectPermissions } from '../../hooks/useProjectPermissions'
import { useProjet } from '../ProjetLayout'
import { notify } from '../../lib/notify'
import MaterielHeader from '../../features/materiel/components/MaterielHeader'
import MaterielListesGrid, { MaterielListeBar } from '../../features/materiel/components/MaterielListesGrid'
import MaterielFilterBar, {
  EMPTY_MATOS_FILTERS,
  hasActiveFilters,
  itemMatchesFilters,
} from '../../features/materiel/components/MaterielFilterBar'
import MaterielBulkBar from '../../features/materiel/components/MaterielBulkBar'
import MaterielImportModal from '../../features/materiel/components/MaterielImportModal'
import { exportListeExcel } from '../../features/materiel/matosExcel'
import BlockList from '../../features/materiel/components/BlockList'
import LoueurRecapPanel from '../../features/materiel/components/LoueurRecapPanel'
import MaterielPhotosPanel from '../../features/materiel/components/MaterielPhotosPanel'
import ExportLoueurModal from '../../features/materiel/components/ExportLoueurModal'
import PdfPreviewModal from '../../features/materiel/components/PdfPreviewModal'
import BilanExportModal from '../../features/materiel/components/BilanExportModal'
import ShareChecklistModal from '../../features/materiel/components/ShareChecklistModal'
import MaterielShareModal from '../../features/materiel/components/MaterielShareModal'
import LoueurDocsPanel from '../../features/materiel/components/LoueurDocsPanel'
import {
  exportMatosGlobalPDF,
  exportMatosChecklistPDF,
  exportMatosLoueursPDF,
  exportMatosLoueursZip,
} from '../../features/materiel/matosPdfExport'
import {
  closeEssaisAsAdmin,
  reopenMatosVersion,
} from '../../lib/matosCloture'
// MAT-13C : rendu / loueur — clôture et ré-ouverture de la phase rendu.
import {
  bonRetourPdfFilename,
  closeCheckRenduAuthed,
  reopenMatosVersionRendu,
  uploadBonRetourArchive,
} from '../../lib/matosRendu'
import { isUnassignedRecap, fetchRecapProjet } from '../../lib/materiel'
import { confirm, prompt } from '../../lib/confirm'

const OUTIL_KEY = 'materiel'

export default function MaterielTab() {
  const { id: projectId } = useParams()
  const navigate = useNavigate()
  const ctx = useProjet()
  const project = ctx?.project
  const { org, user, profile } = useAuth()
  const orgId = org?.id
  // Nom à afficher dans le bilan PDF (Clôturé par X). Fallback sur l'email si
  // le profil n'a pas encore de full_name renseigné (ancien compte). Le prompt
  // de clôture permettra toujours de surcharger.
  const defaultUserName =
    profile?.full_name?.trim() ||
    user?.user_metadata?.full_name?.trim() ||
    user?.email ||
    ''
  const { can } = useProjectPermissions(projectId)
  const canEdit = can(OUTIL_KEY, 'edit')

  const mat = useMateriel(projectId)
  // EQUIPE-RT-PRESENCE pattern : présence collaborative + soft-lock per-item.
  // Affiche les avatars des autres admins en haut à droite (MaterielHeader)
  // et highlight les ItemRow en cours d'édition par un autre admin.
  const {
    othersOnPage: presenceOthers,
    othersEditingByItem,
    setMyEditingItemId,
  } = useMaterielPresence(projectId)
  const {
    loading,
    detailLoading,
    versions,
    allVersions,
    listes,
    activeListe,
    setActiveListeId,
    activeVersion,
    activeVersionId,
    setActiveVersionId,
    blocks,
    items,
    itemsByBlock,
    loueursByItem,
    loueursById,
    loueurs,
    materielBdd,
    flagCounts,
    checklistProgress,
    recapByLoueur,
    infosLogistiqueByLoueur, // MAT-20
    actions,
  } = mat

  // ─── MAT-DUP-HIGHLIGHT : feedback visuel après duplication d'un bloc ────
  // Quand l'user duplique un bloc, on met l'id du nouveau dans cet état :
  // BlockList le propage à Block, qui scroll dessus + affiche un ring bleu
  // pendant ~2.5s. Auto-clear par timeout.
  // Note d'ordre : ce bloc DOIT venir APRÈS la destructure `actions` ci-dessus,
  // sinon ReferenceError: cannot access 'actions' before initialization (TDZ).
  const [highlightedBlockId, setHighlightedBlockId] = useState(null)
  const highlightTimerRef = useRef(null)
  const triggerBlockHighlight = useCallback((blockId) => {
    if (!blockId) return
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current)
    setHighlightedBlockId(blockId)
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedBlockId(null)
      highlightTimerRef.current = null
    }, 2500)
  }, [])

  // Wrapping : on intercepte actions.duplicateBlock pour déclencher le
  // highlight une fois la duplication réussie. Les autres actions passent
  // tel quel. Mémoïsé pour préserver la stabilité de la référence quand
  // `actions` ne change pas.
  const augmentedActions = useMemo(
    () => ({
      ...actions,
      duplicateBlock: async (blockId) => {
        const newBlock = await actions.duplicateBlock(blockId)
        if (newBlock?.id) triggerBlockHighlight(newBlock.id)
        return newBlock
      },
    }),
    [actions, triggerBlockHighlight],
  )

  const [recapOpen, setRecapOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  // MAT-SHARE-4 : modale de gestion des tokens de partage public web
  // (read-only). Ouverte depuis l'entrée "Lien web partageable" du menu
  // Partager (cf. ExportPdfMenu). Distincte de ShareChecklistModal qui
  // pilote les tokens de mode chantier (anon, écriture).
  const [shareWebOpen, setShareWebOpen] = useState(false)
  // MAT-13C : phase initiale du ShareChecklistModal. 'essais' quand ouvert
  // depuis le dropdown Essais, 'rendu' depuis le dropdown Rendu. L'utilisateur
  // peut ensuite basculer via les chips intra-modal.
  const [sharePhase, setSharePhase] = useState('essais')
  // MAT-11D : panneau latéral Photos (audit transversal des photos de la
  // version). Conditionnellement monté (cf. fin du composant) pour que le
  // hook useCheckAuthedSession dans MaterielPhotosPanel ne se déclenche qu'à
  // l'ouverture — pas de fetch parasite en background.
  const [photosPanelOpen, setPhotosPanelOpen] = useState(false)
  // MAT-22 : modale d'export bilan avec choix (global / ZIP / loueur unique)
  // + preview inline. Remplace l'ancien bouton "Aperçu bilan" qui téléchargeait
  // directement le ZIP sans preview.
  const [bilanExportOpen, setBilanExportOpen] = useState(false)

  // ─── MAT-14 : Mode chantier authentifié ─────────────────────────────────
  // Ouvre la route plein écran `/projets/:id/materiel/check/:versionId`
  // pour l'utilisateur connecté. La route résout l'active version si le
  // segment versionId est omis, donc passer l'id explicite reste safe si
  // activeVersionId est null (rare — mais on retombe proprement).
  const handleOpenChantierMode = useCallback(() => {
    if (!projectId) return
    const suffix = activeVersionId ? `/${activeVersionId}` : ''
    navigate(`/projets/${projectId}/materiel/check${suffix}`)
  }, [navigate, projectId, activeVersionId])

  // ─── MAT-13C : Mode chantier rendu (loueur / retour) ────────────────────
  // Variante rendu : même pattern navigate, route distincte `/materiel/rendu/:versionId`.
  // La page RenduSession affichera un banner "essais non clos" si nécessaire
  // (UX-only, aucun verrou SQL côté MAT-13A).
  const handleOpenChantierModeRendu = useCallback(() => {
    if (!projectId) return
    const suffix = activeVersionId ? `/${activeVersionId}` : ''
    navigate(`/projets/${projectId}/materiel/rendu${suffix}`)
  }, [navigate, projectId, activeVersionId])

  // ─── MAT-13C : Ouvrir le ShareChecklistModal sur la phase essais/rendu ──
  const handleOpenShareEssais = useCallback(() => {
    setSharePhase('essais')
    setShareOpen(true)
  }, [])
  const handleOpenShareRendu = useCallback(() => {
    setSharePhase('rendu')
    setShareOpen(true)
  }, [])

  // ─── Export PDF (MAT-7) ─────────────────────────────────────────────────
  // MAT-OUTILS : sélection multiple d'items (mode + Set d'ids). Quitter le
  // mode vide la sélection ; chaque action en masse aussi.
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const toggleSelectItem = useCallback((id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  // MAT-OUTILS : sélection par bloc — coche/décoche une liste d'ids d'un coup.
  const selectManyItems = useCallback((ids, selected) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (selected) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }, [])

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set())
    setSelectionMode(false)
  }, [])
  const runBulk = useCallback(
    async (fn, successMsg) => {
      const ids = Array.from(selectedIds)
      try {
        await fn(ids)
        notify.success(successMsg)
        setSelectedIds(new Set())
      } catch (err) {
        notify.error('Action groupée échouée : ' + (err?.message || err))
      }
    },
    [selectedIds],
  )

  // MAT-OUTILS : recherche + filtres client-side sur la liste ouverte.
  // Les blocs sans résultat sont masqués tant qu'un filtre est actif.
  const [matFilters, setMatFilters] = useState({ ...EMPTY_MATOS_FILTERS })
  const filtersActive = hasActiveFilters(matFilters)
  const { filteredBlocks, filteredItemsByBlock, filteredCount } = useMemo(() => {
    if (!filtersActive) {
      return { filteredBlocks: blocks, filteredItemsByBlock: itemsByBlock, filteredCount: null }
    }
    const map = new Map()
    let count = 0
    for (const [blockId, blockItems] of itemsByBlock.entries()) {
      const kept = blockItems.filter((it) =>
        itemMatchesFilters(it, matFilters, loueursByItem.get(it.id) || []),
      )
      if (kept.length) {
        map.set(blockId, kept)
        count += kept.length
      }
    }
    return {
      filteredBlocks: blocks.filter((b) => map.has(b.id)),
      filteredItemsByBlock: map,
      filteredCount: count,
    }
  }, [filtersActive, matFilters, blocks, itemsByBlock, loueursByItem])

  // MATOS-LISTES : récap loueurs TOUT LE PROJET (agrégation des versions
  // actives de toutes les listes), ouvert depuis la grille.
  const [recapProjet, setRecapProjet] = useState(null) // { recap, listes } | null
  const handleOpenRecapProjet = useCallback(async () => {
    try {
      const data = await fetchRecapProjet(projectId)
      setRecapProjet(data)
    } catch (err) {
      notify.error('Récap projet impossible : ' + (err?.message || err))
    }
  }, [projectId])

  // previewState : doc prêt à prévisualiser (ou ZIP prêt à télécharger).
  //   { open, title, url, filename, download, revoke, isZip }
  const [previewState, setPreviewState] = useState(null)
  const [exportLoueurOpen, setExportLoueurOpen] = useState(false)
  // Garde-fou anti double-clic sur les exports (génération asynchrone).
  const exportingRef = useRef(false)

  const closePreview = useCallback(() => {
    setPreviewState((prev) => {
      if (prev?.revoke) {
        try {
          prev.revoke()
        } catch {
          /* no-op */
        }
      }
      return null
    })
  }, [])

  const runExport = useCallback(
    async (fn, label) => {
      if (exportingRef.current) return
      if (!activeVersion) {
        notify.error('Aucune version active')
        return
      }
      exportingRef.current = true
      try {
        const result = await fn()
        // Si ZIP : on télécharge directement (pas de preview possible).
        if (result.isZip) {
          result.download()
          // On laisse le blob vivant quelques secondes pour que le download démarre
          // puis on révoque — setTimeout est suffisant ici.
          setTimeout(() => {
            try {
              result.revoke()
            } catch {
              /* no-op */
            }
          }, 2000)
          notify.success('Archive ZIP téléchargée')
          return
        }
        setPreviewState({
          open: true,
          title: label,
          url: result.url,
          filename: result.filename,
          download: result.download,
          revoke: result.revoke,
          isZip: false,
        })
      } catch (err) {
        notify.error('Erreur export PDF : ' + (err?.message || err))
      } finally {
        exportingRef.current = false
      }
    },
    [activeVersion],
  )

  const handleExportGlobal = useCallback(() => {
    runExport(
      () =>
        exportMatosGlobalPDF({
          project,
          activeVersion,
          blocks,
          itemsByBlock,
          loueursByItem,
          loueursById,
          org,
          infosLogistiqueByLoueur, // MAT-20
        }),
      'Liste globale',
    )
  }, [runExport, project, activeVersion, blocks, itemsByBlock, loueursByItem, loueursById, org, infosLogistiqueByLoueur])

  const handleExportChecklist = useCallback(() => {
    runExport(
      () =>
        exportMatosChecklistPDF({
          project,
          activeVersion,
          blocks,
          itemsByBlock,
          loueursByItem,
          loueursById,
          org,
        }),
      'Checklist tournage',
    )
  }, [runExport, project, activeVersion, blocks, itemsByBlock, loueursByItem, loueursById, org])

  // MAT-OUTILS ④ : export Excel (.xlsx) de la liste ouverte. Pas de preview
  // (fichier binaire) — téléchargement direct via SheetJS.
  const handleExportExcel = useCallback(async () => {
    try {
      const n = await exportListeExcel({
        projectTitle: project?.ref_projet || project?.title,
        listeTitre: activeListe?.titre,
        versionNumero: activeVersion?.numero,
        blocks,
        itemsByBlock,
        loueursByItem,
        loueursById,
      })
      notify.success(`Excel exporté (${n} item${n > 1 ? 's' : ''}).`)
    } catch (err) {
      notify.error('Export Excel impossible : ' + (err?.message || err))
    }
  }, [project, activeListe, activeVersion, blocks, itemsByBlock, loueursByItem, loueursById])

  // MAT-OUTILS ④ : import CSV/Excel → modale de mapping puis insertion.
  const [importOpen, setImportOpen] = useState(false)
  const handleImport = useCallback(
    async ({ blockId, newBlockTitre, items }) => {
      const n = await actions.importItems({ blockId, newBlockTitre, items })
      notify.success(`${n} item${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''}.`)
    },
    [actions],
  )

  const handleExportByLoueur = useCallback(() => {
    // MAT-18 : on ignore le groupe synthétique "Non assigné" pour tester
    // s'il y a quelque chose à exporter. Si seul "Non assigné" est présent,
    // on notifie comme si la version n'avait aucun loueur attribué.
    const realCount =
      recapByLoueur?.filter((r) => !isUnassignedRecap(r)).length ?? 0
    if (!realCount) {
      notify.info('Aucun loueur affecté sur cette version')
      return
    }
    setExportLoueurOpen(true)
  }, [recapByLoueur])

  const handleExportLoueurConfirm = useCallback(
    ({ selectedIds, format, includeLabels = false, includeRemarques = false }) => {
      setExportLoueurOpen(false)
      if (format === 'zip') {
        runExport(
          () =>
            exportMatosLoueursZip({
              project,
              activeVersion,
              recapByLoueur,
              org,
              selectedLoueurIds: selectedIds,
              infosLogistiqueByLoueur, // MAT-20
              includeLabels,
              includeRemarques,
            }),
          'Par loueur (ZIP)',
        )
      } else {
        runExport(
          () =>
            exportMatosLoueursPDF({
              project,
              activeVersion,
              recapByLoueur,
              org,
              selectedLoueurIds: selectedIds,
              infosLogistiqueByLoueur, // MAT-20
              includeLabels,
              includeRemarques,
            }),
          'Par loueur',
        )
      }
    },
    [runExport, project, activeVersion, recapByLoueur, org, infosLogistiqueByLoueur],
  )

  // ─── Handlers ────────────────────────────────────────────────────────────
  async function handleCreateVersion() {
    if (!canEdit) return
    try {
      await actions.createVersion({})
      notify.success('Nouvelle version créée')
    } catch (err) {
      notify.error('Erreur création version : ' + (err?.message || err))
    }
  }

  async function handleDuplicateVersion() {
    if (!canEdit || !activeVersionId) return
    try {
      await actions.duplicateVersion(activeVersionId)
      notify.success('Version dupliquée')
    } catch (err) {
      notify.error('Erreur duplication : ' + (err?.message || err))
    }
  }

  async function handleRestoreVersion(versionId) {
    try {
      await actions.restoreVersion(versionId)
      notify.success('Version restaurée')
    } catch (err) {
      notify.error('Erreur restauration : ' + (err?.message || err))
    }
  }

  async function handleRenameVersion(versionId, label) {
    try {
      await actions.updateVersion(versionId, { label })
    } catch (err) {
      notify.error('Erreur renommage : ' + (err?.message || err))
    }
  }

  async function handleDeleteVersion(versionId) {
    try {
      await actions.deleteVersion(versionId)
      notify.success('Version supprimée')
    } catch (err) {
      notify.error('Erreur suppression : ' + (err?.message || err))
    }
  }

  // ─── MAT-22 : Export bilan avec choix (global / ZIP / loueur) + preview ──
  //
  // Remplace l'ancien `previewBilanAsAdmin` + runExport qui téléchargeait
  // directement le ZIP. Désormais, on ouvre `BilanExportModal` qui fetch le
  // snapshot une fois et laisse l'utilisateur choisir le format avec preview
  // inline avant de télécharger. Aucune écriture DB / Storage ici.
  const handlePreviewBilan = useCallback(() => {
    if (!activeVersion) return
    setBilanExportOpen(true)
  }, [activeVersion])

  // ─── MAT-12 : Clôture essais + bilan PDF ────────────────────────────────
  //
  // handleCloseEssais :
  //   1. Prompt pour confirmer + éditer le nom affiché dans le bilan
  //   2. closeEssaisAsAdmin : crée un token admin éphémère, fetch la session,
  //      agrège, build le ZIP (PDF global + PDFs par loueur), upload, RPC close
  //   3. Téléchargement immédiat du ZIP local (bonus UX : l'admin a la copie
  //      avant même qu'il ouvre le viewer docs)
  //   4. Refresh pour que la version affiche `closed_at` et que le nouveau
  //      matos_version_attachment "Bilan essais V{n}" apparaisse dans les docs
  async function handleCloseEssais() {
    if (!canEdit || !activeVersion) return
    if (activeVersion.closed_at) {
      notify.info('Cette version est déjà clôturée')
      return
    }
    const name = await prompt({
      title: 'Clôturer les essais',
      message:
        'Génère le bilan PDF (global + par loueur) et pose la version en lecture seule. Tu pourras toujours ré-ouvrir si besoin.',
      placeholder: 'Prénom / Nom',
      initialValue: defaultUserName,
      required: true,
      confirmLabel: 'Clôturer & générer le bilan',
    })
    if (!name) return
    try {
      const { payload, zip } = await closeEssaisAsAdmin({
        versionId: activeVersion.id,
        userName: name,
        pdfOptions: { org },
      })
      // Download local direct (bonus UX).
      try {
        zip.download?.()
      } catch {
        /* no-op */
      }
      setTimeout(() => {
        try {
          zip.revoke?.()
        } catch {
          /* no-op */
        }
      }, 2000)
      notify.success(
        `Essais clôturés · Bilan archivé${payload?.attachment_id ? ' + déposé dans Documents loueur' : ''}`,
      )
      actions.refresh?.()
    } catch (err) {
      notify.error('Erreur clôture : ' + (err?.message || err))
    }
  }

  // handleReopenEssais : RPC authenticated qui efface closed_at/closed_by/
  // bilan_archive_path. Les anciennes archives ZIP restent accessibles dans
  // matos_version_attachments (audit trail), elles ne sont pas supprimées.
  async function handleReopenEssais() {
    if (!canEdit || !activeVersion?.closed_at) return
    const ok = await confirm({
      title: 'Ré-ouvrir la version',
      message:
        "Cette action efface la marque de clôture. Les bilans PDF déjà archivés restent consultables dans l'onglet Documents loueur (audit).",
      confirmLabel: 'Ré-ouvrir',
      cancelLabel: 'Annuler',
    })
    if (!ok) return
    try {
      await reopenMatosVersion(activeVersion.id)
      notify.success('Version ré-ouverte')
      actions.refresh?.()
    } catch (err) {
      notify.error('Erreur ré-ouverture : ' + (err?.message || err))
    }
  }

  // ─── MAT-13C : Aperçu du bon de retour PDF ──────────────────────────────
  //
  // Charge le builder PDF `buildBonRetourPdf` (MAT-13E — pas encore livré) via
  // dynamic import pour ne pas alourdir le bundle initial. Si le module n'est
  // pas encore présent, on notifie gracieusement sans faire crasher la page.
  const handlePreviewBonRetour = useCallback(async () => {
    if (!activeVersion) return
    try {
      const mod = await import(
        '../../features/materiel/matosBonRetourPdf.js'
      ).catch(() => null)
      const builder = mod?.buildBonRetourPdf || mod?.default
      if (!builder) {
        notify.info(
          'Aperçu bon de retour : disponible après livraison de MAT-13E',
        )
        return
      }
      const result = await builder({
        project,
        activeVersion,
        blocks,
        itemsByBlock,
        loueursByItem,
        loueursById,
        org,
        infosLogistiqueByLoueur,
      })
      setPreviewState({
        open: true,
        title: 'Bon de retour',
        url: result.url,
        filename: result.filename,
        download: result.download,
        revoke: result.revoke,
        isZip: false,
      })
    } catch (err) {
      notify.error('Erreur aperçu bon de retour : ' + (err?.message || err))
    }
  }, [
    project,
    activeVersion,
    blocks,
    itemsByBlock,
    loueursByItem,
    loueursById,
    org,
    infosLogistiqueByLoueur,
  ])

  // ─── MAT-13C : Clôture rendu + archivage du PDF bon-retour ──────────────
  //
  // Pattern aligné sur handleCloseEssais :
  //   1. Prompt pour confirmer + saisir le nom affiché sur le bon de retour.
  //   2. Dynamic import du builder (MAT-13E) ; si absent, message gracieux.
  //   3. Upload du PDF dans Storage via `uploadBonRetourArchive`.
  //   4. RPC `closeCheckRenduAuthed` — pose `rendu_closed_at` + enregistre
  //      l'attachment (rendu).
  //   5. Refresh + notify.
  async function handleCloseRendu() {
    if (!canEdit || !activeVersion) return
    if (activeVersion.rendu_closed_at) {
      notify.info('Le rendu est déjà clôturé')
      return
    }
    const name = await prompt({
      title: 'Clôturer le rendu',
      message:
        'Génère le bon de retour PDF, l\'archive dans les documents de la version et fige la phase rendu. Tu pourras ré-ouvrir si besoin.',
      placeholder: 'Prénom / Nom',
      initialValue: defaultUserName,
      required: true,
      confirmLabel: 'Clôturer & générer le bon de retour',
    })
    if (!name) return
    try {
      const mod = await import(
        '../../features/materiel/matosBonRetourPdf.js'
      ).catch(() => null)
      const builder = mod?.buildBonRetourPdf || mod?.default
      if (!builder) {
        notify.info(
          'Clôture rendu : disponible après livraison de MAT-13E (builder PDF)',
        )
        return
      }
      const result = await builder({
        project,
        activeVersion,
        blocks,
        itemsByBlock,
        loueursByItem,
        loueursById,
        org,
        infosLogistiqueByLoueur,
        userName: name,
      })
      // result attendu : { blob, filename, download?, revoke? }
      const filename =
        result.filename ||
        bonRetourPdfFilename({ project, version: activeVersion })
      const { storagePath, sizeBytes, mimeType } =
        await uploadBonRetourArchive({
          versionId: activeVersion.id,
          blob: result.blob,
          filename,
        })
      await closeCheckRenduAuthed({
        versionId: activeVersion.id,
        archivePath: storagePath,
        archiveFilename: filename,
        archiveSize: sizeBytes,
        archiveMime: mimeType,
      })
      // Download local immédiat (bonus UX) si le builder expose `download`.
      try {
        result.download?.()
      } catch {
        /* no-op */
      }
      setTimeout(() => {
        try {
          result.revoke?.()
        } catch {
          /* no-op */
        }
      }, 2000)
      notify.success('Rendu clôturé · Bon de retour archivé')
      actions.refresh?.()
    } catch (err) {
      notify.error('Erreur clôture rendu : ' + (err?.message || err))
    }
  }

  // handleReopenRendu : efface `rendu_closed_at` + `rendu_closed_by*`. Les
  // attachments bon-retour déjà archivés restent en base (audit).
  async function handleReopenRendu() {
    if (!canEdit || !activeVersion?.rendu_closed_at) return
    const ok = await confirm({
      title: 'Ré-ouvrir le rendu',
      message:
        "Cette action efface la marque de clôture du rendu. Les bons de retour déjà archivés restent consultables dans les documents (audit).",
      confirmLabel: 'Ré-ouvrir',
      cancelLabel: 'Annuler',
    })
    if (!ok) return
    try {
      await reopenMatosVersionRendu(activeVersion.id)
      notify.success('Rendu ré-ouvert')
      actions.refresh?.()
    } catch (err) {
      notify.error('Erreur ré-ouverture rendu : ' + (err?.message || err))
    }
  }

  // ─── MATOS-LISTES : hall d'entrée ────────────────────────────────────────
  // ≥ 2 listes actives → on atterrit sur la grille ; 1 seule → ouverture
  // directe (la grille reste accessible via « ‹ Listes »). Décision prise
  // une fois par montage, après chargement.
  const [showGrid, setShowGrid] = useState(null)
  const gridDecidedRef = useRef(false)
  if (!loading && !gridDecidedRef.current) {
    gridDecidedRef.current = true
    const activeCount = listes.filter((l) => !l.archived).length
    if (showGrid === null) setShowGrid(activeCount > 1)
  }

  // ─── Loading ─────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-full p-12">
        <div
          className="w-6 h-6 border-2 rounded-full animate-spin"
          style={{
            borderColor: 'var(--blue)',
            borderTopColor: 'transparent',
          }}
        />
      </div>
    )
  }

  // ─── Grille des listes (hall d'entrée multi-listes) ──────────────────────
  if (showGrid && listes.length > 0) {
    return (
      <>
        <MaterielListesGrid
          projectId={projectId}
          orgId={orgId}
          listes={listes}
          allVersions={allVersions}
          canEdit={canEdit}
          onOpen={(liste) => {
            setActiveListeId(liste.id)
            setShowGrid(false)
          }}
          onCreate={async ({ titre, devisLotId, template }) => {
            await actions.createListe({ titre, devisLotId, template })
            setShowGrid(false)
          }}
          onUpdate={(listeId, fields) => actions.updateListe(listeId, fields)}
          onDuplicate={(liste) => actions.duplicateListe(liste)}
          onDelete={(listeId) => actions.deleteListe(listeId)}
          onRecapProjet={handleOpenRecapProjet}
        />
        <LoueurRecapPanel
          open={Boolean(recapProjet)}
          onClose={() => setRecapProjet(null)}
          recap={recapProjet?.recap || []}
          activeVersionLabel={
            recapProjet
              ? `Tout le projet · ${recapProjet.listes.length} liste${recapProjet.listes.length > 1 ? 's' : ''} (versions actives)`
              : ''
          }
          project={project}
          activeVersion={null}
          org={org}
          onPreview={(result, title) =>
            setPreviewState({
              open: true,
              title,
              url: result.url,
              filename: result.filename,
              download: result.download,
              revoke: result.revoke,
              isZip: Boolean(result.isZip),
            })
          }
          canEdit={false}
        />
        <PdfPreviewModal
          open={Boolean(previewState?.open)}
          onClose={closePreview}
          title={previewState?.title}
          url={previewState?.url}
          filename={previewState?.filename}
          onDownload={() => previewState?.download?.()}
          isZip={Boolean(previewState?.isZip)}
        />
      </>
    )
  }

  // ─── Empty state : aucune version (projet vierge ou liste vide) ──────────
  if (!versions.length) {
    return (
      <EmptyNoVersions
        projectTitle={project?.title}
        canEdit={canEdit}
        onCreate={handleCreateVersion}
      />
    )
  }

  // ─── Rendu principal ─────────────────────────────────────────────────────
  return (
    <div className="flex flex-col min-h-full">
      {/* MATOS-LISTES : navigation de liste (retour grille + switch). */}
      {listes.length > 0 && (
        <MaterielListeBar
          projectId={projectId}
          listes={listes}
          activeListe={activeListe}
          onSwitch={setActiveListeId}
          onBackToGrid={() => setShowGrid(true)}
        />
      )}
      <MaterielHeader
        totalItems={items.length}
        flagCounts={flagCounts}
        checklistProgress={checklistProgress}
        versions={versions}
        activeVersion={activeVersion}
        onSelectVersion={setActiveVersionId}
        onCreateVersion={handleCreateVersion}
        onDuplicateVersion={handleDuplicateVersion}
        onRestoreVersion={handleRestoreVersion}
        onRenameVersion={handleRenameVersion}
        onDeleteVersion={handleDeleteVersion}
        onOpenRecap={() => setRecapOpen(true)}
        onOpenShare={handleOpenShareEssais}
        onOpenChantierMode={handleOpenChantierMode}
        onOpenPhotos={() => setPhotosPanelOpen(true)}
        onExportGlobal={handleExportGlobal}
        onExportExcel={handleExportExcel}
        onExportByLoueur={handleExportByLoueur}
        onExportChecklist={handleExportChecklist}
        // MAT-SHARE-4 : ouvre la modale tokens partage public web. Gated
        // canEdit (les non-éditeurs ne voient pas l'entrée du menu).
        onShareLink={canEdit ? () => setShareWebOpen(true) : null}
        onPreviewBilan={handlePreviewBilan}
        onCloseEssais={handleCloseEssais}
        onReopenEssais={handleReopenEssais}
        // MAT-13C : callbacks pour le dropdown "Rendu"
        onOpenChantierModeRendu={handleOpenChantierModeRendu}
        onOpenShareRendu={handleOpenShareRendu}
        onPreviewBonRetour={handlePreviewBonRetour}
        onCloseRendu={handleCloseRendu}
        onReopenRendu={handleReopenRendu}
        canEdit={canEdit}
        presenceOthers={presenceOthers}
      />

      <div className="p-5 flex-1">
        {detailLoading ? (
          <div className="flex items-center justify-center p-10">
            <div
              className="w-5 h-5 border-2 rounded-full animate-spin"
              style={{
                borderColor: 'var(--blue)',
                borderTopColor: 'transparent',
              }}
            />
          </div>
        ) : (
          <>
            <MaterielFilterBar
              filters={matFilters}
              onChange={setMatFilters}
              loueurs={loueurs}
              resultCount={filteredCount}
              selectionEnabled={canEdit}
              selectionMode={selectionMode}
              onToggleSelectionMode={() => {
                if (selectionMode) clearSelection()
                else setSelectionMode(true)
              }}
              onImport={canEdit && !activeVersion?.closed_at ? () => setImportOpen(true) : null}
            />
            <BlockList
              blocks={filteredBlocks}
              itemsByBlock={filteredItemsByBlock}
              dragDisabled={filtersActive || selectionMode}
              selectable={selectionMode}
              selectedIds={selectedIds}
              onToggleSelect={toggleSelectItem}
              onSelectMany={selectManyItems}
              loueursByItem={loueursByItem}
              loueursById={loueursById}
              allLoueurs={loueurs}
              orgId={orgId}
              materielBdd={materielBdd}
              actions={augmentedActions}
              canEdit={canEdit}
              othersEditingByItem={othersEditingByItem}
              onItemEditingChange={setMyEditingItemId}
              highlightedBlockId={highlightedBlockId}
            />
            <LoueurDocsPanel versionId={activeVersionId} canEdit={canEdit} />
            {selectionMode && (
              <MaterielBulkBar
                count={selectedIds.size}
                blocks={blocks}
                loueurs={loueurs}
                onSetLoueur={(loueurId) =>
                  runBulk((ids) => actions.bulkSetLoueur(ids, loueurId), 'Loueur mis à jour')
                }
                onMove={(blockId) =>
                  runBulk((ids) => actions.bulkMoveItems(ids, blockId), 'Items déplacés')
                }
                onSetFlag={(flag) =>
                  runBulk((ids) => actions.bulkSetFlag(ids, flag), 'Flag appliqué')
                }
                onDelete={() =>
                  runBulk((ids) => actions.bulkDeleteItems(ids), 'Items supprimés')
                }
                onClear={clearSelection}
              />
            )}
          </>
        )}
      </div>

      <LoueurRecapPanel
        open={recapOpen}
        onClose={() => setRecapOpen(false)}
        recap={recapByLoueur}
        activeVersionLabel={
          activeVersion
            ? `V${activeVersion.numero}${activeVersion.label ? ' — ' + activeVersion.label : ''}`
            : ''
        }
        project={project}
        activeVersion={activeVersion}
        org={org}
        onPreview={(result, title) =>
          setPreviewState({
            open: true,
            title,
            url: result.url,
            filename: result.filename,
            download: result.download,
            revoke: result.revoke,
            isZip: Boolean(result.isZip),
          })
        }
        infosLogistiqueByLoueur={infosLogistiqueByLoueur}
        onSaveInfos={actions.saveLoueurInfos}
        canEdit={canEdit}
      />

      {importOpen && (
        <MaterielImportModal
          blocks={blocks}
          onImport={handleImport}
          onClose={() => setImportOpen(false)}
        />
      )}

      <ExportLoueurModal
        open={exportLoueurOpen}
        onClose={() => setExportLoueurOpen(false)}
        recapByLoueur={recapByLoueur}
        onConfirm={handleExportLoueurConfirm}
      />

      <PdfPreviewModal
        open={Boolean(previewState?.open)}
        onClose={closePreview}
        title={previewState?.title}
        url={previewState?.url}
        filename={previewState?.filename}
        onDownload={() => previewState?.download?.()}
        isZip={Boolean(previewState?.isZip)}
      />

      {/* MAT-22 : Modale d'export bilan avec choix (global / ZIP / loueur)
          + preview inline. Ouverte via le dropdown Essais > "Exporter bilan". */}
      <BilanExportModal
        open={bilanExportOpen}
        onClose={() => setBilanExportOpen(false)}
        versionId={activeVersion?.id}
        org={org}
      />

      <ShareChecklistModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        activeVersion={activeVersion}
        initialPhase={sharePhase}
      />

      {/* MAT-SHARE-4 : Modale de partage public web (read-only). Distincte du
          ShareChecklistModal ci-dessus qui sert au mode chantier (anon
          écriture via matos_check_tokens). Ici on gère les tokens
          matos_share_tokens — vue read-only filtrée par config. */}
      <MaterielShareModal
        open={shareWebOpen}
        onClose={() => setShareWebOpen(false)}
        projectId={projectId}
        versions={versions}
        activeVersion={activeVersion}
      />

      {/* MAT-11D : Panneau Photos (slide-over) — monté conditionnellement pour
          que useCheckAuthedSession à l'intérieur ne se déclenche qu'au premier
          open. Re-ouvrir = re-fetch frais (désiré en contexte admin d'audit). */}
      {photosPanelOpen && activeVersionId && (
        <MaterielPhotosPanel
          open={photosPanelOpen}
          onClose={() => setPhotosPanelOpen(false)}
          versionId={activeVersionId}
          activeVersionLabel={
            activeVersion
              ? `V${activeVersion.numero}${activeVersion.label ? ' — ' + activeVersion.label : ''}`
              : ''
          }
          canEdit={canEdit}
        />
      )}
    </div>
  )
}

// ─── Empty state : projet sans version ──────────────────────────────────────

function EmptyNoVersions({ projectTitle, canEdit, onCreate }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-full p-10">
      <div
        className="w-12 h-12 rounded-xl flex items-center justify-center mb-4"
        style={{ background: 'var(--blue-bg)' }}
      >
        <Package className="w-6 h-6" style={{ color: 'var(--blue)' }} />
      </div>
      <h2 className="text-lg font-bold mb-1" style={{ color: 'var(--txt)' }}>
        Aucune version matériel
      </h2>
      <p className="text-sm mb-6 text-center max-w-md" style={{ color: 'var(--txt-3)' }}>
        {projectTitle ? (
          <>
            Le projet <span style={{ color: 'var(--txt-2)' }}>{projectTitle}</span> n&apos;a
            pas encore de version matériel. Crée-en une pour démarrer.
          </>
        ) : (
          'Crée une première version pour démarrer.'
        )}
      </p>

      {canEdit ? (
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-all"
          style={{ background: 'var(--blue-solid)', color: 'white' }}
          onMouseEnter={(e) => {
            e.currentTarget.style.opacity = '0.9'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.opacity = '1'
          }}
        >
          <Plus className="w-3.5 h-3.5" />
          Créer la première version
        </button>
      ) : (
        <p className="text-xs italic" style={{ color: 'var(--txt-3)' }}>
          Tu n&apos;as pas les droits pour créer une version sur ce projet.
        </p>
      )}
    </div>
  )
}
