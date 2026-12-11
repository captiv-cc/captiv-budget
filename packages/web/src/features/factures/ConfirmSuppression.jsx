/**
 * La confirmation de suppression d'une facture.
 *
 * Hugo voulait pouvoir supprimer une facture emise depuis le Desk. Le piege
 * est de laisser croire que ca l'annule : la facture est chez Qonto, et le
 * client l'a recue. Supprimer ici ne retire que le suivi.
 *
 * `facture_lignes` est en ON DELETE CASCADE : les lignes partent avec elle,
 * il n'y a rien a nettoyer a la main.
 */
import { AlertTriangle } from 'lucide-react'

/**
 * Ce que la confirmation dit, selon ce que la facture porte deja.
 *
 * Une facture partie chez Qonto, par son numero ou par son lien, merite la
 * phrase longue : elle nomme ce qu'on perd, et ce qui reste.
 */
export function phraseSuppression(facture) {
  const numero = facture?.numero
  const partie = Boolean(numero || facture?.qonto_url)
  if (!partie) return 'Cette action est irréversible.'
  const quoi = numero ? `La facture ${numero}` : 'La facture'
  return `${quoi} ne sera plus suivie dans le Desk. Elle continue d'exister chez Qonto et chez le client : la supprimer ici ne l'annule pas.`
}

export default function ConfirmSuppression({ facture, onConfirm, onCancel }) {
  const partie = Boolean(facture?.numero || facture?.qonto_url)
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,.6)' }}
      onClick={onCancel}
    >
      <div
        className="rounded-xl p-5 w-96 max-w-full shadow-xl"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          {partie && (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--amber)' }} />
          )}
          <div className="min-w-0">
            <p className="font-semibold text-sm mb-1" style={{ color: 'var(--txt)' }}>
              Supprimer cette facture ?
            </p>
            <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
              {phraseSuppression(facture)}
            </p>
          </div>
        </div>
        <div className="flex gap-2 justify-end mt-4">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg text-xs"
            style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
          >
            Annuler
          </button>
          <button
            onClick={onConfirm}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-white"
            style={{ background: 'var(--red)' }}
          >
            Supprimer
          </button>
        </div>
      </div>
    </div>
  )
}
