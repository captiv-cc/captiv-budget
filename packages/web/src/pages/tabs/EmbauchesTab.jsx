// ════════════════════════════════════════════════════════════════════════════
// EmbauchesTab — les embauches d'un projet
// ════════════════════════════════════════════════════════════════════════════
//
// La page globale /embauches montre tous les dossiers de l'organisation et
// reste réservée aux admins : elle expose le coût réel et la marge. Cet
// onglet-ci est l'autre bout, celui qui s'ouvre depuis le projet, gardé par
// la clé outil `embauches` : un chargé de gestion sociale y saisit sans rien
// voir des marges (la RLS coupe la colonne coût, pas l'interface).
//
// Le cas courant est un dossier par projet. On ne fait donc pas passer par
// une liste d'un seul élément : s'il y en a un, le tableur s'ouvre
// directement. La liste n'apparaît qu'à partir de deux.
//
// Cf. docs/CHANTIER_EMBAUCHES.md, phase 2.
// ════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { FileSignature, Loader2, Plus, ChevronRight } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useProjectPermissions } from '../../hooks/useProjectPermissions'
import { useProjet } from '../ProjetLayout'
import DossierModal from '../../features/embauches/DossierModal'
import DossierView from '../../features/embauches/DossierView'
import { MODES, STATUTS_DOSSIER, paramsPourConvention } from '../../lib/embauches'
import { fetchParamsParConvention, listDossiers } from '../../lib/embauchesData'

function Vide({ peutEditer, onCreer }) {
  return (
    <div
      className="rounded-xl py-12 px-6 text-center"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <div
        className="w-11 h-11 rounded-xl flex items-center justify-center mx-auto mb-3"
        style={{ background: 'rgba(20,184,166,.12)' }}
      >
        <FileSignature className="w-5 h-5" style={{ color: '#14B8A6' }} />
      </div>
      <p className="text-sm font-semibold" style={{ color: 'var(--txt)' }}>
        Aucun dossier d’embauches
      </p>
      <p className="text-xs mt-1 mb-4" style={{ color: 'var(--txt-3)' }}>
        Un dossier rassemble les contrats d’intermittence du projet : jours,
        heures, majorations, frais et récap client.
      </p>
      {peutEditer && (
        <button
          type="button"
          onClick={onCreer}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
          style={{ background: 'var(--blue-solid)', color: '#fff' }}
        >
          <Plus className="w-3.5 h-3.5" />
          Créer le dossier
        </button>
      )}
    </div>
  )
}

function Liste({ dossiers, onOuvrir }) {
  return (
    <div className="space-y-2">
      {dossiers.map((d) => (
        <button
          key={d.id}
          type="button"
          onClick={() => onOuvrir(d)}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-left"
          style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate" style={{ color: 'var(--txt)' }}>
              {d.nom}
            </p>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--txt-3)' }}>
              {MODES.find((m) => m.key === d.mode)?.label || d.mode}
              {' · '}
              {STATUTS_DOSSIER.find((s) => s.key === d.statut)?.label || d.statut}
              {d.date_debut ? ` · dès le ${d.date_debut.split('-').reverse().join('/')}` : ''}
            </p>
          </div>
          <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--txt-3)' }} />
        </button>
      ))}
    </div>
  )
}

export default function EmbauchesTab() {
  const { id: projectId } = useParams()
  const { project } = useProjet() || {}
  const { org } = useAuth()
  const orgId = org?.id
  const { can } = useProjectPermissions(projectId)
  const peutEditer = can('embauches', 'edit')

  const [dossiers, setDossiers] = useState([])
  const [paramsParConvention, setParamsParConvention] = useState(null)
  const [chargement, setChargement] = useState(true)
  const [creation, setCreation] = useState(false)
  // Dossier choisi à la main quand il y en a plusieurs. Avec un seul, on
  // ouvre sans demander.
  const [choisi, setChoisi] = useState(null)

  const charger = useCallback(async () => {
    if (!orgId) return
    setChargement(true)
    const [p, d] = await Promise.all([
      fetchParamsParConvention(orgId),
      listDossiers(orgId, { projectId }),
    ])
    setParamsParConvention(p)
    setDossiers(d)
    setChargement(false)
  }, [orgId, projectId])

  useEffect(() => {
    charger()
  }, [charger])

  const ouvert = useMemo(() => {
    if (choisi) return dossiers.find((d) => d.id === choisi) || null
    return dossiers.length === 1 ? dossiers[0] : null
  }, [choisi, dossiers])

  if (chargement || !paramsParConvention) {
    return (
      <div className="p-4 sm:p-6 py-16 flex justify-center">
        <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--txt-3)' }} />
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 space-y-4">
      {/* Le titre et le bouton d'ajout ne servent que la liste : dans le
          tableur, DossierView porte déjà son propre en-tête. */}
      {!ouvert && dossiers.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold" style={{ color: 'var(--txt)' }}>
            Dossiers d’embauches
          </h2>
          {peutEditer && (
            <button
              type="button"
              onClick={() => setCreation(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5"
              style={{ background: 'var(--blue-solid)', color: '#fff' }}
            >
              <Plus className="w-3.5 h-3.5" />
              Nouveau dossier
            </button>
          )}
        </div>
      )}

      {ouvert ? (
        <>
          {dossiers.length > 1 && (
            <button
              type="button"
              onClick={() => setChoisi(null)}
              className="text-[11px] font-medium"
              style={{ color: 'var(--blue)' }}
            >
              ← Tous les dossiers du projet
            </button>
          )}
          <DossierView
            dossier={ouvert}
            params={paramsPourConvention(paramsParConvention, ouvert.convention)}
            orgId={orgId}
            dansProjet
            lecture={!peutEditer}
            onDossierChange={charger}
          />
        </>
      ) : dossiers.length === 0 ? (
        <Vide peutEditer={peutEditer} onCreer={() => setCreation(true)} />
      ) : (
        <Liste dossiers={dossiers} onOuvrir={(d) => setChoisi(d.id)} />
      )}

      {creation && (
        <DossierModal
          orgId={orgId}
          projectId={projectId}
          projet={project}
          onClose={() => setCreation(false)}
          onSaved={() => {
            setChoisi(null)
            charger()
          }}
        />
      )}
    </div>
  )
}
