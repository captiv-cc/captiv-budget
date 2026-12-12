/**
 * BlocFooter — footer KPI compact d'un bloc (mirror de KpiBar globale).
 * Affiche : Vente, Coût prévu→réel + écart %, Marge prévue→réelle + % CA,
 * et pastille statut paiement (reste à payer / tout réglé).
 *
 * Extrait de BudgetReelTab.jsx — chantier refacto.
 */

import { Check } from 'lucide-react'
import { fmtEur } from '../../../lib/cotisations'

export default function BlocFooter({
  venteBloc,
  prevuBloc,
  reelBloc,
  beneficePrevis,
  beneficeReel,
  resteBloc,
  interneBloc = 0,
  structureBloc = 0,
}) {
  const ecartCout = reelBloc - prevuBloc // signed
  const ecartPct = prevuBloc > 0 ? (ecartCout / prevuBloc) * 100 : 0
  // null quand le bloc n'a aucun cout enregistre : « 100 % » sur un bloc a
  // cout nul est une donnee manquante qui se lit comme une victoire. Un bloc
  // entierement interne a vraiment zero cout externe et garde ses 100 %.
  const margePct =
    venteBloc > 0 && (reelBloc !== 0 || interneBloc !== 0)
      ? (beneficeReel / venteBloc) * 100
      : null
  const deltaMarge = beneficeReel - beneficePrevis

  const coutColor =
    ecartCout > 0.01 ? 'var(--red)' : ecartCout < -0.01 ? 'var(--green)' : 'var(--txt)'
  const margeColor =
    beneficeReel < 0 ? 'var(--red)' : deltaMarge < -0.01 ? 'var(--amber)' : 'var(--green)'
  const ecartLabelColor =
    ecartCout > 0.01 ? 'var(--red)' : ecartCout < -0.01 ? 'var(--green)' : 'var(--txt-3)'

  // Les huit nombres restent, tous. C'est leur mise en page qui s'allège :
  // sans capitales, sans interlettrage, sans gras sur chacun.
  const Lbl = ({ children }) => (
    <span style={{ color: 'var(--txt-3)', fontSize: 11 }}>{children}</span>
  )
  const Sep = () => <span style={{ color: 'var(--brd)', fontSize: 11 }}>·</span>

  return (
    <div
      className="flex items-center gap-3 px-4 py-1.5 flex-wrap"
      style={{ borderTop: '1px solid var(--brd-sub)', fontSize: 11 }}
    >
      {/* Vente */}
      <span className="flex items-baseline gap-1.5">
        <Lbl>Vente</Lbl>
        <span className="font-semibold tabular-nums" style={{ color: 'var(--blue)', fontSize: 12 }}>
          {fmtEur(venteBloc)}
        </span>
      </span>

      <Sep />

      {/* Coût prévu → réel + écart inline */}
      <span className="flex items-baseline gap-1.5">
        <Lbl>Coût</Lbl>
        <span className="tabular-nums" style={{ color: 'var(--amber)' }}>
          {fmtEur(prevuBloc)}
        </span>
        <span style={{ color: 'var(--txt-3)', fontSize: 10 }}>→</span>
        <span className="font-semibold tabular-nums" style={{ color: coutColor, fontSize: 12 }}>
          {fmtEur(reelBloc)}
        </span>
        {Math.abs(ecartCout) >= 0.01 && (
          <span className="tabular-nums" style={{ color: ecartLabelColor, fontSize: 10 }}>
            ({ecartCout > 0 ? '+' : ''}
            {ecartPct.toFixed(0)} %)
          </span>
        )}
      </span>

      <Sep />

      {/* Marge brute prévue → réelle, et ses DEUX parts quand il y a de
          l'interne. L'ancien benefice retranchait l'interne comme un cout. */}
      <span className="flex items-baseline gap-1.5">
        <Lbl>Marge brute</Lbl>
        <span className="tabular-nums" style={{ color: 'var(--purple)' }}>
          {fmtEur(beneficePrevis)}
        </span>
        <span style={{ color: 'var(--txt-3)', fontSize: 10 }}>→</span>
        <span className="font-semibold tabular-nums" style={{ color: margeColor, fontSize: 12 }}>
          {fmtEur(beneficeReel)}
        </span>
        {venteBloc > 0 && (
          <span className="tabular-nums" style={{ color: margeColor, fontSize: 10 }}>
            ({margePct === null ? 'aucun coût posé' : `${margePct.toFixed(0)} %`})
          </span>
        )}
        {interneBloc > 0 && (
          <span className="tabular-nums" style={{ color: 'var(--txt-3)', fontSize: 10 }}>
            dont {fmtEur(interneBloc)} interne et {fmtEur(structureBloc)} structure
          </span>
        )}
      </span>

      {/* La pastille « À régler » a disparu : elle comptait les estimations
          la ou l'en-tete ne compte que les saisies, donc le meme ecran
          affichait deux restes differents sous le meme mot. La spec tranche :
          « les pastilles Reste des blocs disparaissent, l'en-tete porte le
          chiffre une fois. » Reste la seule pastille qui dit autre chose que
          l'en-tete : le bloc entierement regle. */}
      {resteBloc === 0 && reelBloc > 0 && (
        <span
          className="ml-auto px-2 py-0.5 rounded-md font-semibold flex items-center gap-1 whitespace-nowrap"
          style={{ background: 'var(--green-bg)', color: 'var(--green)', fontSize: 10 }}
        >
          <Check className="w-2.5 h-2.5" /> Tout réglé
        </span>
      )}
    </div>
  )
}
