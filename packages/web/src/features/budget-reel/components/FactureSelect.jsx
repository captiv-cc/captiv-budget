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
  // TOUTES les factures du projet, pour nommer celle qui est posee meme
  // quand elle n'est pas rattachable. Sans elle, une facture d'un autre lot
  // s'annoncait « facture non visible », ce qui fait croire a un droit
  // manquant ou a une suppression, alors qu'elle est la, dans un autre lot.
  toutesFactures = [],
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

  const rattachable = factures.find((f) => f.id === factureId) || null
  // Retombee sur toutes les factures du projet : c'est ce qui permet de dire
  // « hors lot » plutot que « facture non visible ».
  const choisie = rattachable || toutesFactures.find((f) => f.id === factureId) || null

  // Un facture_id posé dont la facture n'existe nulle part : supprimée, ou
  // que la RLS ne rend pas. On le dit, plutôt que d'afficher un vide qui
  // ressemblerait à « Aucune ».
  const posseSansFacture = Boolean(factureId) && !choisie

  // Une facture d'un autre lot que la ligne. Rien ne l'empêche : déplacer une
  // facture laisse derrière elle des rattachements dont le lot ne correspond
  // plus. La vérité est le rattachement, donc on le garde et on le signale.
  const horsLot = Boolean(
    choisie && (choisie.lot_id ?? null) !== (lotDeLaLigne ?? null),
  )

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
            <span style={{ color: 'var(--txt-3)', fontSize: 10 }}>
              {choisie ? ' ' : ''}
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

// ════════════════════════════════════════════════════════════════════════════
// RattacherGroupe — le même choix, pour plusieurs lignes d'un coup
// ════════════════════════════════════════════════════════════════════════════
//
// Rattacher 20 coûts un par un, c'est 40 clics. Le bouton paraît sur l'en-tête
// d'un bloc et sur celui d'un lot, et disparaît quand il n'y a plus rien à
// rattacher : un bouton qui ne ferait rien est pire qu'un bouton absent.
//
// Il reçoit le NOMBRE et appelle `onRattacher(factureId)`. Il ne sait pas quelles
// lignes : c'est l'appelant qui constitue la liste, ce qui laisse une sélection
// manuelle s'y brancher plus tard sans toucher à ce composant.
export function RattacherGroupe({ nombre, factures = [], onRattacher }) {
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState(null)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    function onDown(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    function fermer() {
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', fermer, true)
    window.addEventListener('resize', fermer)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', fermer, true)
      window.removeEventListener('resize', fermer)
    }
  }, [open])

  if (!nombre || nombre < 1 || factures.length === 0) return null

  function ouvrir(ev) {
    ev.stopPropagation()
    const r = ref.current?.getBoundingClientRect()
    if (r) {
      const versLeHaut = r.bottom + HAUTEUR_MAX > window.innerHeight && r.top > HAUTEUR_MAX
      setCoords({
        top: versLeHaut ? undefined : r.bottom + 4,
        bottom: versLeHaut ? window.innerHeight - r.top + 4 : undefined,
        left: Math.max(8, Math.min(r.left, window.innerWidth - LARGEUR - 8)),
      })
    }
    setOpen((o) => !o)
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={ouvrir}
        className="flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full transition-all"
        style={{
          background: 'rgba(0,122,255,.10)',
          color: 'var(--blue)',
          border: '1px solid rgba(0,122,255,.25)',
        }}
      >
        Rattacher {nombre === 1 ? 'le coût' : `les ${nombre}`}
        <ChevronDown size={10} />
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
            maxHeight: HAUTEUR_MAX,
            overflowY: 'auto',
          }}
        >
          {factures.map((f) => (
            <button
              key={f.id}
              onClick={(ev) => {
                ev.stopPropagation()
                setOpen(false)
                onRattacher?.(f.id)
              }}
              className="w-full text-left px-3 py-1.5 text-xs"
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--txt)',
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
      )}
    </div>
  )
}
