/**
 * LineRow — ligne d'un devis dans le Budget Réel.
 * Affiche : produit + tags (régime/description), le tiers via TiersSelect,
 * fournisseur, prix vendu, coût prévu→réel éditable inline, statut 3 états.
 *
 * Extrait de BudgetReelTab.jsx — chantier refacto.
 */

import { useState, useRef } from 'react'
import { Check, Lock } from 'lucide-react'
import { fmtEur } from '../../../lib/cotisations'
import { RegimeBadge, StatusToggle, CelluleSelection } from './atoms'
import { afficherRegime } from '../../../lib/budgetReelAffichage'
import TiersSelect from './TiersSelect'
import FactureSelect from './FactureSelect'
import { rattachementDeLaLigne } from '../../../lib/rattachementFacture'

export default function LineRow({
  line,
  // TOUTES les lignes du bloc, jamais les seules visibles : un badge de régime
  // qui apparaîtrait en dépliant les lignes sans coût serait pire que pas de
  // badge du tout.
  lignesDuBloc,
  prixVenteHT,
  coutPrevu,
  hasConvenu,
  isIntermittent,
  isHuman,
  entry,
  ecart,
  odd,
  tiers,
  fournisseurs,
  membresProjet,
  otherEmptyInBloc,
  onSave,
  onClear,
  onConfirmAtPrevu,
  onSelectTiers,
  onApplyTiersToBloc,
  // Les factures auxquelles CETTE ligne peut se rattacher, deja filtrees par
  // facturesRattachables : celles de son lot, non annulees.
  facturesDuLot,
  toutesFactures,
  lotDeLaLigne,
  nomDuLot,
  onSelectFacture,
  selectionActive = false,
  selectionnee = false,
  onToggleSelection,
}) {
  const [editing, setEditing] = useState(false)
  const [editVal, setEditVal] = useState('')
  const [hover, setHover] = useState(false)
  const inputRef = useRef(null)

  const coutReel = entry?.montant_ht ?? null
  const valide = entry?.valide ?? false
  const paye = entry?.paye ?? false
  const isEstime = coutReel == null // état #3

  const ecartColor =
    ecart == null
      ? null
      : ecart > 0.005
        ? 'var(--red)'
        : ecart < -0.005
          ? 'var(--green)'
          : 'var(--txt-3)'

  function startEdit() {
    setEditVal(coutReel != null ? String(coutReel) : '')
    setEditing(true)
    setTimeout(() => inputRef.current?.select(), 0)
  }

  function commitEdit() {
    const trimmed = (editVal ?? '').trim()
    if (trimmed === '') {
      // Vidé → efface l'entrée et revient à "estimé" (coût prévu en italique)
      if (entry) onClear?.()
    } else {
      const val = parseFloat(trimmed)
      if (!isNaN(val)) {
        onSave({
          montant_ht: val,
          valide: entry?.valide ?? false,
          paye: entry?.paye ?? false,
          tva_rate: entry?.tva_rate ?? 20,
        })
      }
    }
    setEditing(false)
  }

  const rowBg = isEstime ? 'rgba(255,174,0,.04)' : odd ? 'var(--bg-elev)' : 'var(--bg-surf)'

  return (
    <tr
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: rowBg,
        borderBottom: '1px solid var(--brd-sub)',
        borderLeft: isEstime ? '2px solid rgba(255,174,0,.45)' : '2px solid transparent',
      }}
    >
      <CelluleSelection
        active={selectionActive}
        cochee={selectionnee}
        onBasculer={onToggleSelection}
      />
      {/* Produit + tags (régime + description) sur ligne unique sous le nom */}
      <td className="px-3 py-2">
        <p
          className="font-medium"
          style={{
            color: 'var(--txt)',
            // 160 px était un reste de l'époque où la colonne Produit se calait
            // sur son contenu. Elle a maintenant une largeur garantie et large,
            // donc « Préparation, tourna… » se coupait devant 700 px de vide.
            maxWidth: '100%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {line.produit || '—'}
        </p>
        {(afficherRegime(line, lignesDuBloc) || line.description) && (
          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
            {afficherRegime(line, lignesDuBloc) && <RegimeBadge regime={line.regime} />}
            {line.description && (
              <span
                style={{
                  display: 'inline-block',
                  fontSize: 10,
                  fontWeight: 600,
                  padding: '1px 5px',
                  borderRadius: 4,
                  background: 'var(--bg-elev)',
                  color: 'var(--txt-3)',
                  letterSpacing: '0.03em',
                  // Même raison que le nom du produit juste au-dessus : la
                  // colonne a de la place, la description n'a plus à se couper
                  // à 120 px. Elle garde son ellipse pour les cas longs.
                  maxWidth: 420,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={line.description}
              >
                {line.description}
              </span>
            )}
          </div>
        )}
      </td>

      {/* Tiers : qui est en face de cette ligne */}
      <td className="px-3 py-2">
        <span className="inline-flex items-center gap-1.5 w-full">
          {/* Un seul selecteur pour les deux familles. Avant, une ligne
              humaine affichait un nom fixe et il fallait passer par l'ecran
              Equipe pour le changer. Choisir une PERSONNE suppose une saisie
              existante : voir le journal du chantier, budget_reel.montant_ht
              est NOT NULL DEFAULT 0, et creer la ligne pour y poser un tiers
              la compterait comme saisie. */}
          <TiersSelect
            tiers={tiers}
            regime={line.regime}
            fournisseurs={fournisseurs || []}
            membres={membresProjet || []}
            peutChoisirPersonne={Boolean(entry)}
            otherEmptyInBloc={otherEmptyInBloc}
            onSelect={onSelectTiers}
            onApplyToBloc={onApplyTiersToBloc}
          />
          {isHuman && hasConvenu && (
            <Lock
              className="w-3 h-3 shrink-0"
              style={{ color: 'var(--purple)' }}
              title="Tarif convenu (négocié)"
            />
          )}
        </span>
      </td>

      {/* Facture client. Une ligne sans coût n'a rien à rattacher : le menu
          n'apparaît que sur une ligne saisie, sinon il laisserait croire
          qu'une dépense existe. */}
      <td className="px-3 py-2">
        {entry ? (
          <span className="inline-flex items-center w-full">
            <FactureSelect
              factureId={rattachementDeLaLigne(entry, facturesDuLot).factureId}
              implicite={rattachementDeLaLigne(entry, facturesDuLot).implicite}
              factures={facturesDuLot || []}
              toutesFactures={toutesFactures || []}
              lotDeLaLigne={lotDeLaLigne}
              nomDuLot={nomDuLot}
              canEdit={Boolean(onSelectFacture)}
              onSelect={(id) => onSelectFacture?.(id)}
            />
          </span>
        ) : null}
      </td>

      {/* Vendu HT */}
      <td className="px-3 py-2 text-right tabular-nums">
        <span className="font-semibold" style={{ color: 'var(--blue)' }}>
          {fmtEur(prixVenteHT)}
        </span>
      </td>

      {/* Coût prévu → réel (colonne fusionnée, éditable au clic) */}
      <td
        className="px-3 py-2 text-right tabular-nums"
        onClick={!editing ? startEdit : undefined}
        style={{ cursor: editing ? 'default' : 'text' }}
      >
        {editing ? (
          <span className="inline-flex items-center justify-end gap-1.5">
            <span className="font-semibold" style={{ color: 'var(--amber)' }}>
              {fmtEur(coutPrevu)}
            </span>
            <span style={{ color: 'var(--txt-3)', fontSize: 11 }}>→</span>
            <input
              ref={inputRef}
              type="number"
              value={editVal}
              onChange={(e) => setEditVal(e.target.value)}
              onBlur={commitEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitEdit()
                if (e.key === 'Escape') setEditing(false)
              }}
              style={{
                width: 80,
                textAlign: 'right',
                background: 'var(--bg-elev)',
                border: '1px solid var(--blue)',
                borderRadius: 6,
                color: 'var(--txt)',
                padding: '2px 6px',
                fontSize: 12,
                outline: 'none',
              }}
              placeholder="0.00"
              step="0.01"
            />
          </span>
        ) : coutReel != null ? (
          /* États #1 et #2 — valeur saisie : prévu → réel, écart sur la même
             ligne. Le prévu passe en gris et le réel en blanc : en ambre, le
             prévu était plus visible que la réponse qu'on vient chercher. */
          <span>
            <span className="inline-flex items-baseline justify-end gap-1.5 flex-wrap">
              <span style={{ color: 'var(--txt-3)' }}>{fmtEur(coutPrevu)}</span>
              <span style={{ color: 'var(--txt-3)', fontSize: 11 }}>→</span>
              <span className="font-semibold" style={{ color: 'var(--txt)' }}>
                {fmtEur(coutReel)}
              </span>
            {/* Au-dela de 10 %, le seuil du filtre « ecart > 10 % » : s'il
                prouve qu'on sait quand l'ecart interesse, l'afficher sur
                chaque ligne le reste du temps est du bruit. Un ecart sur un
                cout prevu nul s'affiche toujours : il n'a pas de pourcentage
                et c'est justement ce qui merite l'oeil. */}
              {/* Le pourcentage seul, a cote du reel et non sous lui : la
                  seconde ligne doublait la hauteur d'une ligne sur deux. Les
                  euros exacts restent au survol. */}
              {ecart != null &&
              Math.abs(ecart) > 0.005 &&
              (!coutPrevu || Math.abs(ecart / coutPrevu) >= 0.1) ? (
                <span
                  style={{ fontSize: 11, color: ecartColor }}
                  title={`${ecart > 0 ? '+' : ''}${fmtEur(ecart)} sur un prévu de ${fmtEur(coutPrevu)}`}
                >
                  {coutPrevu
                    ? `${ecart > 0 ? '+' : ''}${((ecart / coutPrevu) * 100).toFixed(0)} %`
                    : `${ecart > 0 ? '+' : ''}${fmtEur(ecart)}`}
                </span>
              ) : null}
            </span>
            {hasConvenu && isIntermittent ? (
              <span style={{ color: 'var(--txt-3)', fontSize: 10, display: 'block' }}>
                brut + charges
              </span>
            ) : null}
          </span>
        ) : (
          /* État #3 — non saisi : prévu en italique + bouton ✓ au survol */
          <span className="inline-flex items-center justify-end gap-1.5" style={{ width: '100%' }}>
            <button
              onClick={(e) => {
                e.stopPropagation()
                onConfirmAtPrevu?.()
              }}
              title="Confirmer ce montant au coût prévu"
              style={{
                opacity: hover ? 1 : 0,
                transition: 'opacity .15s, background .15s',
                width: 20,
                height: 20,
                borderRadius: 5,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(255,174,0,.15)',
                border: '1px solid rgba(255,174,0,.5)',
                color: 'var(--amber)',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,174,0,.3)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(255,174,0,.15)')}
            >
              <Check className="w-3 h-3" />
            </button>
            <span>
              <span
                className="font-semibold"
                style={{ color: 'var(--amber)', opacity: 0.65, fontStyle: 'italic' }}
              >
                {fmtEur(coutPrevu)}
              </span>
              <span
                style={{
                  fontSize: 10,
                  color: 'var(--txt-3)',
                  opacity: 0.55,
                  display: 'block',
                  fontStyle: 'italic',
                }}
              >
                estimé
              </span>
            </span>
          </span>
        )}
      </td>

      {/* Statut — 3 états : estimé / validé / payé */}
      <td className="px-2 py-2 text-center">
        <StatusToggle
          isEstime={isEstime}
          valide={valide}
          paye={paye}
          onConfirmAtPrevu={onConfirmAtPrevu}
          onTogglePaye={() =>
            onSave({
              paye: !paye,
              montant_ht: entry?.montant_ht ?? 0,
              valide: entry?.valide ?? false,
              tva_rate: entry?.tva_rate ?? 20,
            })
          }
        />
      </td>
    </tr>
  )
}
