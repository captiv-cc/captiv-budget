import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { notify } from '../lib/notify'
import { useAuth } from '../contexts/AuthContext'
import {
  LayoutGrid,
  List as ListIcon,
  Archive,
  ArchiveRestore,
  ChevronDown,
  Plus,
  Search,
  Trash2,
  ArrowRight,
  FolderOpen,
} from 'lucide-react'
import { unionPrereglages } from '../lib/outils'
import { projectSchema } from '../lib/schemas'
import { normalizeSearch } from '../lib/searchUtils'
import { useFormValidation } from '../hooks/useFormValidation'
import FieldError from '../components/FieldError'
import { STATUS_OPTIONS } from '../features/projets/constants'
import StatusBadgeMenu from '../features/projets/components/StatusBadgeMenu'
import ProjectAvatar from '../features/projets/components/ProjectAvatar'

// Persisté en localStorage : la préférence de vue de l'utilisateur
const VIEW_KEY = 'captiv:projets-view'

// Options de tri exposées dans la barre d'outils
const SORT_OPTIONS = [
  { value: 'recent', label: 'Récents' },
  { value: 'oldest', label: 'Anciens' },
  { value: 'az', label: 'A → Z' },
  { value: 'za', label: 'Z → A' },
  { value: 'deadline', label: 'Échéance' },
]

export default function Projets() {
  const { org, profile, isInternal, isAdmin } = useAuth()
  const navigate = useNavigate()
  const [projects, setProjects] = useState([])
  const [clients, setClients] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all') // 'all' ou un value de STATUS_OPTIONS
  const [sortBy, setSortBy] = useState('recent')
  const [viewMode, setViewMode] = useState(() => {
    if (typeof window === 'undefined') return 'list'
    return window.localStorage.getItem(VIEW_KEY) || 'list'
  })
  const [showModal, setShowModal] = useState(false)
  const [archivedExpanded, setArchivedExpanded] = useState(false)

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_KEY, viewMode)
    } catch {
      // Ignore localStorage errors
    }
  }, [viewMode])
  const PROJECT_TYPES = [
    'Corporate', 'Fiction', 'Publicité', 'Clip', 'Documentaire',
    'Événement', 'Captation', 'Autre',
  ]

  const [form, setForm] = useState({
    title: '',
    client_id: '',
    types_projet: [],
    status: 'prospect',
  })
  const [clientSearch, setClientSearch] = useState('')
  const [clientDropdownOpen, setClientDropdownOpen] = useState(false)
  const [creatingClient, setCreatingClient] = useState(false)

  const { errors, validate, clearErrors, clearField } = useFormValidation(projectSchema)

  const loadAll = useCallback(async () => {
    setLoading(true)
    const [projRes, clsRes] = await Promise.all([
      supabase
        .from('projects')
        .select('*, clients(nom_commercial)')
        .eq('org_id', org.id)
        .order('updated_at', { ascending: false }),
      supabase.from('clients').select('id, nom_commercial').eq('org_id', org.id).order('nom_commercial'),
    ])
    if (projRes.error) {
      console.error('[Projets] load projects:', projRes.error)
      notify.error('Impossible de charger les projets')
    }
    if (clsRes.error) {
      console.error('[Projets] load clients:', clsRes.error)
      notify.error('Impossible de charger les clients')
    }
    setProjects(projRes.data || [])
    setClients(clsRes.data || [])
    setLoading(false)
  }, [org?.id])

  useEffect(() => {
    if (org?.id) loadAll()
  }, [org?.id, loadAll])

  async function handleCreateClient(name) {
    if (!name.trim()) return
    setCreatingClient(true)
    const { data, error } = await supabase
      .from('clients')
      .insert({ nom_commercial: name.trim(), org_id: org.id })
      .select()
      .single()
    setCreatingClient(false)
    if (error) {
      notify.error('Impossible de créer le client')
      return
    }
    setClients((prev) => [...prev, data].sort((a, b) => a.nom_commercial.localeCompare(b.nom_commercial, 'fr')))
    setForm((f) => ({ ...f, client_id: data.id }))
    setClientSearch(data.nom_commercial)
    setClientDropdownOpen(false)
  }

  function toggleType(type) {
    setForm((f) => ({
      ...f,
      types_projet: f.types_projet.includes(type)
        ? f.types_projet.filter((t) => t !== type)
        : [...f.types_projet, type],
    }))
  }

  // Applique au projet neuf les outils préréglés pour ses types. Sans
  // préréglage correspondant, n'écrit rien : outils_actifs reste NULL (tout
  // afficher). Ne lève jamais.
  async function appliquerPrereglage(projectId, types) {
    if (!types || types.length === 0) return
    try {
      let q = supabase.from('org_outils_prereglages').select('type_projet, outils')
      if (org?.id) q = q.eq('org_id', org.id)
      const { data: prereglages, error: errLecture } = await q
      if (errLecture) throw errLecture
      const outils = unionPrereglages(types, prereglages)
      if (outils === null) return
      // .select() : une RLS qui refuse renvoie error null et zéro ligne.
      const { data: lignes, error: errEcriture } = await supabase
        .from('projects')
        .update({ outils_actifs: outils })
        .eq('id', projectId)
        .select('id')
      if (errEcriture) throw errEcriture
      if (!lignes || lignes.length === 0) {
        console.warn('[Projets] préréglage non appliqué (aucune ligne modifiée)')
      }
    } catch (err) {
      console.warn('[Projets] préréglage non appliqué :', err)
    }
  }

  async function handleCreate(e) {
    e.preventDefault()
    const validated = validate(form)
    if (!validated) return
    // Création via RPC SECURITY DEFINER (workaround RLS — cf. migration
    // 20260508_create_project_rpc.sql). L'INSERT direct sur la table
    // projects échouait en 403 pour les comptes utilisant les nouveaux
    // JWT signing keys ES256 quand auth.uid() ne se résolvait plus.
    // La RPC fait le check de rôle directement sur profiles et bypass les
    // RLS via SECURITY DEFINER.
    const { data, error } = await supabase.rpc('create_project_safe', {
      p_title: form.title,
      p_status: form.status || 'prospect',
      p_client_id: form.client_id || null,
      p_types_projet:
        form.types_projet.length > 0 ? form.types_projet : null,
      p_user_id: profile?.id || null,
    })
    if (error) {
      console.error('[Projets] create:', error)
      notify.error('Impossible de créer le projet : ' + error.message)
      return
    }
    if (data) {
      // Préréglage par type : écriture séparée, après la RPC (qu'on ne touche
      // pas, elle est ouverte à anon). Un échec ne défait rien et ne bloque
      // pas la navigation : le projet montre alors tous ses outils.
      await appliquerPrereglage(data.id, form.types_projet)
      setShowModal(false)
      setForm({ title: '', client_id: '', types_projet: [], status: 'prospect' })
      setClientSearch('')
      navigate(`/projets/${data.id}`)
    }
  }

  async function deleteProject(id) {
    if (!isAdmin) return
    if (!confirm('Supprimer ce projet et tous ses devis ?')) return
    const { error } = await supabase.from('projects').delete().eq('id', id)
    if (error) {
      console.error('[Projets] delete:', error)
      notify.error('Impossible de supprimer le projet : ' + error.message)
      return
    }
    setProjects((p) => p.filter((x) => x.id !== id))
    notify.success('Projet supprimé')
  }

  // Archivage : flag d'affichage uniquement, le contenu du projet est intact.
  // Optimistic update + rollback en cas d'erreur réseau, pour rester réactif.
  async function archiveProject(id) {
    if (!isInternal) return
    if (
      !confirm(
        'Archiver ce projet ? Il sera masqué de la liste principale et accessible via "Projets archivés".',
      )
    )
      return
    const previous = projects
    const now = new Date().toISOString()
    setProjects((p) => p.map((x) => (x.id === id ? { ...x, archived_at: now } : x)))
    const { error } = await supabase.from('projects').update({ archived_at: now }).eq('id', id)
    if (error) {
      console.error('[Projets] archive:', error)
      setProjects(previous)
      notify.error("Impossible d'archiver : " + error.message)
    }
  }

  async function unarchiveProject(id) {
    if (!isInternal) return
    if (!confirm('Désarchiver ce projet ? Il réapparaîtra dans la liste principale.')) return
    const previous = projects
    setProjects((p) => p.map((x) => (x.id === id ? { ...x, archived_at: null } : x)))
    const { error } = await supabase.from('projects').update({ archived_at: null }).eq('id', id)
    if (error) {
      console.error('[Projets] unarchive:', error)
      setProjects(previous)
      notify.error('Impossible de désarchiver : ' + error.message)
    }
  }

  async function updateStatus(projectId, newStatus) {
    // Optimistic UI : on bascule l'affichage avant la confirmation serveur
    const previous = projects
    setProjects((p) => p.map((x) => (x.id === projectId ? { ...x, status: newStatus } : x)))
    const { error } = await supabase
      .from('projects')
      .update({ status: newStatus })
      .eq('id', projectId)
    if (error) {
      console.error('[Projets] updateStatus:', error)
      setProjects(previous)
      notify.error('Impossible de mettre à jour le statut : ' + error.message)
    }
  }

  // Pipeline : on sépare les projets en deux piles (actifs / archivés) puis on
  // applique recherche, filtre statut, et tri. Tout passe par un seul useMemo
  // pour éviter de balayer projects[] plusieurs fois par render.
  const { activeList, archivedList, statusCounts } = useMemo(() => {
    // Recherche projets / clients — accent-insensitive
    const q = normalizeSearch(search)
    const matchSearch = (p) =>
      !q || normalizeSearch(p.title).includes(q) || normalizeSearch(p.clients?.nom_commercial).includes(q)

    const cmp = (a, b) => {
      switch (sortBy) {
        case 'oldest':
          return new Date(a.updated_at) - new Date(b.updated_at)
        case 'az':
          return (a.title || '').localeCompare(b.title || '', 'fr')
        case 'za':
          return (b.title || '').localeCompare(a.title || '', 'fr')
        case 'deadline':
          if (!a.date_fin && !b.date_fin) return 0
          if (!a.date_fin) return 1
          if (!b.date_fin) return -1
          return new Date(a.date_fin) - new Date(b.date_fin)
        case 'recent':
        default:
          return new Date(b.updated_at) - new Date(a.updated_at)
      }
    }

    const active = []
    const archived = []
    // Compteurs : seuls les projets non archivés alimentent les chips —
    // l'archivage est un layer indépendant du statut métier.
    const counts = { all: 0 }
    for (const opt of STATUS_OPTIONS) counts[opt.value] = 0

    for (const p of projects) {
      if (p.archived_at) {
        // Section archivée : on applique uniquement la recherche, pas le
        // filtre statut (sinon "En cours" cacherait des projets archivés
        // terminés et l'utilisateur ne saurait pas où ils sont passés).
        if (matchSearch(p)) archived.push(p)
        continue
      }
      counts.all++
      if (counts[p.status] !== undefined) counts[p.status]++
      if (matchSearch(p) && (statusFilter === 'all' || p.status === statusFilter)) {
        active.push(p)
      }
    }

    active.sort(cmp)
    // Archivés : tri par date d'archivage récente, indépendamment du sortBy global
    archived.sort((a, b) => new Date(b.archived_at) - new Date(a.archived_at))

    return { activeList: active, archivedList: archived, statusCounts: counts }
  }, [projects, search, statusFilter, sortBy])

  // Auto-expand de la section archivée quand on tape une recherche qui matche
  // des projets archivés. On ne force pas le repli si l'utilisateur l'a ouverte
  // manuellement, d'où le OR.
  const showArchived = archivedExpanded || (search.trim() !== '' && archivedList.length > 0)

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--txt)' }}>
            Projets
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--txt-3)' }}>
            {statusCounts.all} projets
          </p>
        </div>
        {isInternal && (
          <button onClick={() => setShowModal(true)} className="btn-primary">
            <Plus className="w-4 h-4" /> <span className="hidden sm:inline">Nouveau projet</span>
          </button>
        )}
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search
          className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
          style={{ color: 'var(--txt-3)' }}
        />
        <input
          className="input pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher un projet ou un client…"
        />
      </div>

      {/* Toolbar : chips de filtre à gauche, tri + toggle vue à droite */}
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <FilterChip
            label="Tous"
            count={statusCounts.all}
            active={statusFilter === 'all'}
            onClick={() => setStatusFilter('all')}
          />
          {STATUS_OPTIONS.map((opt) => (
            <FilterChip
              key={opt.value}
              label={opt.label}
              count={statusCounts[opt.value] || 0}
              active={statusFilter === opt.value}
              onClick={() => setStatusFilter(opt.value)}
            />
          ))}
        </div>

        <div className="flex items-center gap-2">
          {/* Tri */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="text-xs rounded-md px-2.5 py-1.5 outline-none cursor-pointer"
            style={{
              background: 'var(--bg-elev)',
              border: '1px solid var(--brd-sub)',
              color: 'var(--txt-2)',
            }}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          {/* Toggle vue liste / grille */}
          <div
            className="flex items-center rounded-md p-0.5"
            style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd-sub)' }}
          >
            <ViewToggleButton
              active={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              icon={ListIcon}
              title="Vue liste"
            />
            <ViewToggleButton
              active={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              icon={LayoutGrid}
              title="Vue grille"
            />
          </div>
        </div>
      </div>

      {/* Contenu : liste ou grille */}
      {loading && (
        <div className="card p-8 text-center text-sm" style={{ color: 'var(--txt-3)' }}>
          Chargement…
        </div>
      )}
      {!loading && activeList.length === 0 && (
        <div className="card p-12 text-center">
          <FolderOpen className="w-10 h-10 mx-auto mb-3" style={{ color: 'var(--txt-3)' }} />
          <p className="text-sm" style={{ color: 'var(--txt-2)' }}>
            Aucun projet trouvé
          </p>
        </div>
      )}

      {!loading && activeList.length > 0 && viewMode === 'list' && (
        <ProjectListView
          projects={activeList}
          isAdmin={isAdmin}
          isInternal={isInternal}
          onUpdateStatus={updateStatus}
          onDelete={deleteProject}
          onArchive={archiveProject}
        />
      )}

      {!loading && activeList.length > 0 && viewMode === 'grid' && (
        <ProjectGridView
          projects={activeList}
          isAdmin={isAdmin}
          isInternal={isInternal}
          onUpdateStatus={updateStatus}
          onDelete={deleteProject}
          onArchive={archiveProject}
        />
      )}

      {/* ── Section "Projets archivés" ─────────────────────────────────── */}
      {!loading && (archivedList.length > 0 || archivedExpanded) && (
        <div className="mt-8">
          <button
            onClick={() => setArchivedExpanded((v) => !v)}
            className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider px-1 py-1.5 rounded transition-colors"
            style={{ color: 'var(--txt-3)', letterSpacing: '0.08em' }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--txt-2)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
          >
            <ChevronDown
              className="w-3.5 h-3.5 transition-transform"
              style={{ transform: showArchived ? 'rotate(0deg)' : 'rotate(-90deg)' }}
            />
            <Archive className="w-3.5 h-3.5" />
            <span>Projets archivés ({archivedList.length})</span>
          </button>

          {showArchived && (
            <div className="mt-3">
              {archivedList.length === 0 && (
                <p className="text-xs px-1" style={{ color: 'var(--txt-3)' }}>
                  Aucun projet archivé pour cette recherche.
                </p>
              )}
              {archivedList.length > 0 && viewMode === 'list' && (
                <ProjectListView
                  projects={archivedList}
                  isAdmin={isAdmin}
                  isInternal={isInternal}
                  onUpdateStatus={updateStatus}
                  onDelete={deleteProject}
                  onUnarchive={unarchiveProject}
                  archived
                />
              )}
              {archivedList.length > 0 && viewMode === 'grid' && (
                <ProjectGridView
                  projects={archivedList}
                  isAdmin={isAdmin}
                  isInternal={isInternal}
                  onUpdateStatus={updateStatus}
                  onDelete={deleteProject}
                  onUnarchive={unarchiveProject}
                  archived
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal nouveau projet */}
      {showModal && (
        <Modal title="Nouveau projet" onClose={() => { setShowModal(false); clearErrors() }}>
          <form onSubmit={handleCreate} className="space-y-5">
            {/* Titre */}
            <div>
              <label className="label">Titre du projet *</label>
              <input
                className="input"
                value={form.title}
                onChange={(e) => { setForm((f) => ({ ...f, title: e.target.value })); clearField('title') }}
                placeholder="Ex: Film institutionnel 2026"
                autoFocus
                required
              />
              <FieldError error={errors.title} />
            </div>

            {/* Client — autocomplete searchable */}
            <div className="relative">
              <label className="label">Client</label>
              <div className="relative">
                <Search
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none"
                  style={{ color: 'var(--txt-3)' }}
                />
                <input
                  className="input pl-9"
                  value={clientSearch}
                  onChange={(e) => {
                    setClientSearch(e.target.value)
                    setClientDropdownOpen(true)
                    if (!e.target.value.trim()) setForm((f) => ({ ...f, client_id: '' }))
                  }}
                  onFocus={() => setClientDropdownOpen(true)}
                  placeholder="Rechercher ou créer un client…"
                />
              </div>
              {clientDropdownOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setClientDropdownOpen(false)} />
                  <div
                    className="absolute left-0 right-0 mt-1 rounded-lg shadow-xl z-50 overflow-hidden max-h-48 overflow-y-auto"
                    style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd-sub)' }}
                  >
                    {clients
                      .filter((c) => !clientSearch.trim() || normalizeSearch(c.nom_commercial).includes(normalizeSearch(clientSearch)))
                      .map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="w-full text-left px-3 py-2 text-sm transition-colors"
                          style={{
                            color: form.client_id === c.id ? 'var(--blue)' : 'var(--txt)',
                            background: form.client_id === c.id ? 'var(--blue-bg)' : 'transparent',
                          }}
                          onMouseEnter={(e) => { if (form.client_id !== c.id) e.currentTarget.style.background = 'var(--bg-hov)' }}
                          onMouseLeave={(e) => { if (form.client_id !== c.id) e.currentTarget.style.background = 'transparent' }}
                          onClick={() => {
                            setForm((f) => ({ ...f, client_id: c.id }))
                            setClientSearch(c.nom_commercial)
                            setClientDropdownOpen(false)
                          }}
                        >
                          {c.nom_commercial}
                        </button>
                      ))}
                    {clientSearch.trim() && !clients.some((c) => c.nom_commercial.toLowerCase() === clientSearch.toLowerCase()) && (
                      <button
                        type="button"
                        className="w-full text-left px-3 py-2 text-sm flex items-center gap-1.5 transition-colors"
                        style={{ color: 'var(--blue)', borderTop: '1px solid var(--brd-sub)' }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hov)')}
                        onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        onClick={() => handleCreateClient(clientSearch)}
                        disabled={creatingClient}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {creatingClient ? 'Création…' : `Créer "${clientSearch.trim()}"`}
                      </button>
                    )}
                    {!clientSearch.trim() && clients.length === 0 && (
                      <div className="px-3 py-3 text-sm" style={{ color: 'var(--txt-3)' }}>
                        Aucun client
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Types de projet — tags multi-sélection */}
            <div>
              <label className="label">Type de projet</label>
              <div className="flex flex-wrap gap-2 mt-1">
                {PROJECT_TYPES.map((type) => {
                  const selected = form.types_projet.includes(type)
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => toggleType(type)}
                      className="text-xs font-medium rounded-full px-3 py-1.5 transition-all"
                      style={
                        selected
                          ? { background: 'var(--blue-bg)', color: 'var(--blue)', border: '1px solid var(--blue)', borderOpacity: 0.3 }
                          : { background: 'transparent', color: 'var(--txt-2)', border: '1px solid var(--brd-sub)' }
                      }
                    >
                      {selected && '✓ '}{type}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Statut */}
            <div>
              <label className="label">Statut</label>
              <select
                className="input"
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-3" style={{ borderTop: '1px solid var(--brd-sub)', marginTop: '8px' }}>
              <button type="button" onClick={() => { setShowModal(false); clearErrors() }} className="btn-secondary">
                Annuler
              </button>
              <button type="submit" className="btn-primary">
                Créer le projet
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}

// ─── Vues partagées (utilisées par la liste active ET la liste archivée) ──

function ProjectListView({
  projects,
  isAdmin,
  isInternal,
  onUpdateStatus,
  onDelete,
  onArchive,
  onUnarchive,
  archived,
}) {
  return (
    <div className="card" style={{ overflow: 'hidden', opacity: archived ? 0.75 : 1 }}>
      {projects.map((p, i) => (
        <div
          key={p.id}
          className="flex items-center justify-between px-3 sm:px-5 py-3 sm:py-3.5 transition-colors group"
          style={{ borderTop: i === 0 ? 'none' : '1px solid var(--brd-sub)' }}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hov)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
        >
          <Link to={`/projets/${p.id}`} className="flex items-center gap-3 flex-1 min-w-0">
            <ProjectAvatar project={p} size={40} rounded="lg" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <p className="text-sm font-semibold truncate" style={{ color: 'var(--txt)' }}>
                  {p.title}
                </p>
                {p.types_projet?.length > 0 && (
                  <div className="hidden sm:flex items-center gap-1 shrink-0">
                    {p.types_projet.map((t) => (
                      <span
                        key={t}
                        className="text-[10px] font-medium px-1.5 py-0.5 rounded"
                        style={{ background: 'var(--blue-bg)', color: 'var(--blue)' }}
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
                {p.clients?.nom_commercial || '—'}
              </p>
            </div>
          </Link>
          <div className="ml-4 shrink-0">
            <StatusBadgeMenu
              project={p}
              onChange={onUpdateStatus}
              canEdit={isInternal && !archived}
            />
          </div>
          <span className="text-xs shrink-0 ml-3 hidden sm:inline" style={{ color: 'var(--txt-3)' }}>
            {new Date(p.updated_at).toLocaleDateString('fr-FR')}
          </span>
          <div className="flex items-center gap-1 ml-3 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
            {isAdmin && (
              <button
                onClick={() => onDelete(p.id)}
                className="btn-ghost btn-sm"
                style={{ color: 'var(--txt-3)' }}
                title="Supprimer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            {isInternal && !archived && onArchive && (
              <button
                onClick={() => onArchive(p.id)}
                className="btn-ghost btn-sm"
                style={{ color: 'var(--txt-3)' }}
                title="Archiver"
              >
                <Archive className="w-3.5 h-3.5" />
              </button>
            )}
            {isInternal && archived && onUnarchive && (
              <button
                onClick={() => onUnarchive(p.id)}
                className="btn-ghost btn-sm"
                style={{ color: 'var(--txt-3)' }}
                title="Désarchiver"
              >
                <ArchiveRestore className="w-3.5 h-3.5" />
              </button>
            )}
            <Link to={`/projets/${p.id}`} className="btn-ghost btn-sm">
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      ))}
    </div>
  )
}

function ProjectGridView({
  projects,
  _isAdmin,
  isInternal,
  onUpdateStatus,
  _onDelete,
  onArchive,
  onUnarchive,
  archived,
}) {
  return (
    <div
      className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3"
      style={{ opacity: archived ? 0.75 : 1 }}
    >
      {projects.map((p) => (
        <div key={p.id} className="relative group">
          <Link
            to={`/projets/${p.id}`}
            className="card p-3 sm:p-4 transition-all flex flex-col gap-3"
            style={{ textDecoration: 'none' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = 'var(--brd)'
              e.currentTarget.style.transform = 'translateY(-1px)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = ''
              e.currentTarget.style.transform = ''
            }}
          >
            <ProjectAvatar project={p} size={48} rounded="lg" />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate" style={{ color: 'var(--txt)' }}>
                {p.title}
              </p>
              <p className="text-xs truncate" style={{ color: 'var(--txt-3)' }}>
                {p.clients?.nom_commercial || '—'}
              </p>
              {p.types_projet?.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {p.types_projet.map((t) => (
                    <span
                      key={t}
                      className="text-[10px] font-medium px-1.5 py-0.5 rounded"
                      style={{ background: 'var(--blue-bg)', color: 'var(--blue)' }}
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between mt-auto">
              <StatusBadgeMenu
                project={p}
                onChange={onUpdateStatus}
                canEdit={isInternal && !archived}
              />
              <span className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
                {new Date(p.updated_at).toLocaleDateString('fr-FR')}
              </span>
            </div>
          </Link>
          {/* Bouton archive/unarchive en absolute, top-right, visible au hover */}
          {isInternal && (
            <button
              onClick={archived ? () => onUnarchive(p.id) : () => onArchive(p.id)}
              className="absolute top-2 right-2 flex items-center justify-center rounded-md opacity-0 group-hover:opacity-100 transition-all"
              style={{
                width: '26px',
                height: '26px',
                background: 'var(--bg-elev)',
                border: '1px solid var(--brd-sub)',
                color: 'var(--txt-3)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = 'var(--txt)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = 'var(--txt-3)'
              }}
              title={archived ? 'Désarchiver' : 'Archiver'}
            >
              {archived ? (
                <ArchiveRestore className="w-3.5 h-3.5" />
              ) : (
                <Archive className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Petits composants UI ────────────────────────────────────────────────────

function FilterChip({ label, count, active, onClick }) {
  return (
    <button
      onClick={onClick}
      className="text-xs font-medium rounded-full px-3 py-1.5 transition-all flex items-center gap-1.5"
      style={
        active
          ? { background: 'var(--blue-bg)', color: 'var(--blue)', border: '1px solid transparent' }
          : { background: 'transparent', color: 'var(--txt-2)', border: '1px solid var(--brd-sub)' }
      }
      onMouseEnter={(e) => {
        if (!active) e.currentTarget.style.background = 'var(--bg-hov)'
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.background = 'transparent'
      }}
    >
      <span>{label}</span>
      <span className="text-[10px] opacity-70">{count}</span>
    </button>
  )
}

function ViewToggleButton({ active, onClick, icon: Icon, title }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="flex items-center justify-center rounded transition-all"
      style={{
        width: '26px',
        height: '24px',
        background: active ? 'var(--bg-hov)' : 'transparent',
        color: active ? 'var(--txt)' : 'var(--txt-3)',
      }}
    >
      <Icon className="w-3.5 h-3.5" />
    </button>
  )
}

function Modal({ title, onClose, children }) {
  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50 p-3 sm:p-4"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        className="rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto animate-in"
        style={{
          background: 'var(--bg-surf)',
          border: '1px solid var(--brd-sub)',
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
          animation: 'modalIn 0.2s ease-out',
        }}
      >
        <div className="flex items-center justify-between px-5 sm:px-6 py-4">
          <h3 className="text-lg font-semibold" style={{ color: 'var(--txt)' }}>{title}</h3>
          <button
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors"
            style={{ color: 'var(--txt-3)', background: 'transparent' }}
            onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--txt)'; e.currentTarget.style.background = 'var(--bg-hov)' }}
            onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--txt-3)'; e.currentTarget.style.background = 'transparent' }}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
          </button>
        </div>
        <div
          className="px-5 sm:px-6 pb-5 sm:pb-6"
          style={{ borderTop: '1px solid var(--brd-sub)', paddingTop: '20px' }}
        >
          {children}
        </div>
      </div>
      <style>{`
        @keyframes modalIn {
          from { opacity: 0; transform: scale(0.95) translateY(10px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
      `}</style>
    </div>
  )
}
