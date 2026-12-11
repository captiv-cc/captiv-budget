/**
 * VueParTiers — qui j'ai paye, et combien je lui dois.
 *
 * Le reste de l'ecran est organise par bloc de devis, ce qui repond a « est-ce
 * que je tiens mon previsionnel ». Cette vue repond a l'autre question. Une
 * societe facture cinq lignes en une fois, une personne facture sa
 * pre-production, son tournage, une optique et ses peages d'un coup.
 *
 * Elle remplace RecapPaiements, qui tenait deux listes separees, personnes et
 * fournisseurs, et sautait toute ligne sans fournisseur : 30,00 € manquaient
 * entre l'en-tete et le recap, sur le meme ecran. Ici, aucune ligne ne se
 * perd, et le total de la vue egale toujours la somme des montants.
 */

import { useState } from 'react'
import { ChevronRight, Check } from 'lucide-react'
import { fmtEur } from '../../../lib/cotisations'
import { grouperParTiers } from '../grouperParTiers'

const LIBELLE_NATURE = {
  societe: 'Société',
  personne: 'Personne',
  intermittent: 'Intermittent',
  sans_tiers: 'Sans tiers',
}

export default function VueParTiers({
  lignes,
  contexteTiers,
  canEdit = false,
  onSetGroupe,
  onSetTotalGroupe,
}) {
  const [ouvert, setOuvert] = useState(null)
  const groupes = grouperParTiers(lignes, contexteTiers)

  if (groupes.length === 0) {
    return (
      <p className="px-4 py-3 text-xs" style={{ color: 'var(--txt-3)' }}>
        Aucune dépense enregistrée.
      </p>
    )
  }

  const total = groupes.reduce((s, g) => s + g.total, 0)
  const paye = groupes.reduce((s, g) => s + g.paye, 0)

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <div
        className="flex items-baseline gap-3 px-4 py-2"
        style={{ borderBottom: '1px solid var(--brd)' }}
      >
        <span
          className="font-bold uppercase tracking-widest"
          style={{ fontSize: 10, color: 'var(--txt-3)' }}
        >
          Par tiers
        </span>
        <span style={{ fontSize: 11, color: 'var(--txt-3)' }}>
          {groupes.length} tiers · {fmtEur(total)} au total
        </span>
        <span className="ml-auto tabular-nums" style={{ fontSize: 11, color: 'var(--txt-3)' }}>
          Payé <span style={{ color: 'var(--green)' }}>{fmtEur(paye)}</span> · Reste{' '}
          <span style={{ color: total - paye > 0 ? 'var(--amber)' : 'var(--green)' }}>
            {fmtEur(total - paye)}
          </span>
        </span>
      </div>

      <table className="w-full text-xs">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--brd)' }}>
            <Th left>Tiers</Th>
            <Th>Lignes</Th>
            <Th right>Total HT</Th>
            <Th right>Payé</Th>
            <Th right>Reste</Th>
            <Th>Statut</Th>
          </tr>
        </thead>
        <tbody>
          {groupes.map((g) => {
            const estOuvert = ouvert === g.cle
            const toutPaye = g.reste === 0 && g.total !== 0
            return (
              <GroupeLignes
                key={g.cle}
                groupe={g}
                estOuvert={estOuvert}
                toutPaye={toutPaye}
                canEdit={canEdit}
                onBasculer={() => setOuvert(estOuvert ? null : g.cle)}
                onSetGroupe={onSetGroupe}
                onSetTotalGroupe={onSetTotalGroupe}
              />
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function GroupeLignes({
  groupe: g,
  estOuvert,
  toutPaye,
  canEdit,
  onBasculer,
  onSetGroupe,
  onSetTotalGroupe,
}) {
  const [edit, setEdit] = useState(false)
  const [val, setVal] = useState('')

  function valider() {
    setEdit(false)
    const n = Number(String(val).replace(',', '.'))
    if (!Number.isFinite(n)) return
    onSetTotalGroupe?.(g.lignes, n)
  }

  return (
    <>
      <tr style={{ borderBottom: '1px solid var(--brd)' }}>
        <td className="px-3 py-2">
          <button
            onClick={onBasculer}
            className="inline-flex items-center gap-1.5 text-left"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--txt)' }}
          >
            <ChevronRight
              className="w-3 h-3 shrink-0"
              style={{
                transform: estOuvert ? 'rotate(90deg)' : 'none',
                transition: 'transform .12s',
                color: 'var(--txt-3)',
              }}
            />
            <span className="font-medium">{g.nom}</span>
            <span
              className="uppercase tracking-wide shrink-0"
              style={{ fontSize: 10, color: 'var(--txt-3)' }}
            >
              {LIBELLE_NATURE[g.nature] || g.nature}
            </span>
          </button>
        </td>
        <td className="px-3 py-2 text-center tabular-nums" style={{ color: 'var(--txt-3)' }}>
          {g.lignes.length}
        </td>
        <td
          className="px-3 py-2 text-right tabular-nums font-semibold"
          onClick={
            canEdit && !edit
              ? () => {
                  setVal(String(g.total))
                  setEdit(true)
                }
              : undefined
          }
          style={{ cursor: canEdit && !edit ? 'text' : 'default' }}
        >
          {edit ? (
            <input
              autoFocus
              value={val}
              onChange={(e) => setVal(e.target.value)}
              onBlur={valider}
              onKeyDown={(e) => {
                if (e.key === 'Enter') valider()
                if (e.key === 'Escape') setEdit(false)
              }}
              className="w-20 px-1 text-right tabular-nums rounded"
              style={{
                background: 'var(--bg-el)',
                border: '1px solid var(--brd)',
                color: 'var(--txt)',
                fontSize: 12,
              }}
            />
          ) : (
            fmtEur(g.total)
          )}
        </td>
        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--green)' }}>
          {fmtEur(g.paye)}
        </td>
        <td
          className="px-3 py-2 text-right tabular-nums"
          style={{ color: g.reste > 0 ? 'var(--amber)' : 'var(--txt-3)' }}
        >
          {fmtEur(g.reste)}
        </td>
        <td className="px-3 py-2 text-center">
          <button
            onClick={canEdit ? () => onSetGroupe?.(g.lignes, { paye: !toutPaye }) : undefined}
            disabled={!canEdit}
            title={toutPaye ? 'Tout remettre à payer' : 'Tout marquer payé'}
            className="inline-flex items-center justify-center rounded-full"
            style={{
              width: 20,
              height: 20,
              border: `1px solid ${toutPaye ? 'var(--green)' : 'var(--brd)'}`,
              background: toutPaye ? 'var(--green)' : 'transparent',
              cursor: canEdit ? 'pointer' : 'default',
            }}
          >
            {toutPaye && <Check className="w-3 h-3" style={{ color: 'var(--bg)' }} />}
          </button>
        </td>
      </tr>

      {estOuvert &&
        g.lignes.map((l) => (
          <tr key={l.id} style={{ borderBottom: '1px solid var(--brd)' }}>
            <td className="px-3 py-1.5 pl-9" style={{ color: 'var(--txt-2)' }}>
              {l.description || l.produit || 'Sans libellé'}
              {l.estime && <span style={{ fontSize: 10, color: 'var(--txt-3)' }}> · estimé</span>}
            </td>
            <td className="px-3 py-1.5 text-center" style={{ fontSize: 10, color: 'var(--txt-3)' }}>
              {l.bloc_name || ''}
            </td>
            <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--txt-2)' }}>
              {fmtEur(Number(l.montant_ht) || 0)}
            </td>
            <td colSpan={2} />
            <td className="px-3 py-1.5 text-center" style={{ fontSize: 10, color: 'var(--txt-3)' }}>
              {l.paye ? 'Payé' : 'À payer'}
            </td>
          </tr>
        ))}
    </>
  )
}

function Th({ children, left, right }) {
  return (
    <th
      className="px-3 py-1.5 font-bold uppercase tracking-widest"
      style={{
        fontSize: 10,
        color: 'var(--txt-3)',
        textAlign: left ? 'left' : right ? 'right' : 'center',
      }}
    >
      {children}
    </th>
  )
}
