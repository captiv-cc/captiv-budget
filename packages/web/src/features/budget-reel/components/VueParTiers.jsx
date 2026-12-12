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

import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { fmtEur } from '../../../lib/cotisations'
import { grouperParTiers } from '../grouperParTiers'

// Les trois etats du cycle fournisseur, dans l'ordre ou ils s'enchainent.
// Cliquer passe au suivant : c'est le moins de mouvements possible pour une
// information qui n'avance que dans un sens.
const CYCLE_FACTURE = ['attendue', 'recue', 'payee']
const LIBELLE_FACTURE = { attendue: 'Attendue', recue: 'Reçue', payee: 'Payée' }
const COULEUR_FACTURE = {
  attendue: 'var(--txt-3)',
  recue: 'var(--amber)',
  payee: 'var(--green)',
}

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
  onSetLigne,
}) {
  const [ouvert, setOuvert] = useState(null)
  // Regroupait toutes les lignes du projet a chaque rendu, y compris quand le
  // rendu venait d'un etat qui ne les concerne pas.
  const groupes = useMemo(() => grouperParTiers(lignes, contexteTiers), [lignes, contexteTiers])

  if (groupes.length === 0) {
    return (
      <p className="px-4 py-3 text-xs" style={{ color: 'var(--txt-3)' }}>
        Aucune dépense enregistrée.
      </p>
    )
  }

  const total = groupes.reduce((s, g) => s + g.total, 0)
  const paye = groupes.reduce((s, g) => s + g.paye, 0)
  const resteDu = groupes.reduce((s, g) => s + g.reste, 0)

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
          Payé <span style={{ color: 'var(--green)' }}>{fmtEur(paye)}</span> · Reste dû{' '}
          <span style={{ color: resteDu > 0 ? 'var(--amber)' : 'var(--green)' }}>
            {fmtEur(resteDu)}
          </span>
        </span>
      </div>

      <table className="w-full text-xs">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--brd)' }}>
            <Th left>Tiers</Th>
            <Th right>Prévu</Th>
            <Th right>Facturé</Th>
            <Th right>Écart</Th>
            <Th right>Reste dû</Th>
            <Th>TVA</Th>
            <Th>Facture reçue</Th>
          </tr>
        </thead>
        <tbody>
          {groupes.map((g) => {
            const estOuvert = ouvert === g.cle
            return (
              <GroupeLignes
                key={g.cle}
                groupe={g}
                estOuvert={estOuvert}
                canEdit={canEdit}
                onBasculer={() => setOuvert(estOuvert ? null : g.cle)}
                onSetGroupe={onSetGroupe}
                onSetLigne={onSetLigne}
              />
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function GroupeLignes({ groupe: g, estOuvert, canEdit, onBasculer, onSetGroupe, onSetLigne }) {
  const [champ, setChamp] = useState(null) // 'facture' | 'tva' | null
  const [val, setVal] = useState('')
  // La ligne dont le montant est en cours de saisie, et sa valeur. Le total du
  // tiers reste modifiable au-dessus, mais il se répartit au prorata ; ici on
  // pose un montant sur UNE ligne, pour le cas où une seule a été négociée.
  const [ligneEnSaisie, setLigneEnSaisie] = useState(null)
  const [valLigne, setValLigne] = useState('')

  function validerLigne(ligne) {
    setLigneEnSaisie(null)
    const n = Number(String(valLigne).replace(',', '.'))
    if (!Number.isFinite(n)) return
    onSetLigne?.(ligne, n)
  }

  const tvaDuGroupe = tauxCommun(g.lignes)

  function valider() {
    const cible = champ
    setChamp(null)
    const n = Number(String(val).replace(',', '.'))
    if (!Number.isFinite(n)) return
    if (cible === 'tva') {
      onSetGroupe?.(g.lignes, { tva_rate: n }, `Appliquer ${n} % de TVA`)
    } else {
      onSetGroupe?.(g.lignes, null, null, n)
    }
  }

  function ouvrir(cible, valeur) {
    if (!canEdit) return
    setVal(String(valeur ?? ''))
    setChamp(cible)
  }

  const suivant = CYCLE_FACTURE[(CYCLE_FACTURE.indexOf(g.statutFacture || 'attendue') + 1) % 3]
  const statut = g.statutFacture || 'attendue'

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
            <span className="shrink-0" style={{ fontSize: 10, color: 'var(--txt-3)' }}>
              {g.lignes.length} ligne{g.lignes.length > 1 ? 's' : ''}
            </span>
          </button>
        </td>

        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--txt-3)' }}>
          {fmtEur(g.prevu)}
        </td>

        {/* Facturé : cliquable, réparti au prorata sur les lignes du tiers. */}
        <td
          className="px-3 py-2 text-right tabular-nums font-semibold"
          onClick={champ !== 'facture' ? () => ouvrir('facture', g.facture) : undefined}
          style={{ cursor: canEdit && champ !== 'facture' ? 'text' : 'default' }}
        >
          {champ === 'facture' ? (
            <Saisie val={val} setVal={setVal} valider={valider} annuler={() => setChamp(null)} />
          ) : (
            fmtEur(g.facture)
          )}
        </td>

        <td
          className="px-3 py-2 text-right tabular-nums"
          style={{ color: couleurEcart(g.ecart) }}
        >
          {g.ecart > 0 ? '+' : ''}
          {fmtEur(g.ecart)}
        </td>

        <td
          className="px-3 py-2 text-right tabular-nums"
          style={{ color: g.reste > 0 ? 'var(--amber)' : 'var(--txt-3)' }}
        >
          {fmtEur(g.reste)}
          {/* L'interne ne sort pas de la société : il n'est dû à personne, et
              l'ajouter au reste fabriquerait une dette imaginaire. */}
          {g.interne > 0 && (
            <span style={{ fontSize: 10, color: 'var(--txt-3)', display: 'block' }}>
              dont {fmtEur(g.interne)} interne, non dû
            </span>
          )}
        </td>

        {/* La TVA, que la suppression du récap avait rendue non modifiable. */}
        <td
          className="px-3 py-2 text-center tabular-nums"
          onClick={champ !== 'tva' ? () => ouvrir('tva', tvaDuGroupe ?? '') : undefined}
          style={{ cursor: canEdit && champ !== 'tva' ? 'text' : 'default', color: 'var(--txt-3)' }}
        >
          {champ === 'tva' ? (
            <Saisie val={val} setVal={setVal} valider={valider} annuler={() => setChamp(null)} />
          ) : tvaDuGroupe === null ? (
            'mixte'
          ) : tvaDuGroupe === 0 ? (
            // 0 veut dire « personne ne l'a posee », et c'est ce qui explique
            // un « recuperable 0,00 € » en en-tete. L'afficher « 0 % » laissait
            // croire a un taux choisi.
            <span title="Aucun taux posé : clic pour en poser un">non posée</span>
          ) : (
            `${tvaDuGroupe} %`
          )}
        </td>

        {/* L'état de la facture fournisseur. Un clic avance d'un cran : cette
            information ne recule pas, et c'est le moins de mouvements. */}
        <td className="px-3 py-2 text-center">
          {/* Pas de bouton quand aucune ligne du groupe n'est saisie : il n'y
              a pas encore de facture a suivre, et un controle qui ne peut
              rien faire vaut moins qu'un tiret. */}
          {g.statutFacture === null ? (
            <span style={{ color: 'var(--txt-3)', fontSize: 10 }}>pas de saisie</span>
          ) : (
          <button
            onClick={
              canEdit
                ? () =>
                    onSetGroupe?.(
                      g.lignes,
                      {
                        facture_fournisseur_statut: suivant,
                        ...(suivant === 'payee' ? { paye: true } : {}),
                        ...(statut === 'payee' ? { paye: false } : {}),
                      },
                      `Passer la facture de ${g.nom} à « ${LIBELLE_FACTURE[suivant]} »`,
                    )
                : undefined
            }
            disabled={!canEdit}
            title={canEdit ? `Passer à « ${LIBELLE_FACTURE[suivant]} »` : undefined}
            className="px-2 py-0.5 rounded-md font-semibold"
            style={{
              fontSize: 10,
              border: `1px solid ${COULEUR_FACTURE[statut]}`,
              color: COULEUR_FACTURE[statut],
              background: 'transparent',
              cursor: canEdit ? 'pointer' : 'default',
            }}
          >
            {LIBELLE_FACTURE[statut]}
          </button>
          )}
        </td>
      </tr>

      {estOuvert &&
        g.lignes.map((l) => (
          <tr key={l.id} style={{ borderBottom: '1px solid var(--brd)' }}>
            <td className="px-3 py-1.5 pl-9" style={{ color: 'var(--txt-2)' }}>
              {l.description || l.produit || 'Sans libellé'}
              {l.bloc_name && (
                <span style={{ fontSize: 10, color: 'var(--txt-3)' }}> · {l.bloc_name}</span>
              )}
              {l.lot_titre && (
                <span style={{ fontSize: 10, color: 'var(--txt-3)' }}> · {l.lot_titre}</span>
              )}
            </td>
            <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--txt-3)' }}>
              {fmtEur(Number(l.prevu) || 0)}
            </td>
            <td
              className="px-3 py-1.5 text-right tabular-nums"
              style={{
                color: 'var(--txt-2)',
                cursor: canEdit && ligneEnSaisie !== l.id ? 'text' : 'default',
              }}
              title={canEdit ? 'Cliquer pour poser le coût réel de cette ligne' : undefined}
              onClick={
                canEdit && ligneEnSaisie !== l.id
                  ? () => {
                      // Une ligne estimée part de son prévu : c'est le montant
                      // qu'on vient corriger, pas zéro.
                      setValLigne(String(l.estime ? Number(l.prevu) || 0 : Number(l.montant_ht) || 0))
                      setLigneEnSaisie(l.id)
                    }
                  : undefined
              }
            >
              {ligneEnSaisie === l.id ? (
                <Saisie
                  val={valLigne}
                  setVal={setValLigne}
                  valider={() => validerLigne(l)}
                  annuler={() => setLigneEnSaisie(null)}
                />
              ) : l.estime ? (
                <span style={{ fontSize: 10, color: 'var(--txt-3)' }}>estimé</span>
              ) : (
                fmtEur(Number(l.montant_ht) || 0)
              )}
            </td>
            <td colSpan={4} />
          </tr>
        ))}
    </>
  )
}

/** Un champ de saisie inline, le meme pour le facture et pour la TVA. */
function Saisie({ val, setVal, valider, annuler }) {
  return (
    <input
      autoFocus
      // Le champ s'ouvre sur un montant deja pose : sans selection, il fallait
      // l'effacer a la main avant de taper le nouveau, et taper par-dessus
      // donnait « 500380 ». La valeur part selectionnee, donc la frappe la
      // remplace.
      onFocus={(e) => e.target.select()}
      value={val}
      onChange={(e) => setVal(e.target.value)}
      onBlur={valider}
      onKeyDown={(e) => {
        if (e.key === 'Enter') valider()
        if (e.key === 'Escape') annuler()
      }}
      className="w-20 px-1 text-right tabular-nums rounded"
      style={{
        background: 'var(--bg-el)',
        border: '1px solid var(--brd)',
        color: 'var(--txt)',
        fontSize: 12,
      }}
    />
  )
}

/** Le taux du groupe, ou null si ses lignes n'ont pas le meme. */
function tauxCommun(lignes) {
  const taux = [...new Set((lignes || []).map((l) => Number(l?.tva_rate) || 0))]
  return taux.length === 1 ? taux[0] : null
}

function couleurEcart(ecart) {
  if (ecart > 0.005) return 'var(--red)'
  if (ecart < -0.005) return 'var(--green)'
  return 'var(--txt-3)'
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
