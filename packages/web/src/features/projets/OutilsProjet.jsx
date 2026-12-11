/**
 * OutilsProjet : le panneau où l'on coche les outils que le projet utilise.
 *
 * Une case par onglet de `ALL_TABS`, dans l'ordre des groupes de la sidebar.
 * Les clés du socle (Projet, Accès) sont cochées et désactivées.
 *
 * Décocher demande une confirmation. Rien n'est écrit tant que le panneau
 * est ouvert : à la fermeture, un seul `update` sur `projects.outils_actifs`
 * (seulement si la liste a changé), puis `onChange(liste)` pour que
 * ProjetLayout rafraîchisse son menu.
 *
 * Ne règle que le menu : masquer un outil ne supprime ni ne protège rien.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'
import { X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { confirm } from '../../lib/confirm'
import { SOCLE, basculer, estComplet } from '../../lib/outils'
import { ALL_TABS } from '../../pages/ProjetLayout'
import { GROUPS } from '../../components/ProjectSideNav'

// Deux listes (ou null) désignent-elles le même ensemble de clés ?
function memeEnsemble(a, b) {
  if (a == null || b == null) return a == null && b == null
  return a.length === b.length && a.every((c) => b.includes(c))
}

// ALL_TABS et GROUPS ne se lisent que pendant le rendu, jamais au niveau du
// module : le cycle d'imports ProjetLayout -> ProjectSideNav -> OutilsProjet
// -> ProjetLayout les rendrait `undefined`.
export default function OutilsProjet({ projectId, outilsActifs, onChange, onClose }) {
  const toutesLesCles = useMemo(() => ALL_TABS.map((t) => t.key), [])
  // Copie de travail : écrite en base à la fermeture seulement.
  const [liste, setListe] = useState(outilsActifs ?? null)
  const depart = useRef(outilsActifs ?? null)
  const fermeture = useRef(false)

  // Onglets par groupe, dans l'ordre de la sidebar ; ceux qu'aucun groupe ne
  // cite viennent à la fin pour qu'aucun des 18 ne manque.
  const groupes = useMemo(() => {
    const parCle = new Map(ALL_TABS.map((t) => [t.key, t]))
    const vus = new Set()
    const res = GROUPS.map((g) => ({
      label: g.label,
      tabs: g.keys.map((k) => parCle.get(k)).filter(Boolean),
    }))
    res.forEach((g) => g.tabs.forEach((t) => vus.add(t.key)))
    const reste = ALL_TABS.filter((t) => !vus.has(t.key))
    if (reste.length) res.push({ label: 'Autres', tabs: reste })
    return res.filter((g) => g.tabs.length > 0)
  }, [])

  const estCoche = (cle) => liste == null || SOCLE.includes(cle) || liste.includes(cle)

  async function clic(tab) {
    if (SOCLE.includes(tab.key)) return
    if (estCoche(tab.key)) {
      const ok = await confirm({
        message: `Masquer ${tab.label} ne supprime rien. L'outil et ses données restent, ils sortent du menu.`,
        confirmLabel: 'Masquer',
      })
      if (!ok) return
    }
    setListe((l) => basculer(tab.key, l, toutesLesCles))
  }

  async function fermer() {
    if (fermeture.current) return
    fermeture.current = true
    // Tout coché = « tout afficher » : on revient à null pour que les outils
    // ajoutés plus tard au Desk apparaissent sur ce projet.
    // Le socle est ignoré dans la comparaison : jamais stocké, toujours affiché.
    const aEcrire = estComplet(liste, toutesLesCles) ? null : liste
    if (!memeEnsemble(aEcrire, depart.current)) {
      // .select('id') : un update refusé par la RLS renvoie error null et zéro
      // ligne ; une liste vide vaut donc échec.
      // Si outils_actifs entre un jour dans projects_guard_admin_cols, ce
      // trigger réécrit NEW := OLD et l'update renvoie quand même une ligne :
      // la détection d'échec ci-dessous ne le verrait pas, le panneau
      // annoncerait un enregistrement qui n'a pas eu lieu.
      const { data, error } = await supabase
        .from('projects')
        .update({ outils_actifs: aEcrire })
        .eq('id', projectId)
        .select('id')
      if (error || !data || data.length === 0) {
        toast.error('Les outils n\'ont pas pu être enregistrés.')
      } else {
        onChange?.(aEcrire)
      }
    }
    onClose?.()
  }

  // Échap ferme (et enregistre), sauf si une confirmation est ouverte par-dessus.
  useEffect(() => {
    function onKey(e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('[role="alertdialog"], [role="dialog"][aria-modal]')) return
      fermer()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return createPortal(
    <div
      className="fixed inset-0 flex items-end sm:items-center justify-center"
      style={{ zIndex: 60, background: 'rgba(0,0,0,0.6)' }}
      // stopPropagation : un portail remonte ses clics à la sidebar React, qui
      // se replierait, et au drawer mobile, qui se fermerait.
      onClick={(e) => { e.stopPropagation(); fermer() }}
    >
      <div
        role="dialog"
        aria-label="Outils du projet"
        className="flex flex-col w-full sm:w-96 rounded-t-xl sm:rounded-xl"
        style={{
          maxHeight: '85vh',
          background: 'var(--bg-surf)',
          border: '1px solid var(--brd)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 shrink-0"
          style={{ minHeight: 48, borderBottom: '1px solid var(--brd-sub)' }}
        >
          <p className="text-sm font-semibold" style={{ color: 'var(--txt)' }}>
            Outils du projet
          </p>
          <button
            onClick={fermer}
            aria-label="Fermer"
            className="flex items-center justify-center rounded-md"
            style={{ width: 44, height: 44, color: 'var(--txt-3)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto px-2 pb-2">
          {groupes.map((g) => (
            <div key={g.label}>
              <p
                className="px-2 pt-3 pb-1 text-[10px] font-semibold uppercase select-none"
                style={{ color: 'var(--txt-3)', letterSpacing: '0.12em' }}
              >
                {g.label}
              </p>
              {g.tabs.map((tab) => {
                const Icon = tab.icon
                const socle = SOCLE.includes(tab.key)
                return (
                  <label
                    key={tab.key}
                    className="flex items-center gap-2.5 px-2 rounded-lg text-sm"
                    style={{
                      minHeight: 44,
                      color: socle ? 'var(--txt-3)' : 'var(--txt)',
                      cursor: socle ? 'default' : 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={estCoche(tab.key)}
                      disabled={socle}
                      onChange={() => clic(tab)}
                      className="shrink-0"
                      style={{ width: 16, height: 16 }}
                    />
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate flex-1">{tab.label}</span>
                  </label>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}
