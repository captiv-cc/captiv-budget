/**
 * La pastille de statut d'une facture, en lecture seule.
 *
 * Partagee par l'onglet Factures et la page Comptabilite, qui en portaient
 * chacune une copie.
 */
import { statutMeta } from '../../lib/factureStatuts'

export default function StatutBadge({ statut }) {
  const meta = statutMeta(statut)
  const Icon = meta.icon
  return (
    <span
      className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap"
      style={{ background: meta.bg, color: meta.color }}
    >
      <Icon className="w-3 h-3" />
      {meta.label}
    </span>
  )
}
