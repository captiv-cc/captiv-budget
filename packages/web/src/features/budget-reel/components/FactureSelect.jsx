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
import {
  LIBELLE_STATUT_FACTURE,
  mentionDuRattachement,
  identiteFacture,
  nomCourtFacture,
} from '../../../lib/rattachementFacture'

const LARGEUR = 300
const HAUTEUR_MAX = 320

/**
 * Une option du menu : le type en clair, le numéro et le montant dessous,
 * l'état à droite.
 *
 * Avant, chaque option affichait `numero || objet || type`. Les factures pas
 * encore émises n'ont pas de numéro, donc elles tombaient toutes sur l'objet,
 * qui est le nom du projet : trois acomptes sous le même nom tronqué.
 */
function OptionFacture({ facture, choisie, onClick }) {
  const { titre, detail } = identiteFacture(facture)
  return (
    <button
      onClick={onClick}
      className="w-full text-left px-3 py-1.5"
      style={{
        background: choisie ? 'var(--bg-elev)' : 'transparent',
        border: 'none',
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 8,
      }}
    >
      <span style={{ minWidth: 0 }}>
        <span
          style={{
            display: 'block',
            color: 'var(--txt)',
            fontSize: 12,
            fontWeight: choisie ? 600 : 400,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {titre}
        </span>
        {detail && (
          <span style={{ display: 'block', color: 'var(--txt-3)', fontSize: 10 }}>{detail}</span>
        )}
      </span>
      <span style={{ color: 'var(--txt-3)', fontSize: 10, flexShrink: 0 }}>
        {LIBELLE_STATUT_FACTURE[facture.statut] || facture.statut}
      </span>
    </button>
  )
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
  // Le titre du lot, pour l'en-tete du menu. Il repond a « de quel lot
  // parle-t-on » une seule fois, au lieu de l'ecrire sur chaque ligne.
  nomDuLot = null,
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

  if (factures.length === 0 && !factureId) {
    return (
      <span style={{ color: 'var(--txt-3)', fontSize: 10 }}>aucune facture rattachable</span>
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

  // Une seule regle, testee a part : l'ecran ne la re-decide pas.
  const mention = mentionDuRattachement({
    facture: choisie,
    factureId,
    lotDeLaLigne,
    implicite,
  })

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
          {choisie ? nomCourtFacture(choisie) : ' '}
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
            {/* Le lot se dit une fois, en en-tete, plutot que sur chaque
                ligne : toutes les factures proposees sont celles du lot de
                la ligne, donc le repeter serait du bruit. */}
            <div
              className="px-3 pt-2 pb-1"
              style={{
                color: 'var(--txt-3)',
                fontSize: 10,
                textTransform: 'uppercase',
                letterSpacing: '.06em',
              }}
            >
              {nomDuLot ? `Factures du lot ${nomDuLot}` : 'Factures hors lot'}
            </div>
            <button
              onClick={() => {
                setOpen(false)
                onSelect?.(null)
              }}
              className="w-full text-left px-3 py-1.5 text-xs"
              style={{
                background: !factureId ? 'var(--bg-elev)' : 'transparent',
                border: 'none',
                color: 'var(--txt-3)',
              }}
            >
              Aucune
            </button>
            {factures.map((f) => (
              <OptionFacture
                key={f.id}
                facture={f}
                choisie={f.id === factureId}
                onClick={() => {
                  setOpen(false)
                  onSelect?.(f.id)
                }}
              />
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
// `libelle` remplace le texte du bouton quand il vit ailleurs que sur un
// en-tête, par exemple dans la barre de sélection, où « 6 lignes
// sélectionnées » est déjà écrit à côté.
//
// Il reçoit le NOMBRE et appelle `onRattacher(factureId)`. Il ne sait pas quelles
// lignes : c'est l'appelant qui constitue la liste, ce qui laisse une sélection
// manuelle s'y brancher plus tard sans toucher à ce composant.
export function RattacherGroupe({
  nombre,
  factures = [],
  onRattacher,
  libelle,
  // « pilule » (defaut) : petite, ronde, posee sur un en-tete de bloc.
  // « bouton » : de la taille de ses voisins, dans la barre de selection, ou
  // trois hauteurs et deux formes pour cinq controles faisaient desordre.
  apparence = 'pilule',
}) {
  const enBouton = apparence === 'bouton'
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
        className={
          enBouton
            ? 'flex items-center gap-1 text-xs font-semibold rounded-lg transition-all'
            : 'flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full transition-all'
        }
        style={{
          background: 'rgba(0,122,255,.10)',
          color: 'var(--blue)',
          border: enBouton ? '1px solid transparent' : '1px solid rgba(0,122,255,.25)',
          padding: enBouton ? '5px 10px' : undefined,
          whiteSpace: enBouton ? 'nowrap' : undefined,
        }}
      >
        {libelle || `Rattacher ${nombre === 1 ? 'le coût' : `les ${nombre}`}`}
        <ChevronDown size={enBouton ? 12 : 10} style={enBouton ? { opacity: 0.6 } : undefined} />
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
          <div
            className="px-3 pt-2 pb-1"
            style={{
              color: 'var(--txt-3)',
              fontSize: 10,
              textTransform: 'uppercase',
              letterSpacing: '.06em',
            }}
          >
            Rattacher à
          </div>
          {factures.map((f) => (
            <OptionFacture
              key={f.id}
              facture={f}
              choisie={false}
              onClick={(ev) => {
                ev.stopPropagation()
                setOpen(false)
                onRattacher?.(f.id)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
