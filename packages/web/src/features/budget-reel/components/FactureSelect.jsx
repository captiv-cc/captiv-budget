// ════════════════════════════════════════════════════════════════════════════
// FactureSelect — à quelle facture client ce coût se rapporte
// ════════════════════════════════════════════════════════════════════════════
//
// Même forme que TiersSelect, et pour la même raison : le menu se rend en
// « fixed » plutôt qu'en « absolute », parce que la carte du bloc porte
// overflow-hidden et le tableau overflow-x-auto. Un menu rendu dans le flux
// est coupé net au bord du bloc dès qu'il s'ouvre sur une ligne basse.
// ════════════════════════════════════════════════════════════════════════════

import { useState, useRef, useEffect } from 'react'
import { ChevronDown } from 'lucide-react'
import { LIBELLE_STATUT_FACTURE } from '../../../lib/rattachementFacture'

const LARGEUR = 260
const HAUTEUR_MAX = 300

/** Le nom court d'une facture : son numéro, sinon son objet, sinon son type. */
function nomFacture(f) {
  return f?.numero || f?.objet || f?.type || 'Facture'
}

export default function FactureSelect({
  factureId,
  implicite = false,
  factures = [],
  lotDeLaLigne = null,
  canEdit = false,
  onSelect,
}) {
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState(null)
  const containerRef = useRef(null)

  useEffect(() => {
    if (!open) return
    function onDown(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false)
    }
    function onScroll() {
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open])

  const choisie = factures.find((f) => f.id === factureId) || null

  // Un facture_id posé dont la facture n'est pas dans la liste : supprimée,
  // annulée, ou que la RLS ne rend pas. On le dit, plutôt que d'afficher un
  // vide qui ressemblerait à « Aucune ».
  const posseSansFacture = Boolean(factureId) && !choisie

  // Une facture d'un autre lot que la ligne. Rien ne l'empêche : déplacer une
  // facture laisse derrière elle des rattachements dont le lot ne correspond
  // plus. La vérité est le rattachement, donc on le garde et on le signale.
  const horsLot =
    choisie && lotDeLaLigne !== undefined && (choisie.lot_id ?? null) !== (lotDeLaLigne ?? null)

  if (factures.length === 0 && !factureId) {
    return (
      <span style={{ color: 'var(--txt-3)', fontSize: 10 }}>aucune facture sur ce lot</span>
    )
  }

  function ouvrir() {
    if (!canEdit) return
    const r = containerRef.current?.getBoundingClientRect()
    if (r) {
      const versLeHaut = r.bottom + HAUTEUR_MAX > window.innerHeight && r.top > HAUTEUR_MAX
      setCoords({
        top: versLeHaut ? undefined : r.bottom + 4,
        bottom: versLeHaut ? window.innerHeight - r.top + 4 : undefined,
        left: Math.max(8, Math.min(r.left - 8, window.innerWidth - LARGEUR - 8)),
      })
    }
    setOpen((o) => !o)
  }

  const mention = posseSansFacture
    ? 'facture non visible'
    : horsLot
      ? 'hors lot'
      : implicite
        ? 'seule facture du lot'
        : null

  return (
    <div ref={containerRef} style={{ position: 'relative', flex: 1, minWidth: 0 }}>
      <button
        onClick={ouvrir}
        disabled={!canEdit}
        title={factureId ? undefined : 'Rattacher à une facture client'}
        className="w-full text-left rounded"
        style={{
          background: 'transparent',
          border: 'none',
          color: implicite || posseSansFacture ? 'var(--txt-3)' : 'var(--txt-2)',
          fontSize: 12,
          minHeight: 18,
          cursor: canEdit ? 'pointer' : 'default',
          display: 'flex',
          alignItems: 'center',
          gap: 4,
        }}
      >
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {choisie ? nomFacture(choisie) : posseSansFacture ? ' ' : ' '}
          {mention && (
            <span style={{ color: 'var(--txt-3)', fontSize: 10, marginLeft: choisie ? 5 : 0 }}>
              {mention}
            </span>
          )}
        </span>
        {canEdit && <ChevronDown size={11} style={{ color: 'var(--txt-3)', flexShrink: 0 }} />}
      </button>

      {open && (
        <div
          style={{
            position: 'fixed',
            top: coords?.top,
            bottom: coords?.bottom,
            left: coords?.left ?? 0,
            zIndex: 200,
            width: LARGEUR,
            background: 'var(--bg-surf)',
            border: '1px solid var(--brd)',
            borderRadius: 10,
            boxShadow: '0 8px 28px rgba(0,0,0,.18)',
            overflow: 'hidden',
          }}
        >
          <div style={{ maxHeight: HAUTEUR_MAX - 40, overflowY: 'auto' }}>
            <button
              onClick={() => {
                setOpen(false)
                onSelect?.(null)
              }}
              className="w-full text-left px-3 py-1.5 text-xs"
              style={{
                background: !factureId ? 'var(--bg-el)' : 'transparent',
                border: 'none',
                color: 'var(--txt-3)',
              }}
            >
              Aucune
            </button>
            {factures.map((f) => (
              <button
                key={f.id}
                onClick={() => {
                  setOpen(false)
                  onSelect?.(f.id)
                }}
                className="w-full text-left px-3 py-1.5 text-xs"
                style={{
                  background: f.id === factureId ? 'var(--bg-el)' : 'transparent',
                  border: 'none',
                  color: 'var(--txt)',
                  fontWeight: f.id === factureId ? 600 : 400,
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {nomFacture(f)}
                </span>
                <span style={{ color: 'var(--txt-3)', fontSize: 10, flexShrink: 0 }}>
                  {LIBELLE_STATUT_FACTURE[f.statut] || f.statut}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
