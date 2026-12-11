/**
 * MontantFacture — le montant d'une facture, dans les deux unites.
 *
 * Un seul bloc pour les trois ecrans : poser une prevision, emettre, et
 * modifier. Deux champs lies, euros et pourcentage du devis, et aucun des
 * deux n'est maitre : editer l'un recalcule l'autre. Decision de Hugo du
 * 11/12/2026, « le montant peut etre en euros : exemple je veux un acompte
 * de 10KHT sur un devis a 17783 €HT ».
 *
 * Trois choses que ce composant refuse de faire :
 *
 *   - plafonner le pourcentage a 100. Le champ euros ne plafonne rien, donc
 *     taper 20 000 € sur un devis a 17 783 € affichait 112 % pendant que
 *     taper 112 % etait impossible ;
 *   - calculer le reste par le pourcentage. `pctFacture` arrondit au dixieme,
 *     et un solde deduit de 43,8 % donne 7 788,95 € la ou il reste 7 783 € ;
 *   - afficher un champ pourcentage sans base. Sans devis de reference, par
 *     exemple sur une facture hors lot, il n'y a rien a calculer : le champ
 *     et le reste disparaissent plutot que d'annoncer zero.
 *
 * Composant controle, comme ChampsFacture : il ne garde aucun montant, il
 * remonte celui qu'on tape.
 */
import { useId } from 'react'
import { montantDepuisPct, pctDepuisMontant, resteEnEuros } from '../../lib/planFacturation'

const fmtEur = (n) =>
  `${Number(n || 0).toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`

const fmtPct = (n) =>
  `${Number(n || 0).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`

export default function MontantFacture({
  montantHT,
  devisHT,
  factures,
  idCourante,
  acomptePct = 30,
  lectureSeule = false,
  onChange,
}) {
  const idPct = useId()
  const base = Number(devisHT) > 0 ? Number(devisHT) : null
  const pct = base === null ? null : pctDepuisMontant(montantHT, base)
  const reste = base === null ? null : resteEnEuros(factures, base, idCourante)

  // Les raccourcis du devis, sans doublon : l'acompte du devis, son
  // complement, la moitie et la totalite.
  const raccourcis = [
    Math.round(Number(acomptePct) || 0),
    100 - Math.round(Number(acomptePct) || 0),
    50,
    100,
  ].filter((v, i, arr) => v > 0 && v <= 100 && arr.indexOf(v) === i)

  if (lectureSeule) {
    return (
      <div
        className="rounded-lg px-3 py-2.5"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd-sub)' }}
      >
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
            Montant HT
          </span>
          <span className="text-base font-semibold" style={{ color: 'var(--txt)' }}>
            {fmtEur(montantHT)}
          </span>
        </div>
        {pct !== null ? (
          <p className="text-[11px] mt-0.5 text-right" style={{ color: 'var(--txt-3)' }}>
            {fmtPct(pct)} du devis
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-center gap-2">
        <div className="relative flex-[2]">
          <label className="text-[11px] font-medium" style={{ color: 'var(--txt-3)' }}>
            Montant HT *
          </label>
          <input
            type="number"
            value={montantHT ?? ''}
            onChange={(e) => onChange(e.target.value)}
            step="0.01"
            placeholder="0.00"
            className="mt-1 w-full rounded-lg pr-8 pl-3 text-sm font-semibold outline-none"
            style={{
              minHeight: 44,
              background: 'var(--bg-surf)',
              border: '2px solid var(--blue)',
              color: 'var(--txt)',
            }}
          />
          <span
            className="absolute right-2.5 bottom-3 text-[11px] font-medium"
            style={{ color: 'var(--txt-3)' }}
          >
            €
          </span>
        </div>

        {base !== null ? (
          <div className="relative flex-1">
            <label
              htmlFor={idPct}
              className="text-[11px] font-medium"
              style={{ color: 'var(--txt-3)' }}
            >
              ou % du devis
            </label>
            <input
              id={idPct}
              type="number"
              value={pct ?? ''}
              onChange={(e) => {
                const m = montantDepuisPct(e.target.value, base)
                onChange(m === null ? '' : m)
              }}
              step="0.1"
              placeholder="0"
              className="mt-1 w-full rounded-lg pr-7 pl-3 text-sm font-semibold outline-none text-right"
              style={{
                minHeight: 44,
                background: 'var(--bg-surf)',
                border: '1px solid var(--brd)',
                color: 'var(--blue)',
              }}
            />
            <span
              className="absolute right-2.5 bottom-3 text-[11px] font-bold"
              style={{ color: 'var(--blue)' }}
            >
              %
            </span>
          </div>
        ) : null}
      </div>

      {base !== null ? (
        <div className="flex items-center justify-between gap-2 flex-wrap mt-2">
          <div className="flex gap-1 flex-wrap">
            {raccourcis.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  const m = montantDepuisPct(v, base)
                  onChange(m === null ? '' : m)
                }}
                className="px-2 rounded-md text-[11px] font-medium transition-all"
                style={{
                  minHeight: 44,
                  background:
                    pct !== null && Math.abs(pct - v) < 0.05
                      ? 'var(--blue-solid)'
                      : 'var(--bg-surf)',
                  color: pct !== null && Math.abs(pct - v) < 0.05 ? 'white' : 'var(--txt-3)',
                  border:
                    pct !== null && Math.abs(pct - v) < 0.05 ? 'none' : '1px solid var(--brd-sub)',
                }}
              >
                {v} %
              </button>
            ))}
          </div>
          <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
            Reste sur ce lot : {fmtEur(reste)}
          </p>
        </div>
      ) : (
        <p className="text-[11px] mt-1.5" style={{ color: 'var(--txt-3)' }}>
          Pas de devis de référence sur ce lot, donc pas de pourcentage.
        </p>
      )}
    </div>
  )
}
