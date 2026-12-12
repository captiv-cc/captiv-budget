/**
 * ChampsFacture — les champs communs aux factures de projet et hors projet.
 *
 * Refonte du 11/12/2026. L'ancienne version demandait a la CREATION ce qui
 * n'existe qu'apres : un numero que Qonto attribue, un lien vers une facture
 * qui n'est pas encore partie, une date d'envoi, un statut. On ne demande
 * plus rien de tout ca a la creation : ca se renseigne a la modification,
 * dans le bloc « chez Qonto » que l'appelant passe en `blocQonto`.
 *
 * Ce bloc est le SEUL endroit du Desk ou `numero` et `qonto_url` s'ecrivent.
 * Le retirer sans remplacant rendrait le suivi Qonto impossible, et la
 * confirmation de suppression, qui doit nommer le numero, ne le trouverait
 * jamais.
 *
 * Composant controle : il ne detient rien, il reçoit form et rend
 * onChange(champ, valeur), comme LignesFacture le fait pour ses lignes.
 *
 * Emplacements, pour que l'ordre a l'ecran reste tenu par l'appelant :
 *   champType    la premiere cellule de la grille du haut
 *   blocMontant  le montant, en euros et en pourcentage du devis
 *   blocQonto    numero, lien, statut et date de reglement, en modification
 *   children     ce qui s'intercale avant les notes (lignes, copie Qonto)
 */
import { fmtEur } from '../../lib/cotisations'
import { fmtDate, today,
  echeanceFacture,
} from '../../lib/factureStatuts'

const CHAMP = {
  minHeight: 44,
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
  blocMontant = null,
  blocQonto = null,
  children = null,
  // Pose a la fois le numero et l'objet, qui le reprend. Sans elle, le
  // champ se contente de se remplir lui-meme.
  onBonCommande = null,
}) {
  const set = (champ) => (e) => onChange?.(champ, e.target.value)

  // Une seule source pour l'echeance, celle que la base enregistrera. Les
  // deux divergeaient : l'ecran partait de date_emission, le payload de
  // date_envoi, qui ne se saisit plus nulle part.
  const echeance = echeanceFacture({
    date_emission: form.date_emission || today(),
    date_echeance: form.date_echeance,
    delai_paiement: form.delai_paiement,
  })

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        {champType}
        <label className="block">
          <span className="text-[11px] font-medium" style={ETIQUETTE}>
            Bon de commande
          </span>
          <input
            type="text"
            value={form.bon_commande ?? ''}
            onChange={onBonCommande || set('bon_commande')}
            placeholder="Référence du client"
            className="mt-1 w-full rounded-lg px-3 text-sm outline-none"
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
          value={form.objet ?? ''}
          onChange={set('objet')}
          placeholder="Ex : Acompte 30 % – Production vidéo institutionnelle"
          className="mt-1 w-full rounded-lg px-3 text-sm outline-none"
          style={CHAMP}
        />
      </label>

      {/* ── Ce que le client doit payer ─────────────────────────────────── */}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd-sub)' }}
      >
        {blocMontant}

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
                value={form.tva_pct ?? ''}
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

      {/* Le delai, et l'echeance qu'il donne : le nombre qui compte est celui
          que le client lit, pas le nombre de jours. */}
      <label className="block">
        <span className="text-[11px] font-medium" style={ETIQUETTE}>
          Délai de paiement
        </span>
        <div className="mt-1 flex items-center gap-2">
          <div className="relative w-28">
            <input
              type="number"
              value={form.delai_paiement ?? ''}
              onChange={set('delai_paiement')}
              min="0"
              className="w-full rounded-lg pr-10 pl-3 text-sm outline-none"
              style={CHAMP}
            />
            <span
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px]"
              style={ETIQUETTE}
            >
              jours
            </span>
          </div>
          <span className="text-xs" style={ETIQUETTE}>
            {echeance ? `soit le ${fmtDate(echeance)}` : 'pas d’échéance calculée'}
          </span>
        </div>
      </label>

      {blocQonto}

      {children}

      <label className="block">
        <span className="text-[11px] font-medium" style={ETIQUETTE}>
          Notes internes
        </span>
        <textarea
          value={form.notes ?? ''}
          onChange={set('notes')}
          rows={2}
          placeholder="Commentaire, condition particulière…"
          className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none resize-none"
          style={{ ...CHAMP, minHeight: 'auto' }}
        />
      </label>
    </>
  )
}
