/**
 * BlocQonto — ce qui vient de Qonto, et qui ne se demande qu'apres coup.
 *
 * Le numero, le lien, le statut et la date de reglement. Ils n'ont aucun
 * sens a la creation : une facture qui n'est pas partie n'a pas de numero.
 * Ils en ont un des qu'elle l'est, et c'est ici que Hugo les colle tant que
 * l'emission se fait a la main dans Qonto.
 *
 * Ce bloc est le seul ecrivain de `numero` et `qonto_url` du Desk. Il
 * disparaitra le jour ou le Desk emettra lui-meme dans Qonto, qui les
 * rendra.
 */
import { ExternalLink } from 'lucide-react'
import { STATUTS } from '../../lib/factureStatuts'

const CHAMP = {
  minHeight: 44,
  background: 'var(--bg-elev)',
  border: '1px solid var(--brd)',
  color: 'var(--txt)',
}

const ETIQUETTE = { color: 'var(--txt-3)' }

export default function BlocQonto({ form, onChange }) {
  const set = (champ) => (e) => onChange?.(champ, e.target.value)

  return (
    <div
      className="rounded-xl p-4 space-y-3"
      style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd-sub)' }}
    >
      <p className="text-[11px] font-bold uppercase tracking-wider" style={ETIQUETTE}>
        Chez Qonto
      </p>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-[11px] font-medium" style={ETIQUETTE}>
            N° de facture
          </span>
          <input
            type="text"
            value={form.numero ?? ''}
            onChange={set('numero')}
            placeholder="Celui que Qonto a attribué"
            className="mt-1 w-full rounded-lg px-3 text-sm outline-none"
            style={CHAMP}
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium" style={ETIQUETTE}>
            Statut
          </span>
          <select
            value={form.statut ?? 'emise'}
            onChange={set('statut')}
            className="mt-1 w-full rounded-lg px-3 text-sm outline-none"
            style={CHAMP}
          >
            {STATUTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="block">
        <span className="text-[11px] font-medium inline-flex items-center gap-1" style={ETIQUETTE}>
          <ExternalLink className="w-3 h-3" />
          Lien vers la facture
          <span className="font-normal lowercase">, optionnel</span>
        </span>
        <input
          type="url"
          value={form.qonto_url ?? ''}
          onChange={set('qonto_url')}
          placeholder="https://app.qonto.com/…"
          className="mt-1 w-full rounded-lg px-3 text-sm outline-none"
          style={CHAMP}
        />
      </label>

      {form.statut === 'reglee' && (
        <label className="block">
          <span className="text-[11px] font-medium" style={ETIQUETTE}>
            Date de règlement
          </span>
          <input
            type="date"
            value={form.date_reglement ?? ''}
            onChange={set('date_reglement')}
            className="mt-1 w-full rounded-lg px-3 text-sm outline-none"
            style={CHAMP}
          />
        </label>
      )}
    </div>
  )
}
