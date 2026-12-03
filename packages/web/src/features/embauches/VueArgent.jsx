// ════════════════════════════════════════════════════════════════════════════
// VueArgent — ce qu'il reste à encaisser, à verser, à provisionner
// ════════════════════════════════════════════════════════════════════════════
//
// Le circuit réel, par dossier : la facture part, le client paie, les nets
// sont versés aux intermittents, les cotisations sont mises de côté en
// attendant que les organismes les prélèvent.
//
// Les dossiers sont groupés par étape qui attend, et le montant affiché est
// celui de cette étape : la facture quand il faut encaisser, le net quand il
// faut verser, les cotisations quand il faut provisionner. Un seul chiffre à
// la fois, celui qui sert au geste suivant.
//
// Le net et les cotisations sont marqués d'un tilde tant que le bulletin et
// le coût Movinmotion ne sont pas saisis : une estimation prise pour un
// relevé ferait un virement faux.
// ════════════════════════════════════════════════════════════════════════════

import { useMemo } from 'react'
import { Check, ChevronRight, Loader2 } from 'lucide-react'
import { fmtEur } from '../../lib/cotisations'
import { ETAPES_ARGENT, etatArgent } from '../../lib/embauches'
import { calculerArgent, grouperParEtape, montantEtape } from './argent'

const jjmm = (iso) => (iso ? iso.split('-').reverse().slice(0, 2).join('/') : '')

/** Une ligne de dossier : la chaîne des étapes, et le montant qui attend. */
function LigneDossier({ dossier, totaux, onOuvrir, onEtape }) {
  const { etape } = etatArgent(dossier)
  const montant = montantEtape(etape, totaux)
  // Le net est estimé tant qu'aucun bulletin n'est saisi, les cotisations
  // tant que le coût Movinmotion ne l'est pas.
  const approx =
    (etape?.montant === 'aVerser' && totaux.netEstime) ||
    (etape?.montant === 'cotisations' && (totaux.netEstime || totaux.coutEstime))

  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5"
      style={{ borderTop: '1px solid var(--brd-sub)' }}
    >
      <button
        type="button"
        onClick={() => onOuvrir?.(dossier)}
        className="text-left min-w-0 flex-1"
      >
        <span className="block text-sm font-medium truncate" style={{ color: 'var(--txt)' }}>
          {dossier.nom}
        </span>
        <span className="block text-[11px] truncate" style={{ color: 'var(--txt-3)' }}>
          {dossier.client?.nom || 'Suivi interne'}
          {totaux.lignes ? ` · ${totaux.lignes} embauche${totaux.lignes > 1 ? 's' : ''}` : ''}
        </span>
      </button>

      {/* La chaîne : fait (cliquable pour défaire), à faire, puis le reste */}
      <div className="flex items-center gap-1 flex-wrap">
        {ETAPES_ARGENT.map((e) => {
          const fait = Boolean(dossier[e.key])
          const courante = etape?.key === e.key
          if (fait) {
            return (
              <button
                key={e.key}
                type="button"
                onClick={() => onEtape?.(dossier, e.key, null)}
                className="px-1.5 py-0.5 rounded text-[10px] font-medium flex items-center gap-1"
                style={{ background: 'rgba(0,200,117,.12)', color: 'var(--green)' }}
                title={`${e.label} le ${jjmm(dossier[e.key])}. Cliquer pour défaire.`}
              >
                <Check className="w-3 h-3" />
                {jjmm(dossier[e.key])}
              </button>
            )
          }
          if (courante) {
            return (
              <button
                key={e.key}
                type="button"
                onClick={() => onEtape?.(dossier, e.key, new Date().toISOString().slice(0, 10))}
                className="px-2 py-0.5 rounded text-[10px] font-semibold"
                style={{ background: 'var(--blue)', color: '#fff' }}
                title={`Marquer « ${e.label} » aujourd’hui`}
              >
                {e.label}
              </button>
            )
          }
          return (
            <span
              key={e.key}
              className="px-1.5 py-0.5 rounded text-[10px]"
              style={{ background: 'var(--bg-elev)', color: 'var(--txt-3)' }}
            >
              {e.label}
            </span>
          )
        })}
      </div>

      <div className="text-right tabular-nums" style={{ minWidth: 92 }}>
        <span className="text-sm font-semibold" style={{ color: 'var(--txt)' }}>
          {montant == null ? '—' : fmtEur(montant)}
          {approx && montant != null && (
            <span style={{ color: 'var(--txt-3)' }}> ~</span>
          )}
        </span>
      </div>

      <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--txt-3)' }} />
    </div>
  )
}

export default function VueArgent({
  donnees,
  chargement,
  paramsParConvention,
  onOuvrirDossier,
  onEtape,
}) {
  const parEtape = useMemo(
    () => grouperParEtape(calculerArgent(donnees, paramsParConvention)),
    [donnees, paramsParConvention],
  )

  if (chargement) {
    return (
      <div className="py-12 flex justify-center">
        <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--txt-3)' }} />
      </div>
    )
  }

  if (parEtape.length === 0) {
    return (
      <div
        className="rounded-xl py-12 text-center"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
      >
        <p className="text-sm" style={{ color: 'var(--txt-3)' }}>
          Rien en attente : tout est facturé, encaissé, versé et provisionné.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {parEtape.map(({ etape, lignes, total }) => (
        <div
          key={etape.key}
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
        >
          <div className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="text-xs font-semibold" style={{ color: 'var(--txt)' }}>
              {etape.attente}
              <span className="font-normal ml-1.5" style={{ color: 'var(--txt-3)' }}>
                {lignes.length} dossier{lignes.length > 1 ? 's' : ''}
              </span>
            </span>
            <span className="text-sm font-bold tabular-nums" style={{ color: 'var(--txt)' }}>
              {total == null ? '—' : fmtEur(total)}
            </span>
          </div>
          {lignes.map(({ dossier, totaux }) => (
            <LigneDossier
              key={dossier.id}
              dossier={dossier}
              totaux={totaux}
              onOuvrir={onOuvrirDossier}
              onEtape={onEtape}
            />
          ))}
        </div>
      ))}

      <p className="text-[11px] px-1" style={{ color: 'var(--txt-3)' }}>
        Un tilde signale une estimation : le net vient du bulletin et les
        cotisations du coût Movinmotion, saisis dans la fiche d’embauche.
      </p>
    </div>
  )
}
