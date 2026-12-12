/**
 * BarreSelection — ce qu'on peut faire d'un coup aux lignes cochées.
 *
 * Elle n'apparaît que quand au moins une ligne est cochée, et disparaît avec
 * la sélection : pas de barre vide qui prendrait de la place en permanence.
 *
 * Rendue en « fixed » en bas de la fenêtre, avec une marge qui laisse voir la
 * dernière ligne du tableau. Les ancêtres de la grille portent
 * overflow-hidden et overflow-x-auto, donc une barre rendue dans le flux
 * serait coupée, le même piège que les menus de TiersSelect.
 */

import { useEffect } from 'react'
import TiersSelect from './TiersSelect'
import { RattacherGroupe } from './FactureSelect'
import { lotsDeLaSelection, cibleFacturer } from '../../../lib/selectionGroupee'

const BOUTON =
  'text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors disabled:opacity-40'

export default function BarreSelection({
  nombre,
  lignes = [],
  reelByLine,
  // Les factures du lot unique de la sélection, déjà filtrées par le parent.
  facturesDuLot = [],
  fournisseurs = [],
  membres = [],
  onTiers,
  onFacture,
  onValider,
  onPayer,
  onVider,
}) {
  // Échap vide la sélection. Posé sur le document, et retiré au démontage :
  // la barre disparaît avec la sélection, donc l'écouteur partirait avec elle
  // de toute façon, mais un écouteur laissé derrière viderait une sélection
  // qu'un autre écran vient de poser.
  useEffect(() => {
    function auClavier(ev) {
      if (ev.key !== 'Escape') return
      // Un dialogue ouvert prend l'Echap pour lui. Sans ce garde-fou, se
      // raviser devant « Valider 4 lignes ? » annulait l'action ET vidait la
      // selection : il fallait tout recocher pour corriger un chiffre.
      if (document.querySelector('[role="dialog"]')) return
      onVider?.()
    }
    document.addEventListener('keydown', auClavier)
    return () => document.removeEventListener('keydown', auClavier)
  }, [onVider])

  if (!nombre) return null

  // Les lots se comptent sur ce qui sera REELLEMENT rattache, pas sur toute la
  // selection. Une ligne estimee n'a pas encore de saisie, donc pas de lot
  // connu : comptee ici, elle faisait passer pour « deux lots » une selection
  // qui n'en touchait qu'un, et desactivait le bouton sans raison. Et elle
  // est de toute facon ecartee du rattachement.
  const aRattacher = cibleFacturer(lignes, reelByLine).cibles
  const lots = lotsDeLaSelection(aRattacher, reelByLine)
  const plusieursLots = lots.length > 1
  const rienARattacher = aRattacher.length === 0
  // RattacherGroupe se rend null quand il n'a aucune facture a proposer. Dans
  // une cellule c'est juste, la colonne reste ; dans une barre il ne restait
  // rien entre « Tiers » et « Valider », sans un mot.
  const sansFacture = facturesDuLot.length === 0
  // Un contact ne s'écrit que sur une ligne déjà saisie. On propose le choix
  // dès qu'une seule l'est : cibleTiers écarte les autres et le dit.
  const peutChoisirPersonne = lignes.some((l) =>
    l?.isAdditif ? l.montant_ht != null : (reelByLine || {})[l?.id]?.montant_ht != null,
  )

  return (
    <div
      className="fixed left-0 right-0 flex items-center justify-center px-4"
      style={{ bottom: 16, zIndex: 180, pointerEvents: 'none' }}
    >
      <div
        className="flex items-center gap-2 rounded-xl px-3 py-2 shadow-lg"
        style={{
          background: 'var(--bg-elev)',
          border: '1px solid var(--brd)',
          pointerEvents: 'auto',
        }}
      >
        <span className="text-xs font-semibold" style={{ color: 'var(--txt)' }}>
          {nombre} ligne{nombre > 1 ? 's' : ''} sélectionnée{nombre > 1 ? 's' : ''}
        </span>

        <span className="mx-1" style={{ width: 1, height: 18, background: 'var(--brd)' }} />

        <TiersSelect
          apparence="bouton"
          libelle="Tiers"
          tiers={null}
          regime={null}
          fournisseurs={fournisseurs}
          membres={membres}
          peutChoisirPersonne={peutChoisirPersonne}
          onSelect={onTiers}
        />

        {plusieursLots || rienARattacher || sansFacture ? (
          <span
            className="px-2"
            style={{ color: 'var(--txt-3)', fontSize: 10, maxWidth: 170 }}
            title={
              plusieursLots
                ? "Les factures proposées sont celles du lot : deux lots n'en ont aucune en commun."
                : rienARattacher
                  ? 'Une ligne sans montant saisi ne se rattache à aucune facture.'
                  : "Ce lot n'a aucune facture à laquelle rattacher un coût."
            }
          >
            {plusieursLots
              ? `Facture : sélection sur ${lots.length} lots`
              : rienARattacher
                ? 'Facture : aucune ligne saisie'
                : 'Facture : aucune sur ce lot'}
          </span>
        ) : (
          <RattacherGroupe
            apparence="bouton"
            nombre={aRattacher.length}
            factures={facturesDuLot}
            libelle="Facture"
            onRattacher={onFacture}
          />
        )}

        <button
          type="button"
          className={BOUTON}
          disabled={!onValider}
          onClick={onValider}
          style={{ background: 'rgba(255,174,0,.12)', color: 'var(--amber)' }}
        >
          Valider
        </button>

        <button
          type="button"
          className={BOUTON}
          disabled={!onPayer}
          onClick={onPayer}
          style={{ background: 'rgba(0,200,117,.12)', color: 'var(--green)' }}
        >
          Payé
        </button>

        <button
          type="button"
          className="text-xs px-2 py-1.5"
          onClick={onVider}
          style={{ color: 'var(--txt-3)', background: 'transparent', border: 'none' }}
        >
          Tout décocher
        </button>
      </div>
    </div>
  )
}
