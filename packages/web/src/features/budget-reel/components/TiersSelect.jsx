/**
 * TiersSelect — qui est en face de cette ligne, choisi depuis la ligne.
 *
 * Avant, attribuer une ligne humaine demandait d'aller dans l'ecran Equipe,
 * puis de revenir. Ce selecteur offre les deux familles au meme endroit : les
 * fournisseurs de l'organisation, et les membres du projet.
 *
 * La famille qui correspond au regime de la ligne s'ouvre en premier, pour
 * que le cas courant se regle sans chercher. La nature n'est qu'un
 * preremplissage : les deux familles restent accessibles, parce qu'un frais
 * peut venir d'une personne comme d'une societe.
 *
 * Il ne cree jamais de ligne de budget reel. Voir le journal du chantier :
 * budget_reel.montant_ht est NOT NULL DEFAULT 0, et l'existence de la ligne
 * est ce qui vaut « saisie » dans tout l'ecran.
 */

import { useState, useEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { normalizeSearch } from '../../../lib/searchUtils'
import { natureParDefaut } from '../../../lib/tiers'
import { memberName } from '../utils'

export default function TiersSelect({
  tiers,
  regime,
  fournisseurs,
  membres,
  peutChoisirPersonne = false,
  otherEmptyInBloc = 0,
  onSelect,
  onApplyToBloc,
  // Le texte du bouton quand aucun tiers n'est pose. Vide dans une cellule,
  // par le choix ci-dessous ; renseigne quand le selecteur vit ailleurs,
  // comme dans la barre de selection, ou un bouton sans texte ne se voit pas.
  libelle,
  // « cellule » (defaut) : transparent, sans bordure, il se fond dans la
  // ligne. « bouton » : habille comme ses voisins, avec un chevron. Dans la
  // barre de selection, le premier donnait du texte gris au milieu de quatre
  // boutons, et on ne voyait pas qu'il s'ouvrait.
  apparence = 'cellule',
}) {
  const enBouton = apparence === 'bouton'
  const [open, setOpen] = useState(false)
  // Où poser le menu à l'écran. Il se rend en « fixed » plutôt qu'en
  // « absolute » : son ancêtre de bloc porte overflow-hidden et celui du
  // tableau overflow-x-auto, donc un menu rendu dans le flux était coupé net
  // au bord du bloc dès qu'il s'ouvrait sur une ligne basse ou que la liste
  // était longue.
  const [coords, setCoords] = useState(null)
  const [query, setQuery] = useState('')
  const [bulk, setBulk] = useState(false)
  const inputRef = useRef(null)
  const containerRef = useRef(null)

  const nature = natureParDefaut(regime)
  // Une personne d'abord quand le regime en designe une. Sinon une societe.
  const personnesDAbord = nature === 'personne' || nature === 'intermittent'

  const q = normalizeSearch(query)
  const fourn = (fournisseurs || []).filter((f) => normalizeSearch(f.nom).includes(q))
  const pers = peutChoisirPersonne
    ? (membres || []).filter((m) => normalizeSearch(nomMembre(m)).includes(q))
    : []

  // Match exact : si l'on tape « regie » et qu'un « Régie Sud » existe, on ne
  // propose pas de le creer une seconde fois.
  const dejaLa =
    (fournisseurs || []).some((f) => normalizeSearch(f.nom) === q) ||
    (membres || []).some((m) => normalizeSearch(nomMembre(m)) === q)

  useEffect(() => {
    if (open) {
      setQuery('')
      setBulk(false)
      setTimeout(() => inputRef.current?.focus(), 30)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function onDown(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false)
    }
    // Le menu est posé une fois, en coordonnées d'écran : il ne suivrait pas sa
    // ligne pendant un défilement, donc on le ferme plutôt que de le laisser
    // flotter à côté d'une autre ligne.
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

  function choisir(choix) {
    setOpen(false)
    if (bulk && otherEmptyInBloc > 0) onApplyToBloc?.(choix)
    else onSelect?.(choix)
  }

  function creerFournisseur() {
    const nom = query.trim()
    if (!nom) return
    choisir({ type: 'fournisseur', id: null, nom, nature: 'societe' })
  }

  const blocFournisseurs = fourn.length > 0 && (
    <Section titre="Fournisseurs">
      {fourn.map((f) => (
        <Choix
          key={f.id}
          libelle={f.nom}
          actif={tiers?.type === 'fournisseur' && tiers.id === f.id}
          onClick={() => choisir({ type: 'fournisseur', id: f.id, nom: f.nom, nature: 'societe' })}
        />
      ))}
    </Section>
  )

  const blocPersonnes = pers.length > 0 && (
    <Section titre="Personnes du projet">
      {pers.map((m) => {
        // Un membre peut n'avoir aucune fiche contact : `projet_membres` porte
        // un nom et un prénom, `contact_id` est nullable, et il reste vide tant
        // que personne n'a créé la fiche. Le choisir posait alors
        // `contact_id: null`, ce que `payloadTiers` traduit en « aucun tiers » :
        // le clic ne faisait rien, et sur une ligne qui en portait déjà un, il
        // l'effaçait. On le montre, désactivé, en disant pourquoi.
        const sansFiche = !m.contact_id
        return (
          <Choix
            key={m.id}
            libelle={nomMembre(m)}
            mention={sansFiche ? 'sans fiche contact' : undefined}
            desactive={sansFiche}
            actif={tiers?.type === 'contact' && tiers.id === m.contact_id}
            onClick={
              sansFiche
                ? undefined
                : () =>
                    choisir({
                      type: 'contact',
                      id: m.contact_id,
                      nom: nomMembre(m),
                      nature: nature === 'societe' ? 'personne' : nature,
                    })
            }
          />
        )
      })}
    </Section>
  )

  return (
    // flex: 1 et minWidth: 0 : sans eux, ce conteneur est un enfant de flex
    // sans contenu quand aucun tiers n'est pose, donc large de zero, donc le
    // bouton en « width: 100% » fait zero pixel et rien ne peut etre clique.
    <div
      ref={containerRef}
      style={{ position: 'relative', flex: enBouton ? '0 0 auto' : 1, minWidth: 0 }}
    >
      <button
        onClick={() => {
          const r = containerRef.current?.getBoundingClientRect()
          if (r) {
            const LARGEUR = 240
            const HAUTEUR_MAX = 290
            // Vers le haut quand le bas de l'écran ne laisse pas la place, et
            // recalé à gauche quand la colonne est trop près du bord droit.
            const versLeHaut = r.bottom + HAUTEUR_MAX > window.innerHeight && r.top > HAUTEUR_MAX
            setCoords({
              top: versLeHaut ? undefined : r.bottom + 4,
              bottom: versLeHaut ? window.innerHeight - r.top + 4 : undefined,
              left: Math.max(8, Math.min(r.left - 8, window.innerWidth - LARGEUR - 8)),
            })
          }
          setOpen((o) => !o)
        }}
        title={
          tiers?.id ? undefined : peutChoisirPersonne ? 'Choisir un tiers' : 'Choisir un fournisseur'
        }
        style={{
          background: enBouton ? 'rgba(255,255,255,.06)' : 'transparent',
          border: enBouton ? '1px solid var(--brd)' : 'none',
          borderRadius: enBouton ? 8 : undefined,
          cursor: 'pointer',
          padding: enBouton ? '4px 10px' : 0,
          textAlign: 'left',
          width: enBouton ? undefined : '100%',
          fontSize: 12,
          color: enBouton ? 'var(--txt)' : tiers?.id ? 'var(--txt)' : 'var(--txt-3)',
          fontWeight: enBouton || tiers?.id ? 500 : 400,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          // Une cellule vide reste une cible : la hauteur d'une ligne de texte,
          // toute la largeur de la colonne.
          minHeight: enBouton ? undefined : 18,
          whiteSpace: enBouton ? 'nowrap' : undefined,
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {/* Au repos la cellule est vide : « Tiers… » en gris sur chaque ligne
              qui n'en a pas encore etait du bruit. Mais elle garde sa surface
              et son infobulle, parce qu'elle reste le seul endroit ou se pose
              un tiers, et avec lui « appliquer a tout le bloc ». */}
          {tiers?.id ? tiers.nom : libelle || '\u00a0'}
        </span>
        {enBouton && <ChevronDown size={12} style={{ flexShrink: 0, opacity: 0.6 }} />}
        {tiers?.id && (
          <span
            onClick={(e) => {
              e.stopPropagation()
              onSelect?.(null)
            }}
            title="Retirer"
            style={{ fontSize: 10, color: 'var(--txt-3)', lineHeight: 1, flexShrink: 0 }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--red)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--txt-3)')}
          >
            ×
          </span>
        )}
      </button>

      {open && (
        <div
          style={{
            position: 'fixed',
            top: coords?.top,
            bottom: coords?.bottom,
            left: coords?.left ?? 0,
            zIndex: 200,
            width: 240,
            background: 'var(--bg-surf)',
            border: '1px solid var(--brd)',
            borderRadius: 10,
            boxShadow: '0 8px 28px rgba(0,0,0,.18)',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: 6, borderBottom: '1px solid var(--brd)' }}>
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Chercher ou créer…"
              className="w-full px-2 py-1 text-xs rounded"
              style={{
                background: 'var(--bg-elev)',
                border: '1px solid var(--brd)',
                color: 'var(--txt)',
              }}
            />
          </div>

          <div style={{ maxHeight: 240, overflowY: 'auto' }}>
            {personnesDAbord ? (
              <>
                {blocPersonnes}
                {blocFournisseurs}
              </>
            ) : (
              <>
                {blocFournisseurs}
                {blocPersonnes}
              </>
            )}

            {query.trim() && !dejaLa && (
              <button
                onClick={creerFournisseur}
                className="w-full text-left px-3 py-1.5 text-xs"
                style={{ background: 'transparent', border: 'none', color: 'var(--blue)' }}
              >
                Créer le fournisseur « {query.trim()} »
              </button>
            )}

            {fourn.length === 0 && pers.length === 0 && !query.trim() && (
              <p className="px-3 py-2 text-xs" style={{ color: 'var(--txt-3)' }}>
                Aucun tiers enregistré.
              </p>
            )}
          </div>

          {otherEmptyInBloc > 0 && (
            <label
              className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] cursor-pointer"
              style={{ borderTop: '1px solid var(--brd)', color: 'var(--txt-3)' }}
            >
              <input type="checkbox" checked={bulk} onChange={(e) => setBulk(e.target.checked)} />
              Appliquer aux {otherEmptyInBloc} autres lignes vides du bloc
            </label>
          )}
        </div>
      )}
    </div>
  )
}

/** Le nom d'un membre, par memberName, jamais vide. */
function nomMembre(m) {
  const c = m?.contact
  const nom = memberName({ prenom: c?.prenom || m?.prenom, nom: c?.nom || m?.nom })
  return (nom || '').trim() || m?.poste || 'Sans nom'
}

function Section({ titre, children }) {
  return (
    <div>
      <p
        className="px-3 pt-2 pb-1 uppercase tracking-wide"
        style={{ fontSize: 10, color: 'var(--txt-3)' }}
      >
        {titre}
      </p>
      {children}
    </div>
  )
}

function Choix({ libelle, actif, onClick, mention, desactive }) {
  return (
    <button
      onClick={onClick}
      disabled={desactive}
      title={desactive ? 'Créez sa fiche contact pour pouvoir le choisir ici' : undefined}
      className="w-full text-left px-3 py-1.5 text-xs"
      style={{
        background: actif ? 'var(--bg-elev)' : 'transparent',
        border: 'none',
        color: desactive ? 'var(--txt-3)' : 'var(--txt)',
        fontWeight: actif ? 600 : 400,
        cursor: desactive ? 'not-allowed' : 'pointer',
      }}
    >
      {libelle}
      {mention && (
        <span style={{ color: 'var(--txt-3)', fontSize: 10, marginLeft: 6 }}>{mention}</span>
      )}
    </button>
  )
}
