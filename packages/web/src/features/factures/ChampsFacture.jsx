/**
 * ChampsFacture — les champs communs aux deux modales de facture.
 *
 * Une facture de projet et une facture hors projet partagent l'objet, le
 * numero, le lien Qonto, le montant et la TVA, les trois dates, le statut et
 * les notes. Ce qui differe reste chez l'appelant : le lot et le devis de
 * reference d'un cote, le client de l'autre.
 *
 * Composant controle : il ne detient rien, il reçoit form et rend
 * onChange(champ, valeur), comme LignesFacture le fait pour ses lignes.
 *
 * Trois emplacements, pour que l'ordre a l'ecran reste celui d'avant :
 *   champType       la premiere cellule de la grille du haut
 *   blocPourcentage le bloc « % du total HT », qui n'a de sens qu'avec un
 *                   devis de reference ; sans lui, le montant HT se saisit
 *                   directement
 *   children        ce qui s'intercale avant les notes (lignes, copie Qonto)
 */
import { ExternalLink } from 'lucide-react'
import { fmtEur } from '../../lib/cotisations'
import { STATUTS } from '../../lib/factureStatuts'

const CHAMP = {
  background: 'var(--bg-elev)',
  border: '1px solid var(--brd)',
  color: 'var(--txt)',
}

const ETIQUETTE = { color: 'var(--txt-3)' }

export default function ChampsFacture({
  form,
  onChange,
  montantTTC,
  champType = null,
  blocPourcentage = null,
  children = null,
}) {
  const set = (champ) => (e) => onChange?.(champ, e.target.value)

  return (
    <>
      {/* Type + Numéro */}
      <div className="grid grid-cols-2 gap-3">
        {champType}
        <label className="block">
          <span className="text-[11px] font-medium" style={ETIQUETTE}>
            N° Qonto
          </span>
          <input
            type="text"
            value={form.numero}
            onChange={set('numero')}
            placeholder="À remplir après émission"
            className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
            style={CHAMP}
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[11px] font-medium" style={ETIQUETTE}>
          Objet
        </span>
        <input
          type="text"
          value={form.objet}
          onChange={set('objet')}
          placeholder="Ex : Acompte 30% – Production vidéo institutionnelle"
          className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
          style={CHAMP}
        />
      </label>

      <label className="block">
        <span className="text-[11px] font-medium inline-flex items-center gap-1" style={ETIQUETTE}>
          <ExternalLink className="w-3 h-3" />
          Lien Qonto
          <span className="font-normal lowercase">, optionnel</span>
        </span>
        <input
          type="url"
          value={form.qonto_url}
          onChange={set('qonto_url')}
          placeholder="https://app.qonto.com/…"
          className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
          style={CHAMP}
        />
      </label>

      {/* ── Bloc montant ────────────────────────────────────────────────── */}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd-sub)' }}
      >
        <p className="text-[11px] font-bold uppercase tracking-wider" style={ETIQUETTE}>
          Montant
        </p>

        {blocPourcentage || (
          <div className="relative">
            <input
              type="number"
              value={form.montant_ht}
              onChange={set('montant_ht')}
              step="0.01"
              min="0"
              placeholder="0.00"
              className="w-full rounded-lg pr-10 pl-3 py-2.5 text-sm font-semibold outline-none"
              style={{
                background: 'var(--bg-surf)',
                border: '1px solid var(--brd)',
                color: 'var(--txt)',
              }}
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs" style={ETIQUETTE}>
              € HT
            </span>
          </div>
        )}

        <div
          className="flex items-center gap-3 pt-1"
          style={{ borderTop: '1px solid var(--brd-sub)' }}
        >
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-xs" style={ETIQUETTE}>
              TVA
            </span>
            <div className="relative">
              <input
                type="number"
                value={form.tva_pct}
                onChange={set('tva_pct')}
                step="0.5"
                min="0"
                max="100"
                className="w-16 text-right rounded-md px-2 py-1 text-xs outline-none"
                style={{
                  background: 'var(--bg-surf)',
                  border: '1px solid var(--brd-sub)',
                  color: 'var(--txt-2)',
                }}
              />
              <span
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px]"
                style={ETIQUETTE}
              >
                %
              </span>
            </div>
          </div>
          <div
            className="flex-1 flex items-center justify-between rounded-lg px-3 py-1.5"
            style={{ background: 'var(--blue-bg)', border: '1px solid var(--blue-brd)' }}
          >
            <span className="text-xs" style={ETIQUETTE}>
              Total TTC
            </span>
            <span className="text-sm font-bold" style={{ color: 'var(--blue)' }}>
              {fmtEur(montantTTC)}
            </span>
          </div>
        </div>
      </div>

      {/* Dates */}
      <div className="grid grid-cols-3 gap-3">
        <label className="block">
          <span className="text-[11px] font-medium" style={ETIQUETTE}>
            Date émission
          </span>
          <input
            type="date"
            value={form.date_emission}
            onChange={set('date_emission')}
            className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
            style={CHAMP}
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium" style={ETIQUETTE}>
            Date envoi
          </span>
          <input
            type="date"
            value={form.date_envoi}
            onChange={set('date_envoi')}
            className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
            style={CHAMP}
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-medium" style={ETIQUETTE}>
            Délai paiement (j)
          </span>
          <input
            type="number"
            value={form.delai_paiement}
            onChange={set('delai_paiement')}
            min="0"
            className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
            style={CHAMP}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-[11px] font-medium" style={ETIQUETTE}>
            Statut
          </span>
          <select
            value={form.statut}
            onChange={set('statut')}
            className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
            style={CHAMP}
          >
            {STATUTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {form.statut === 'reglee' && (
          <label className="block">
            <span className="text-[11px] font-medium" style={ETIQUETTE}>
              Date règlement
            </span>
            <input
              type="date"
              value={form.date_reglement}
              onChange={set('date_reglement')}
              className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
              style={CHAMP}
            />
          </label>
        )}
      </div>

      {children}

      <label className="block">
        <span className="text-[11px] font-medium" style={ETIQUETTE}>
          Notes internes
        </span>
        <textarea
          value={form.notes}
          onChange={set('notes')}
          rows={2}
          placeholder="Commentaire, condition particulière…"
          className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none resize-none"
          style={CHAMP}
        />
      </label>
    </>
  )
}
