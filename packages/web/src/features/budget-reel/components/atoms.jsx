/**
 * Atomes UI du Budget Réel — Th, Checkbox, InlineInput, InlineNumberInput,
 * BlocTotal, StatusToggle, RegimeBadge.
 *
 * Extraits de BudgetReelTab.jsx — chantier refacto.
 */

import { useState, useEffect } from 'react'
import { Check } from 'lucide-react'

export function BlocTotal({ label, value, color = 'default' }) {
  const C = {
    blue: 'var(--blue)',
    amber: 'var(--amber)',
    green: 'var(--green)',
    red: 'var(--red)',
    default: 'var(--txt)',
  }
  return (
    <span>
      <span style={{ color: 'var(--txt-3)' }}>{label} </span>
      <span className="font-bold tabular-nums" style={{ color: C[color] || C.default }}>
        {value}
      </span>
    </span>
  )
}

// ─── StatusToggle — 3 états : estimé / validé / payé ───────────────────────
// Estimé  → cercle vide ambre (clic = confirmer au prévu, déclenche valide auto)
// Validé  → cercle plein bleu  (clic = marquer payé)
// Payé    → cercle plein vert  (clic = annuler payé → retour à validé)
export function StatusToggle({ isEstime, _valide, paye, onConfirmAtPrevu, onTogglePaye }) {
  let _state, color, title, fill, Icon, onClick
  if (paye) {
    _state = 'paye'
    color = 'var(--green)'
    fill = true
    Icon = Check
    title = 'Payé · clic pour annuler le paiement'
    onClick = onTogglePaye
  } else if (isEstime) {
    _state = 'estime'
    color = 'var(--amber)'
    fill = false
    Icon = null
    title = 'Estimé · clic pour confirmer le coût au prévu'
    onClick = onConfirmAtPrevu
  } else {
    // Saisi (auto-validé) mais non payé : l'état d'arrivée de la saisie, donc
    // le plus fréquent. En bleu vif, vingt-quatre pastilles saturées tiraient
    // l'œil sur la colonne la moins utile de la page. Elle reste cliquable et
    // garde son infobulle ; ce qui reste à faire est dit ailleurs, par « Reste
    // à régler » dans la barre d'engagement.
    //
    // L'ambre de « estimé » et le vert de « payé » ne bougent pas : l'un
    // signale un coût qui manque, l'autre une bonne nouvelle. Ni l'un ni
    // l'autre n'est l'état par défaut.
    _state = 'valide'
    color = 'var(--txt-3)'
    fill = false
    Icon = Check
    title = 'Validé · clic pour marquer payé'
    onClick = onTogglePaye
  }

  return (
    <button
      onClick={
        onClick
          ? (e) => {
              e.stopPropagation()
              onClick()
            }
          : undefined
      }
      title={title}
      disabled={!onClick}
      className="w-4 h-4 rounded-full flex items-center justify-center transition-all mx-auto"
      style={{
        background: fill ? color : 'transparent',
        border: `1.5px solid ${color}`,
        cursor: onClick ? 'pointer' : 'default',
      }}
    >
      {Icon && <Icon className="w-2.5 h-2.5" style={{ color: fill ? 'white' : color }} />}
    </button>
  )
}

export function Checkbox({ checked, onChange, color = 'blue' }) {
  const C = { blue: 'var(--blue)', green: 'var(--green)' }
  const c = C[color] || C.blue
  return (
    <button
      onClick={() => onChange(!checked)}
      className="w-4 h-4 rounded flex items-center justify-center transition-all mx-auto"
      style={{
        background: checked ? c : 'transparent',
        border: `1.5px solid ${checked ? c : 'var(--brd)'}`,
      }}
    >
      {checked && <Check className="w-2.5 h-2.5" style={{ color: 'white' }} />}
    </button>
  )
}

/**
 * Les largeurs des colonnes d'un bloc de budget réel.
 *
 * Chaque bloc est un `<table>` autonome dans sa carte. En `table-layout: auto`,
 * chacun calait ses colonnes sur SON propre contenu : « Vendu HT » tombait à
 * un endroit dans Équipe technique et à un autre dans Matériel image, et l'œil
 * ne pouvait plus descendre une colonne d'un bloc à l'autre. Tant que les blocs
 * étaient des cartes bordées, le décalage se lisait comme une séparation ; une
 * fois les bordures retirées, il saute aux yeux.
 *
 * Les mêmes largeurs sur tous les tableaux, en `fixed`, les alignent. Produit
 * n'a pas de largeur : en `fixed`, la colonne sans largeur prend le reste.
 */
export const COLONNES_BLOC = [
  { cle: 'produit', label: 'Produit', align: 'left' },
  { cle: 'tiers', label: 'Tiers', align: 'left', width: 170 },
  { cle: 'facture', label: 'Facture client', align: 'left', width: 150 },
  { cle: 'vendu', label: 'Vendu HT', align: 'right', width: 110 },
  { cle: 'cout', label: 'Coût prévu → réel', align: 'right', width: 215 },
  { cle: 'statut', label: 'Statut', align: 'center', width: 56 },
]

/** Posé sur chaque `<table>` d'un bloc, pour que `fixed` ait de quoi répartir. */
/**
 * Les colonnes d'un bloc, avec ou sans celle des cases a cocher.
 *
 * Conditionnelle, et pas toujours presente : sur un budget verrouille il n'y
 * a rien a cocher, et une colonne vide de 32 px prendrait de la place a un
 * tableau qui en manque deja. Le libelle est vide parce que la case qui coche
 * tout le bloc vit dans l'en-tete du bloc, pas dans celui du tableau.
 */
export function colonnesBloc(avecSelection) {
  if (!avecSelection) return COLONNES_BLOC
  return [{ cle: 'selection', label: '', align: 'center', width: 32 }, ...COLONNES_BLOC]
}

/** Le style du tableau, dont la largeur minimale suit la colonne de cases. */
export function styleTableBloc(avecSelection) {
  return {
    ...STYLE_TABLE_BLOC,
    minWidth: STYLE_TABLE_BLOC.minWidth + (avecSelection ? 32 : 0),
  }
}

export const STYLE_TABLE_BLOC = {
  fontSize: 12,
  tableLayout: 'fixed',
  minWidth: 150 + 170 + 150 + 110 + 215 + 56,
}

export function Th({ children, left, right, _center, style }) {
  return (
    <th
      className="px-3 py-2 font-semibold uppercase tracking-wide whitespace-nowrap"
      style={{
        color: 'var(--txt-3)',
        fontSize: 10,
        textAlign: left ? 'left' : right ? 'right' : 'center',
        ...style,
      }}
    >
      {children}
    </th>
  )
}

export function InlineInput({ value, placeholder, onChange, style }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <input
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (v !== value) onChange(v)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      style={{
        background: 'transparent',
        border: 'none',
        outline: 'none',
        width: '100%',
        ...style,
      }}
    />
  )
}

export function InlineNumberInput({ value, onChange, style }) {
  const [v, setV] = useState(String(value || 0))
  useEffect(() => setV(String(value || 0)), [value])
  return (
    <input
      type="number"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        const n = parseFloat(v)
        if (!isNaN(n) && n !== value) onChange(n)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      style={{
        background: 'transparent',
        border: 'none',
        outline: 'none',
        textAlign: 'right',
        width: 80,
        ...style,
      }}
      step="0.01"
    />
  )
}

// Badge régime coloré — rappel visuel du type de dépense par ligne
export function RegimeBadge({ regime }) {
  const r = (regime || '').toLowerCase()
  const style = r.includes('intermittent')
    ? { color: 'var(--purple)', bg: 'rgba(156,95,253,.1)' }
    : r === 'interne'
      ? { color: 'var(--blue)', bg: 'rgba(0,122,255,.1)' }
      : r === 'externe'
        ? { color: 'var(--green)', bg: 'rgba(0,200,117,.1)' }
        : r === 'technique'
          ? { color: 'var(--amber)', bg: 'rgba(255,174,0,.1)' }
          : r === 'frais'
            ? { color: 'var(--txt-3)', bg: 'var(--bg-elev)' }
            : { color: 'var(--txt-3)', bg: 'var(--bg-elev)' }

  return (
    <span
      style={{
        display: 'inline-block',
        fontSize: 10,
        fontWeight: 600,
        padding: '1px 5px',
        borderRadius: 4,
        background: style.bg,
        color: style.color,
        letterSpacing: '0.03em',
      }}
    >
      {regime}
    </span>
  )
}


/**
 * La case a cocher d'une ligne, dans sa cellule.
 *
 * Rendue seulement quand la selection est possible, c'est a dire quand le
 * budget est modifiable. La cellule fait 44 px de haut sur telephone, comme
 * tout controle tactile du Desk.
 */
export function CelluleSelection({ active, cochee, onBasculer }) {
  if (!active) return null
  // Le <label> remplit la cellule : la zone cliquable est toute la hauteur de
  // la ligne, pas les 14 px de la case. L'ecran n'atteint pas les 44 px du
  // Desk tactile, mais aucune de ses lignes ne les atteint : les y porter ici
  // seulement rendrait cette colonne plus haute que les six autres.
  return (
    <td className="p-0 text-center" style={{ width: 32 }}>
      <label className="flex h-full w-full items-center justify-center py-2 cursor-pointer">
        <input
          type="checkbox"
          checked={Boolean(cochee)}
          onChange={onBasculer}
          style={{ width: 14, height: 14 }}
          aria-label="Sélectionner la ligne"
        />
      </label>
    </td>
  )
}
