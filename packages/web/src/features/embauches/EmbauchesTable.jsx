// ════════════════════════════════════════════════════════════════════════════
// EmbauchesTable — le tableur, reprise de l'Excel « SUIVI INTERMITTENCE »
// ════════════════════════════════════════════════════════════════════════════
//
// Une ligne par embauche, les totaux en tête comme dans l'Excel. Ce qui
// s'édite sur place : le poste, le taux, les remarques, l'avancement du
// contrat et les jours. Si chaque retouche imposait d'ouvrir une fiche, on
// retournerait sur Excel en une semaine.
//
// Cinq gestes repris d'un tableur, parce que la souris coûtait trop cher
// (retour d'usage du 03/12) :
//   · le clavier : Entrée valide et descend, Tab passe à droite, taper sur
//     une cellule l'ouvre directement ;
//   · une ligne de création en bas : on ajoute six personnes sans ouvrir
//     une seule fiche ;
//   · la sélection multiple, pour appliquer les mêmes jours ou le même
//     avancement de contrat à toute une équipe ;
//   · la cellule Jours ouvre le calendrier sur place ;
//   · le tri par colonne et trois filtres, qui ne changent que l'affichage.
//
// Le tri ne touche pas `sort_order` : c'est une vue, pas un rangement.
//
// Colonnes redimensionnables et mémorisées par utilisateur, donc largeurs en
// table-layout fixed + colgroup.
//
// Les colonnes Coût et Marge n'existent que si la base a servi les lignes de
// coût. Sur un dossier en portage, un non-admin ne les verra jamais.
// ════════════════════════════════════════════════════════════════════════════

import { useMemo, useRef, useState } from 'react'
import {
  Pencil, Trash2, Copy, AlertCircle, ChevronUp, ChevronDown, Plus, X, CalendarDays,
} from 'lucide-react'
import useColumnWidths from '../../hooks/useColumnWidths'
import ColumnResizer from '../../components/table/ColumnResizer'
import Tooltip from '../../components/Tooltip'
import PopoverJours from './PopoverJours'
import { fmtEur } from '../../lib/cotisations'
import {
  computeEmbauche, totauxEmbauches, nomEmbauche, etatContrat, infosManquantes,
  estAPourvoir,
} from '../../lib/embauches'

const DEFAULTS = {
  nom: 190,
  poste: 150,
  taux: 92,
  contrat: 104,
  jours: 60,
  heures: 66,
  brut: 100,
  majorations: 96,
  frais: 86,
  facture: 108,
  cout: 108,
  marge: 104,
  remarques: 160,
  actions: 92,
}

const ETAT_COULEURS = {
  attente: { bg: 'var(--bg-elev)', fg: 'var(--txt-3)' },
  infos: { bg: 'rgba(255,159,10,.12)', fg: 'var(--amber)' },
  fait: { bg: 'var(--blue-bg)', fg: 'var(--blue)' },
  signe: { bg: 'rgba(0,200,117,.12)', fg: 'var(--green)' },
}

const ORDRE_CONTRAT = { attente: 0, infos: 1, fait: 2, signe: 3 }

// Les colonnes que le clavier parcourt, dans l'ordre de l'écran.
const COLS_CLAVIER = ['poste', 'taux', 'remarques']

const FILTRES = [
  {
    key: 'manques',
    label: 'Infos manquantes',
    test: ({ embauche }) => infosManquantes(embauche).length > 0,
  },
  {
    key: 'non_signe',
    label: 'Contrat non signé',
    test: ({ embauche }) => !embauche.contrat_signe,
  },
  {
    key: 'sans_jours',
    label: 'Sans jours',
    test: ({ calc }) => calc.totalJours === 0,
  },
]

const eur = (v) => (v == null ? '—' : fmtEur(v))

// Comment trier chaque colonne. Une colonne absente d'ici n'est pas triable.
const TRIS = {
  nom: ({ embauche }) => nomEmbauche(embauche).toLowerCase(),
  poste: ({ embauche }) => (embauche.libelle_poste || embauche.poste_france_travail || '').toLowerCase(),
  taux: ({ embauche }) => Number(embauche.taux) || 0,
  contrat: ({ embauche }) => ORDRE_CONTRAT[etatContrat(embauche).key] ?? 0,
  jours: ({ calc }) => calc.totalJours,
  heures: ({ calc }) => calc.totalHeures,
  brut: ({ calc }) => calc.brut,
  majorations: ({ calc }) => calc.majorations.total,
  frais: ({ calc }) => calc.fraisNonSoumis + calc.fraisSoumis,
  facture: ({ calc }) => calc.facture ?? -Infinity,
  cout: ({ calc }) => calc.cout?.montant ?? -Infinity,
  marge: ({ calc }) => calc.marge ?? -Infinity,
}

function Th({ children, cols, ck, align = 'left', tri, onTrier }) {
  const triable = Boolean(TRIS[ck] && onTrier)
  const actif = tri?.col === ck
  return (
    <th
      className={`px-2 py-2 text-[10px] font-semibold uppercase tracking-wide text-${align} whitespace-nowrap`}
      style={{ position: 'relative', color: actif ? 'var(--txt-2)' : 'var(--txt-3)' }}
    >
      {triable ? (
        <button
          type="button"
          onClick={() => onTrier(ck)}
          className={`inline-flex items-center gap-0.5 uppercase ${
            align === 'right' ? 'flex-row-reverse' : ''
          }`}
          title="Trier"
        >
          {children}
          {actif &&
            (tri.dir === 'asc' ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            ))}
        </button>
      ) : (
        children
      )}
      <ColumnResizer {...cols.handle(ck)} />
    </th>
  )
}

/**
 * Cellule texte éditable. Pilotée par la table : c'est elle qui sait quelle
 * cellule est ouverte, pour que Entrée puisse descendre d'une ligne.
 */
function CelluleTexte({
  actif,
  valeur,
  depart = '',
  type = 'text',
  align = 'left',
  suffixe,
  lecture,
  onOuvrir,
  onCommit,
  onDeplacer,
}) {
  if (lecture) {
    return (
      <span className="text-xs truncate block" style={{ color: 'var(--txt-2)' }}>
        {valeur === '' || valeur == null ? '—' : valeur}
        {valeur != null && valeur !== '' && suffixe}
      </span>
    )
  }

  if (!actif) {
    return (
      <button
        type="button"
        onClick={() => onOuvrir('')}
        onKeyDown={(e) => {
          // Taper sur une cellule l'ouvre avec le caractère frappé, comme
          // dans un tableur : pas de clic, pas d'Entrée préalable.
          if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
            e.preventDefault()
            onOuvrir(e.key)
          }
        }}
        className={`w-full text-${align} text-xs truncate px-1 py-0.5 rounded`}
        style={{ color: valeur === '' || valeur == null ? 'var(--txt-3)' : 'var(--txt-2)' }}
        title="Cliquer ou taper pour modifier"
      >
        {valeur === '' || valeur == null ? '—' : valeur}
        {valeur != null && valeur !== '' && suffixe}
      </button>
    )
  }

  return <ChampCellule {...{ valeur, depart, type, align, onCommit, onDeplacer }} />
}

function ChampCellule({ valeur, depart, type, align, onCommit, onDeplacer }) {
  const [brouillon, setBrouillon] = useState(() => (depart !== '' ? depart : (valeur ?? '')))
  // Entrée, Tab et Échap ont déjà statué : le blur qui suit le démontage de
  // l'input ne doit pas réécrire une seconde fois.
  const fini = useRef(false)

  return (
    <input
      autoFocus
      type={type}
      value={brouillon}
      onChange={(e) => setBrouillon(e.target.value)}
      onBlur={() => {
        if (fini.current) return
        onCommit(brouillon)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          fini.current = true
          onCommit(brouillon)
          onDeplacer({ ligne: 1 })
        } else if (e.key === 'Tab') {
          e.preventDefault()
          fini.current = true
          onCommit(brouillon)
          onDeplacer({ col: e.shiftKey ? -1 : 1 })
        } else if (e.key === 'Escape') {
          e.preventDefault()
          fini.current = true
          onDeplacer(null)
        }
      }}
      className={`w-full px-1 py-0.5 rounded text-xs text-${align} outline-none`}
      style={{
        background: 'var(--bg-elev)',
        border: '1px solid var(--blue)',
        color: 'var(--txt)',
      }}
    />
  )
}

/** Ligne de création : nom, poste, taux, Entrée. */
function LigneCreation({ montrerCout, onCreate }) {
  const [form, setForm] = useState({ nom: '', poste: '', taux: '' })
  const [occupe, setOccupe] = useState(false)
  const premier = useRef(null)

  const vide = !form.nom.trim() && !form.poste.trim()

  async function creer() {
    if (vide || occupe) return
    setOccupe(true)
    try {
      await onCreate({
        nom: form.nom.trim(),
        libelle_poste: form.poste.trim(),
        taux: Number(form.taux) || 0,
      })
      setForm({ nom: '', poste: '', taux: '' })
      premier.current?.focus()
    } finally {
      setOccupe(false)
    }
  }

  const style = {
    background: 'var(--bg-elev)',
    border: '1px solid var(--brd)',
    color: 'var(--txt)',
  }

  function surTouche(e) {
    if (e.key === 'Enter') {
      e.preventDefault()
      creer()
    }
  }

  return (
    <tr style={{ borderTop: '1px dashed var(--brd)' }}>
      <td className="px-2 py-1.5" />
      <td className="px-2 py-1.5">
        <input
          ref={premier}
          value={form.nom}
          onChange={(e) => setForm((f) => ({ ...f, nom: e.target.value }))}
          onKeyDown={surTouche}
          placeholder="Nom, ou rien si le poste est à pourvoir"
          className="w-full px-1.5 py-0.5 rounded text-xs outline-none"
          style={style}
        />
      </td>
      <td className="px-2 py-1.5">
        <input
          value={form.poste}
          onChange={(e) => setForm((f) => ({ ...f, poste: e.target.value }))}
          onKeyDown={surTouche}
          placeholder="Poste"
          className="w-full px-1.5 py-0.5 rounded text-xs outline-none"
          style={style}
        />
      </td>
      <td className="px-2 py-1.5">
        <input
          type="number"
          value={form.taux}
          onChange={(e) => setForm((f) => ({ ...f, taux: e.target.value }))}
          onKeyDown={surTouche}
          placeholder="Taux"
          className="w-full px-1.5 py-0.5 rounded text-xs text-right outline-none tabular-nums"
          style={style}
        />
      </td>
      <td className="px-2 py-1.5" colSpan={montrerCout ? 10 : 8}>
        <span className="text-[10px]" style={{ color: 'var(--txt-3)' }}>
          Entrée pour ajouter la ligne. Les jours se cliquent ensuite dans la
          colonne Jours.
        </span>
      </td>
      <td className="px-2 py-1.5">
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={creer}
            disabled={vide || occupe}
            className="w-6 h-6 rounded flex items-center justify-center disabled:opacity-30"
            style={{ background: vide ? 'transparent' : 'var(--blue)', color: vide ? 'var(--txt-3)' : '#fff' }}
            aria-label="Ajouter l’embauche"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </td>
    </tr>
  )
}

export default function EmbauchesTable({
  embauches = [],
  dossier,
  params,
  onEdit,
  onDelete,
  onDuplicate,
  onPatch,
  onPatchMany,
  onCreate,
  onSetJours,
  lecture = false,
}) {
  const cols = useColumnWidths('embauches.tableur', DEFAULTS)
  const [edition, setEdition] = useState(null) // { ligne, col, depart }
  const [tri, setTri] = useState(null) // { col, dir }
  const [filtres, setFiltres] = useState([])
  const [selection, setSelection] = useState([])
  const [popover, setPopover] = useState(null) // { cible, rect, dates }

  const toutes = useMemo(
    () =>
      embauches.map((e) => ({
        embauche: e,
        calc: computeEmbauche({
          embauche: e,
          jours: e.jours,
          majorations: e.majorations,
          frais: e.frais,
          dossier,
          params,
          cout: e.cout,
        }),
      })),
    [embauches, dossier, params],
  )

  // Les totaux portent sur tout le dossier, jamais sur le filtre : un total
  // qui bouge quand on filtre ne veut plus rien dire.
  const totaux = useMemo(() => totauxEmbauches(toutes.map((l) => l.calc)), [toutes])

  const comptes = useMemo(
    () => Object.fromEntries(FILTRES.map((f) => [f.key, toutes.filter(f.test).length])),
    [toutes],
  )

  const lignes = useMemo(() => {
    let out = toutes
    for (const key of filtres) {
      const f = FILTRES.find((x) => x.key === key)
      if (f) out = out.filter(f.test)
    }
    if (tri && TRIS[tri.col]) {
      const cle = TRIS[tri.col]
      const sens = tri.dir === 'asc' ? 1 : -1
      out = [...out].sort((a, b) => {
        const va = cle(a)
        const vb = cle(b)
        if (va === vb) return 0
        return (va > vb ? 1 : -1) * sens
      })
    }
    return out
  }, [toutes, filtres, tri])

  // Afficher une colonne Coût vide à tout le monde laisserait croire à une
  // donnée manquante : on ne la monte que si la base en a servi au moins une.
  const montrerCout = toutes.some((l) => l.calc.cout)
  const editable = !lecture && Boolean(onPatch)
  const selectionnables = !lecture && Boolean(onPatchMany || onSetJours)

  function trier(col) {
    setTri((t) => {
      if (t?.col !== col) return { col, dir: 'asc' }
      if (t.dir === 'asc') return { col, dir: 'desc' }
      return null // troisième clic : retour à l'ordre du dossier
    })
  }

  function basculerFiltre(key) {
    setFiltres((f) => (f.includes(key) ? f.filter((k) => k !== key) : [...f, key]))
  }

  function basculerSelection(id) {
    setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  /** Déplace l'édition, ou la ferme quand `delta` est null. */
  function deplacer(delta) {
    if (!delta) {
      setEdition(null)
      return
    }
    setEdition((e) => {
      if (!e) return null
      if (delta.ligne) {
        const ligne = e.ligne + delta.ligne
        if (ligne < 0 || ligne >= lignes.length) return null
        return { ligne, col: e.col, depart: '' }
      }
      const i = COLS_CLAVIER.indexOf(e.col) + delta.col
      if (i < 0 || i >= COLS_CLAVIER.length) {
        // Au bout de la ligne, on passe à la suivante.
        const ligne = e.ligne + (i < 0 ? -1 : 1)
        if (ligne < 0 || ligne >= lignes.length) return null
        return {
          ligne,
          col: i < 0 ? COLS_CLAVIER[COLS_CLAVIER.length - 1] : COLS_CLAVIER[0],
          depart: '',
        }
      }
      return { ligne: e.ligne, col: COLS_CLAVIER[i], depart: '' }
    })
  }

  function celluleProps(ligneIdx, col, valeur, extra = {}) {
    return {
      actif: edition?.ligne === ligneIdx && edition?.col === col,
      depart: edition?.ligne === ligneIdx && edition?.col === col ? edition.depart : '',
      valeur,
      lecture: !editable,
      onOuvrir: (depart) => setEdition({ ligne: ligneIdx, col, depart }),
      onDeplacer: deplacer,
      ...extra,
    }
  }

  function ouvrirJours(e, embauche) {
    if (!onSetJours) return
    setPopover({
      cible: [embauche.id],
      rect: e.currentTarget.getBoundingClientRect(),
      dates: (embauche.jours || []).map((j) => j.date_jour),
    })
  }

  function ouvrirJoursSelection(e) {
    setPopover({
      cible: [...selection],
      rect: e.currentTarget.getBoundingClientRect(),
      dates: [],
      lot: true,
    })
  }

  if (embauches.length === 0) {
    return (
      <div
        className="rounded-xl py-12 text-center"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
      >
        <p className="text-sm mb-3" style={{ color: 'var(--txt-3)' }}>
          Aucune embauche dans ce dossier.
        </p>
        {onCreate && (
          <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
            Ajoute une ligne avec le bouton Embauche, ou reprends l’équipe du projet.
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {/* Barre de sélection, sinon filtres rapides */}
      {selection.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl"
          style={{ background: 'var(--blue-bg)', border: '1px solid var(--blue)' }}
        >
          <span className="text-xs font-semibold" style={{ color: 'var(--blue)' }}>
            {selection.length} ligne{selection.length > 1 ? 's' : ''}
          </span>
          {onSetJours && (
            <button
              type="button"
              onClick={ouvrirJoursSelection}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1.5"
              style={{ background: 'var(--bg-surf)', color: 'var(--txt-2)' }}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Mêmes jours
            </button>
          )}
          {onPatchMany && (
            <>
              <button
                type="button"
                onClick={() => onPatchMany(selection, { infos_recues: true, contrat_fait: true })}
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium"
                style={{ background: 'var(--bg-surf)', color: 'var(--txt-2)' }}
              >
                Contrat fait
              </button>
              <button
                type="button"
                onClick={() =>
                  onPatchMany(selection, {
                    infos_recues: true,
                    contrat_fait: true,
                    contrat_signe: true,
                  })
                }
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium"
                style={{ background: 'var(--bg-surf)', color: 'var(--txt-2)' }}
              >
                Signé
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setSelection([])}
            className="ml-auto px-2 py-1 rounded-lg text-[11px] flex items-center gap-1"
            style={{ color: 'var(--blue)' }}
          >
            <X className="w-3.5 h-3.5" />
            Annuler
          </button>
        </div>
      ) : (
        FILTRES.some((f) => comptes[f.key] > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTRES.filter((f) => comptes[f.key] > 0).map((f) => {
              const on = filtres.includes(f.key)
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => basculerFiltre(f.key)}
                  className="px-2 py-1 rounded-lg text-[11px] font-medium"
                  style={{
                    background: on ? 'var(--blue-bg)' : 'var(--bg-elev)',
                    color: on ? 'var(--blue)' : 'var(--txt-3)',
                    border: `1px solid ${on ? 'var(--blue)' : 'transparent'}`,
                  }}
                >
                  {f.label}
                  <span className="ml-1 tabular-nums opacity-70">{comptes[f.key]}</span>
                </button>
              )
            })}
            {filtres.length > 0 && (
              <span className="text-[11px] ml-1" style={{ color: 'var(--txt-3)' }}>
                {lignes.length} sur {toutes.length}
              </span>
            )}
          </div>
        )
      )}

      <div
        className="rounded-xl overflow-hidden"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
      >
        <div className="overflow-x-auto">
          <table className="w-full" style={{ tableLayout: 'fixed', minWidth: 1100 }}>
            <colgroup>
              <col style={{ width: 30 }} />
              <col style={{ width: cols.widths.nom }} />
              <col style={{ width: cols.widths.poste }} />
              <col style={{ width: cols.widths.taux }} />
              <col style={{ width: cols.widths.contrat }} />
              <col style={{ width: cols.widths.jours }} />
              <col style={{ width: cols.widths.heures }} />
              <col style={{ width: cols.widths.brut }} />
              <col style={{ width: cols.widths.majorations }} />
              <col style={{ width: cols.widths.frais }} />
              <col style={{ width: cols.widths.facture }} />
              {montrerCout && <col style={{ width: cols.widths.cout }} />}
              {montrerCout && <col style={{ width: cols.widths.marge }} />}
              <col style={{ width: cols.widths.remarques }} />
              <col style={{ width: cols.widths.actions }} />
            </colgroup>

            <thead>
              {/* Totaux en tête, comme dans l'Excel */}
              <tr style={{ background: 'var(--bg-elev)' }}>
                <td />
                <td className="px-2 py-1.5 text-[10px] font-bold uppercase" style={{ color: 'var(--txt-3)' }}>
                  Total
                </td>
                <td />
                <td />
                <td />
                <td className="px-2 py-1.5 text-xs font-bold text-right tabular-nums" style={{ color: 'var(--txt)' }}>
                  {totaux.totalJours}
                </td>
                <td className="px-2 py-1.5 text-xs font-bold text-right tabular-nums" style={{ color: 'var(--txt)' }}>
                  {totaux.totalHeures}
                </td>
                <td className="px-2 py-1.5 text-xs font-bold text-right tabular-nums" style={{ color: 'var(--txt)' }}>
                  {eur(totaux.brut)}
                </td>
                <td className="px-2 py-1.5 text-xs font-bold text-right tabular-nums" style={{ color: 'var(--txt)' }}>
                  {eur(totaux.majorations)}
                </td>
                <td className="px-2 py-1.5 text-xs font-bold text-right tabular-nums" style={{ color: 'var(--txt)' }}>
                  {eur(totaux.frais)}
                </td>
                <td className="px-2 py-1.5 text-xs font-bold text-right tabular-nums" style={{ color: 'var(--txt)' }}>
                  {eur(totaux.facture)}
                </td>
                {montrerCout && (
                  <td className="px-2 py-1.5 text-xs font-bold text-right tabular-nums" style={{ color: 'var(--txt)' }}>
                    {eur(totaux.cout)}
                  </td>
                )}
                {montrerCout && (
                  <td
                    className="px-2 py-1.5 text-xs font-bold text-right tabular-nums"
                    style={{
                      color:
                        totaux.marge == null
                          ? 'var(--txt-3)'
                          : totaux.marge >= 0
                            ? 'var(--green)'
                            : 'var(--red)',
                    }}
                  >
                    {eur(totaux.marge)}
                  </td>
                )}
                <td />
                <td />
              </tr>

              <tr style={{ borderBottom: '1px solid var(--brd)' }}>
                <th className="px-2 py-2">
                  {selectionnables && (
                    <input
                      type="checkbox"
                      checked={selection.length > 0 && selection.length === lignes.length}
                      onChange={(e) =>
                        setSelection(e.target.checked ? lignes.map((l) => l.embauche.id) : [])
                      }
                      aria-label="Tout sélectionner"
                      style={{ accentColor: 'var(--blue)' }}
                    />
                  )}
                </th>
                <Th cols={cols} ck="nom" tri={tri} onTrier={trier}>Intermittent</Th>
                <Th cols={cols} ck="poste" tri={tri} onTrier={trier}>Poste</Th>
                <Th cols={cols} ck="taux" align="right" tri={tri} onTrier={trier}>Taux</Th>
                <Th cols={cols} ck="contrat" tri={tri} onTrier={trier}>Contrat</Th>
                <Th cols={cols} ck="jours" align="right" tri={tri} onTrier={trier}>Jours</Th>
                <Th cols={cols} ck="heures" align="right" tri={tri} onTrier={trier}>Heures</Th>
                {/* « Base » et non « Brut » : la colonne voisine porte les
                    majorations, et le brut versé est la somme des deux. */}
                <Th cols={cols} ck="brut" align="right" tri={tri} onTrier={trier}>Base</Th>
                <Th cols={cols} ck="majorations" align="right" tri={tri} onTrier={trier}>Major.</Th>
                <Th cols={cols} ck="frais" align="right" tri={tri} onTrier={trier}>Frais</Th>
                <Th cols={cols} ck="facture" align="right" tri={tri} onTrier={trier}>
                  {dossier?.mode === 'frais_reels' ? 'Refacturé' : 'Facturé'}
                </Th>
                {montrerCout && (
                  <Th cols={cols} ck="cout" align="right" tri={tri} onTrier={trier}>Coût réel</Th>
                )}
                {montrerCout && (
                  <Th cols={cols} ck="marge" align="right" tri={tri} onTrier={trier}>Marge</Th>
                )}
                <Th cols={cols} ck="remarques">Remarques</Th>
                <Th cols={cols} ck="actions" align="right">&nbsp;</Th>
              </tr>
            </thead>

            <tbody>
              {lignes.map(({ embauche: e, calc }, i) => {
                const etat = etatContrat(e)
                const couleurs = ETAT_COULEURS[etat.key]
                const manques = infosManquantes(e)
                const ouvert = estAPourvoir(e)
                const choisie = selection.includes(e.id)

                return (
                  <tr
                    key={e.id}
                    style={{
                      borderTop: '1px solid var(--brd-sub)',
                      background: choisie ? 'var(--blue-bg)' : undefined,
                    }}
                  >
                    <td className="px-2 py-1.5">
                      {selectionnables && (
                        <input
                          type="checkbox"
                          checked={choisie}
                          onChange={() => basculerSelection(e.id)}
                          aria-label={`Sélectionner ${nomEmbauche(e)}`}
                          style={{ accentColor: 'var(--blue)' }}
                        />
                      )}
                    </td>

                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="text-xs truncate"
                          style={{
                            color: ouvert ? 'var(--txt-3)' : 'var(--txt)',
                            fontStyle: ouvert ? 'italic' : 'normal',
                            fontWeight: ouvert ? 400 : 500,
                          }}
                        >
                          {nomEmbauche(e)}
                        </span>
                        {manques.length > 0 && (
                          <Tooltip text={`Manque : ${manques.join(', ')}`}>
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--amber)' }} />
                          </Tooltip>
                        )}
                      </div>
                    </td>

                    <td className="px-2 py-1.5">
                      <CelluleTexte
                        {...celluleProps(i, 'poste', e.libelle_poste || e.poste_france_travail)}
                        onCommit={(v) => {
                          onPatch?.(e.id, { libelle_poste: v })
                          setEdition(null)
                        }}
                      />
                    </td>

                    <td className="px-2 py-1.5">
                      <CelluleTexte
                        {...celluleProps(i, 'taux', e.taux, { type: 'number', align: 'right', suffixe: ' €' })}
                        onCommit={(v) => {
                          onPatch?.(e.id, { taux: Number(v) || 0 })
                          setEdition(null)
                        }}
                      />
                    </td>

                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        disabled={!editable}
                        onClick={() => {
                          // Un clic avance d'un cran : infos → contrat → signé.
                          if (!e.infos_recues) onPatch?.(e.id, { infos_recues: true })
                          else if (!e.contrat_fait) onPatch?.(e.id, { contrat_fait: true })
                          else if (!e.contrat_signe) onPatch?.(e.id, { contrat_signe: true })
                          else
                            onPatch?.(e.id, {
                              infos_recues: false,
                              contrat_fait: false,
                              contrat_signe: false,
                            })
                        }}
                        className="px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap"
                        style={{ background: couleurs.bg, color: couleurs.fg }}
                        title={editable ? 'Cliquer pour faire avancer' : undefined}
                      >
                        {etat.label}
                      </button>
                    </td>

                    <td className="px-2 py-1.5 text-right">
                      {onSetJours ? (
                        <button
                          type="button"
                          onClick={(ev) => ouvrirJours(ev, e)}
                          className="w-full text-right text-xs tabular-nums px-1 py-0.5 rounded"
                          style={{ color: calc.totalJours ? 'var(--txt-2)' : 'var(--txt-3)' }}
                          title="Régler les jours"
                        >
                          {calc.totalJours || '—'}
                        </button>
                      ) : (
                        <span className="text-xs tabular-nums" style={{ color: 'var(--txt-2)' }}>
                          {calc.totalJours || '—'}
                        </span>
                      )}
                    </td>

                    <td className="px-2 py-1.5 text-xs text-right tabular-nums" style={{ color: 'var(--txt-2)' }}>
                      {calc.totalHeures || '—'}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-right tabular-nums font-medium" style={{ color: 'var(--txt)' }}>
                      {eur(calc.brut)}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-right tabular-nums" style={{ color: 'var(--txt-2)' }}>
                      {calc.majorations.total ? eur(calc.majorations.total) : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-right tabular-nums" style={{ color: 'var(--txt-2)' }}>
                      {calc.fraisNonSoumis + calc.fraisSoumis
                        ? eur(calc.fraisNonSoumis + calc.fraisSoumis)
                        : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-right tabular-nums font-semibold" style={{ color: 'var(--txt)' }}>
                      {eur(calc.facture)}
                    </td>

                    {montrerCout && (
                      <td className="px-2 py-1.5 text-xs text-right tabular-nums" style={{ color: 'var(--txt-2)' }}>
                        {calc.cout ? (
                          <span title={calc.cout.estEstimation ? 'Estimation' : 'Relevé Movinmotion'}>
                            {eur(calc.cout.montant)}
                            {calc.cout.estEstimation && (
                              <span style={{ color: 'var(--txt-3)' }}> ~</span>
                            )}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}

                    {montrerCout && (
                      <td
                        className="px-2 py-1.5 text-xs text-right tabular-nums font-medium"
                        style={{
                          color:
                            calc.marge == null
                              ? 'var(--txt-3)'
                              : calc.marge >= 0
                                ? 'var(--green)'
                                : 'var(--red)',
                        }}
                      >
                        {calc.marge == null ? '—' : eur(calc.marge)}
                        {calc.margePct != null && (
                          <span className="block text-[9px]" style={{ color: 'var(--txt-3)' }}>
                            {calc.margePct} %
                          </span>
                        )}
                      </td>
                    )}

                    <td className="px-2 py-1.5">
                      <CelluleTexte
                        {...celluleProps(i, 'remarques', e.remarques)}
                        onCommit={(v) => {
                          onPatch?.(e.id, { remarques: v })
                          setEdition(null)
                        }}
                      />
                    </td>

                    <td className="px-2 py-1.5">
                      {!lecture && (
                        <div className="flex items-center justify-end gap-0.5">
                          <button
                            type="button"
                            onClick={() => onEdit?.(e)}
                            className="w-6 h-6 rounded flex items-center justify-center"
                            style={{ color: 'var(--txt-3)' }}
                            aria-label="Ouvrir la fiche"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicate?.(e)}
                            className="w-6 h-6 rounded flex items-center justify-center"
                            style={{ color: 'var(--txt-3)' }}
                            aria-label="Dupliquer"
                            title="Dupliquer : même poste, mêmes jours, mêmes frais"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete?.(e)}
                            className="w-6 h-6 rounded flex items-center justify-center"
                            style={{ color: 'var(--txt-3)' }}
                            aria-label="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}

              {onCreate && filtres.length === 0 && (
                <LigneCreation montrerCout={montrerCout} onCreate={onCreate} />
              )}
            </tbody>
          </table>
        </div>
      </div>

      {popover && (
        <PopoverJours
          rect={popover.rect}
          dates={popover.dates}
          feriesExtra={params?.feries_extra}
          moisInitial={dossier?.date_debut}
          titre={popover.lot ? `Jours de ${popover.cible.length} lignes` : 'Jours travaillés'}
          action={
            popover.lot
              ? {
                  label: `Appliquer à ${popover.cible.length} ligne${popover.cible.length > 1 ? 's' : ''}`,
                  onClick: (dates) => {
                    onSetJours?.(popover.cible, dates)
                    setSelection([])
                  },
                }
              : null
          }
          onValider={(dates) => onSetJours?.(popover.cible, dates)}
          onClose={() => setPopover(null)}
        />
      )}
    </div>
  )
}
