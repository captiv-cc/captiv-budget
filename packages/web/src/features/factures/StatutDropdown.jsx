/**
 * Le menu de statut d'une facture, en portail pour echapper au clipping des
 * conteneurs qui debordent.
 *
 * Sorti de FacturesTab pour que la page Comptabilite s'en serve aussi : sans
 * lui, une facture hors projet ne pouvait plus passer en « Reglée » nulle
 * part, la modale ne portant plus le statut.
 */
import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { statutMeta, STATUTS } from '../../lib/factureStatuts'
import StatutBadge from './StatutBadge'

export default function StatutDropdown({ statut, onSelect, disabled = false }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const btnRef = useRef(null)
  const menuRef = useRef(null)

  function toggle() {
    if (disabled) return
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect()
      setPos({ top: r.bottom + 4, left: r.right - 160 })
    }
    setOpen((v) => !v)
  }

  useEffect(() => {
    if (!open) return
    const handler = (e) => {
      if (btnRef.current && btnRef.current.contains(e.target)) return
      if (menuRef.current && menuRef.current.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  return (
    <>
      <button
        ref={btnRef}
        onClick={toggle}
        disabled={disabled}
        style={{ cursor: disabled ? 'default' : 'pointer' }}
      >
        <StatutBadge statut={statut} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              zIndex: 9999,
              width: 160,
              background: 'var(--bg-surf)',
              border: '1px solid var(--brd)',
              borderRadius: 10,
              boxShadow: '0 8px 32px rgba(0,0,0,.5)',
              overflow: 'hidden',
            }}
          >
            {STATUTS.map((s) => (
              <button
                key={s.key}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-colors"
                style={{ color: s.color }}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elev)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = '')}
                onClick={() => {
                  onSelect(s.key)
                  setOpen(false)
                }}
              >
                <s.icon className="w-3 h-3" />
                {s.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
