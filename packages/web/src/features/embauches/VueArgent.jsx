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
import { ArrowRight, Check, ChevronRight, Loader2, X } from 'lucide-react'
import { fmtEur } from '../../lib/cotisations'
import { ETAPES_ARGENT, etatArgent } from '../../lib/embauches'
import { calculerArgent, grouperParEtape, montantEtape } from './argent'

const jjmm = (iso) => (iso ? iso.split('-').reverse().slice(0, 2).join('/') : '')

/** Une ligne de dossier : la chaîne des étapes, et le montant qui attend. */
function LigneDossier({ dossier, totaux, onOuvrir, onEtape }) {
  const { etape, faites } = etatArgent(dossier)
  const montant = montantEtape(etape, totaux)
  // Le net est estimé tant qu'aucun bulletin n'est saisi, les cotisations
  // tant que le coût Movinmotion ne l'est pas.
  const approx =
    (etape?.montant === 'aVerser' && totaux.netEstime) ||
    (etape?.montant === 'cotisations' && (totaux.netEstime || totaux.coutEstime))

  // Seule la dernière étape faite s'annule : revenir en arrière de trois
  // crans d'un clic serait une fausse manœuvre vite arrivée.
  const derniereFaite = faites.length ? faites[faites.length - 1] : null

  return (
    <div className="px-3 py-2.5" style={{ borderTop: '1px solid var(--brd-sub)' }}>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => onOuvrir?.(dossier)} className="text-left min-w-0 flex-1">
          <span className="block text-sm font-medium truncate" style={{ color: 'var(--txt)' }}>
            {dossier.nom}
          </span>
          <span className="block text-[11px] truncate" style={{ color: 'var(--txt-3)' }}>
            {dossier.client?.nom || 'Suivi interne'}
            {totaux.lignes ? ` · ${totaux.lignes} embauche${totaux.lignes > 1 ? 's' : ''}` : ''}
          </span>
        </button>

        <div className="text-right shrink-0">
          <span className="block text-[10px]" style={{ color: 'var(--txt-3)' }}>
            {etape?.attente}
          </span>
          <span className="block text-sm font-semibold tabular-nums" style={{ color: 'var(--txt)' }}>
            {montant == null ? '—' : fmtEur(montant)}
            {approx && montant != null && <span style={{ color: 'var(--txt-3)' }}> ~</span>}
          </span>
        </div>

        <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--txt-3)' }} />
      </div>

      {/* La chaîne, sur sa propre ligne : chaque étape porte son nom, sinon
          trois dates vertes côte à côte ne disent pas où on en est. */}
      <div className="flex items-center gap-1 flex-wrap mt-2">
        {ETAPES_ARGENT.map((e) => {
          const fait = Boolean(dossier[e.key])
          const courante = etape?.key === e.key

          if (fait) {
            const annulable = derniereFaite === e.key
            return (
              <span
                key={e.key}
                className="pl-1.5 pr-1 py-0.5 rounded text-[10px] font-medium flex items-center gap-1"
                style={{ background: 'rgba(0,200,117,.12)', color: 'var(--green)' }}
              >
                <Check className="w-3 h-3 shrink-0" />
                {e.court}
                <span style={{ opacity: 0.7 }}>{jjmm(dossier[e.key])}</span>
                {annulable && (
                  <button
                    type="button"
                    onClick={() => onEtape?.(dossier, e.key, null)}
                    className="w-3.5 h-3.5 rounded flex items-center justify-center"
                    title={`Annuler « ${e.label} »`}
                    aria-label={`Annuler ${e.label}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            )
          }

          if (courante) {
            return (
              <button
                key={e.key}
                type="button"
                onClick={() => onEtape?.(dossier, e.key, new Date().toISOString().slice(0, 10))}
                className="px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1"
                style={{ background: 'var(--blue-solid)', color: '#fff' }}
                title={`Marquer « ${e.label} » aujourd’hui`}
              >
                {e.action}
                <ArrowRight className="w-3 h-3" />
              </button>
            )
          }

          return (
            <span
              key={e.key}
              className="px-1.5 py-0.5 rounded text-[10px]"
              style={{ background: 'var(--bg-elev)', color: 'var(--txt-3)' }}
            >
              {e.court}
            </span>
          )
        })}
      </div>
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
      <p
        className="text-[11px] px-3 py-2 rounded-xl"
        style={{ background: 'var(--bg-elev)', color: 'var(--txt-3)' }}
      >
        Le circuit, dans l’ordre : la facture part, le client paie, les nets
        partent chez les intermittents, les cotisations sont mises de côté,
        puis les organismes les prélèvent. Le bouton bleu date l’étape
        d’aujourd’hui, et la dernière étape faite s’annule par sa croix.
      </p>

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
