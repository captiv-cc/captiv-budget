// ════════════════════════════════════════════════════════════════════════════
// ATraiter — ce qui bloque, tous dossiers confondus
// ════════════════════════════════════════════════════════════════════════════
//
// La vue mensuelle rendait un tableur par dossier : la même chose que le
// récap d'un dossier, en moins complet, puisque seules les lignes ayant un
// jour dans le mois y apparaissaient. Elle répond maintenant à la question
// qu'on vient réellement lui poser : qu'est-ce qui attend quelque chose de
// moi ?
//
// Un compteur qu'on ne peut pas suivre ne sert à rien : chaque pastille
// déplie la liste des lignes concernées, et chaque ligne ouvre son dossier.
// ════════════════════════════════════════════════════════════════════════════

import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { infosManquantes, nomEmbauche } from '../../lib/embauches'

const GROUPES = [
  {
    key: 'infos',
    label: 'Infos manquantes',
    couleur: 'var(--amber)',
    test: ({ embauche }) => infosManquantes(embauche).length > 0,
    detail: ({ embauche }) => infosManquantes(embauche).join(', '),
  },
  {
    key: 'contrat',
    label: 'Contrats à faire',
    couleur: 'var(--blue)',
    test: ({ embauche }) => !embauche.contrat_fait,
    detail: () => 'contrat à rédiger',
  },
  {
    key: 'signature',
    label: 'À faire signer',
    couleur: 'var(--blue)',
    test: ({ embauche }) => embauche.contrat_fait && !embauche.contrat_signe,
    detail: () => 'en attente de signature',
  },
  {
    key: 'jours',
    label: 'Sans jours',
    couleur: 'var(--red)',
    // Une ligne sans jour ne paie rien : c'est un oubli, pas un choix.
    test: ({ calc }) => calc.totalJours === 0,
    detail: () => 'aucun jour travaillé saisi',
  },
]

export default function ATraiter({ lignes = [], onOuvrirDossier }) {
  const [ouvert, setOuvert] = useState(null)

  const groupes = useMemo(
    () =>
      GROUPES.map((g) => ({ ...g, lignes: lignes.filter(g.test) })).filter(
        (g) => g.lignes.length > 0,
      ),
    [lignes],
  )

  if (groupes.length === 0) {
    return (
      <div
        className="rounded-xl px-4 py-3"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
      >
        <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
          Rien à traiter : contrats signés, infos complètes, jours saisis.
        </p>
      </div>
    )
  }

  const actif = groupes.find((g) => g.key === ouvert)

  return (
    <div
      className="rounded-xl"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <div className="flex flex-wrap items-center gap-1.5 p-3">
        <span className="text-[10px] uppercase tracking-wide mr-1" style={{ color: 'var(--txt-3)' }}>
          À traiter
        </span>
        {groupes.map((g) => {
          const on = ouvert === g.key
          return (
            <button
              key={g.key}
              type="button"
              onClick={() => setOuvert(on ? null : g.key)}
              className="px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1.5"
              style={{
                background: on ? 'var(--bg-elev)' : 'transparent',
                border: `1px solid ${on ? 'var(--brd)' : 'var(--brd-sub)'}`,
                color: 'var(--txt-2)',
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ background: g.couleur }}
                aria-hidden
              />
              {g.label}
              <span className="tabular-nums font-semibold">{g.lignes.length}</span>
            </button>
          )
        })}
      </div>

      {actif && (
        <ul style={{ borderTop: '1px solid var(--brd-sub)' }}>
          {actif.lignes.map(({ embauche, dossier, detail }) => (
            <li key={embauche.id} style={{ borderTop: '1px solid var(--brd-sub)' }}>
              <button
                type="button"
                onClick={() => onOuvrirDossier?.(dossier)}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left"
              >
                <span className="text-xs truncate" style={{ color: 'var(--txt)' }}>
                  {nomEmbauche(embauche)}
                </span>
                <span className="text-[11px] truncate" style={{ color: 'var(--txt-3)' }}>
                  {actif.detail({ embauche, dossier, detail })}
                </span>
                <span
                  className="text-[11px] ml-auto shrink-0 truncate max-w-[40%]"
                  style={{ color: 'var(--txt-3)' }}
                >
                  {dossier?.nom}
                </span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--txt-3)' }} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
