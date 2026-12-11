// ════════════════════════════════════════════════════════════════════════════
// PopoverJours — le calendrier des jours, ancré sur une cellule
// ════════════════════════════════════════════════════════════════════════════
//
// Régler les jours d'une ligne imposait d'ouvrir la fiche entière, de la
// parcourir jusqu'au calendrier, puis de la refermer. Ici le calendrier
// s'ouvre sur la cellule Jours et se referme en cliquant à côté.
//
// Deux usages, deux gestes :
//   · sans `action`, la sélection est enregistrée à la fermeture (une ligne,
//     le moins de clics possible) ;
//   · avec `action`, rien n'est enregistré sans le bouton (plusieurs lignes
//     d'un coup : on ne remplace pas les jours de six personnes par accident).
//
// Rendu dans un portail : une table en overflow-x-auto clipperait un menu
// positionné en absolu.
// ════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import JoursCalendrier from './JoursCalendrier'

const LARGEUR = 268

export default function PopoverJours({
  rect,
  dates = [],
  feriesExtra = [],
  moisInitial = null,
  titre = 'Jours travaillés',
  action = null,
  onValider,
  onClose,
}) {
  const [sel, setSel] = useState(() => [...dates])
  const boite = useRef(null)
  // La sélection d'origine, pour n'enregistrer que si elle a bougé.
  const depart = useRef(JSON.stringify([...dates].sort()))

  const position = useMemo(() => {
    if (!rect) return { left: 12, top: 12 }
    const hauteur = 330
    const place = window.innerHeight - rect.bottom
    const haut = place < hauteur && rect.top > place
    return {
      left: Math.max(8, Math.min(rect.left, window.innerWidth - LARGEUR - 8)),
      top: haut ? Math.max(8, rect.top - hauteur - 6) : rect.bottom + 6,
    }
  }, [rect])

  useEffect(() => {
    function dehors(e) {
      if (boite.current && !boite.current.contains(e.target)) fermer()
    }
    function touche(e) {
      // Échap ferme sans enregistrer : c'est la sortie de secours.
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose?.()
      }
    }
    document.addEventListener('mousedown', dehors)
    document.addEventListener('keydown', touche)
    return () => {
      document.removeEventListener('mousedown', dehors)
      document.removeEventListener('keydown', touche)
    }
  })

  function fermer() {
    // Avec un bouton d'action, la fermeture n'enregistre rien.
    if (!action) {
      const trie = JSON.stringify([...sel].sort())
      if (trie !== depart.current) onValider?.(sel)
    }
    onClose?.()
  }

  function toggle(date) {
    setSel((s) => (s.includes(date) ? s.filter((d) => d !== date) : [...s, date]))
  }

  function toggleMany(liste) {
    setSel((s) => {
      const tous = liste.every((d) => s.includes(d))
      return tous ? s.filter((d) => !liste.includes(d)) : [...new Set([...s, ...liste])]
    })
  }

  return createPortal(
    <div
      ref={boite}
      className="rounded-xl p-3 shadow-xl"
      style={{
        position: 'fixed',
        left: position.left,
        top: position.top,
        width: LARGEUR,
        zIndex: 1200,
        background: 'var(--bg-surf)',
        border: '1px solid var(--brd)',
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-semibold" style={{ color: 'var(--txt-2)' }}>
          {titre}
        </span>
        <span className="text-[10px] tabular-nums" style={{ color: 'var(--txt-3)' }}>
          {sel.length} jour{sel.length > 1 ? 's' : ''}
        </span>
      </div>

      <JoursCalendrier
        selection={sel}
        onToggle={toggle}
        onToggleMany={toggleMany}
        feriesExtra={feriesExtra}
        moisInitial={moisInitial}
      />

      {action ? (
        <button
          type="button"
          onClick={() => {
            action.onClick(sel)
            onClose?.()
          }}
          disabled={sel.length === 0}
          className="w-full mt-2 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40"
          style={{ background: 'var(--blue-solid)', color: '#fff' }}
        >
          {action.label}
        </button>
      ) : (
        <p className="text-[10px] mt-2" style={{ color: 'var(--txt-3)' }}>
          Les heures se règlent dans la fiche. Échap annule.
        </p>
      )}
    </div>,
    document.body,
  )
}
