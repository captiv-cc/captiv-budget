/**
 * VueSelector — « Par poste | Par tiers », les deux axes du budget réel.
 *
 * La conception posait depuis le début deux axes et un sélecteur. La vue par
 * tiers avait fini empilée SOUS la vue par poste, affichée toujours : la page
 * montrait deux fois les mêmes coûts, et il fallait la défiler en entier pour
 * atteindre celle qu'on venait lire.
 *
 * Il s'affiche toujours, y compris sur un projet à un seul lot, contrairement
 * au sélecteur de scope qui n'a rien à proposer dans ce cas. Les deux axes
 * existent sur tous les projets.
 *
 * Props :
 * - vue       : 'poste' | 'tiers'
 * - onChange  : (prochaineVue) => void
 * - className : optionnel
 */
import { LayoutList, Users } from 'lucide-react'

const VUES = [
  { id: 'poste', label: 'Par poste', Icone: LayoutList },
  { id: 'tiers', label: 'Par tiers', Icone: Users },
]

export default function VueSelector({ vue, onChange, className = '' }) {
  return (
    <div
      className={`flex items-center gap-1 rounded-xl p-1 flex-nowrap shrink-0 ${className}`}
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      {VUES.map(({ id, label, Icone }) => {
        const active = vue === id
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            aria-pressed={active}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all shrink-0 whitespace-nowrap"
            style={{
              background: active ? 'var(--bg-elev)' : 'transparent',
              color: active ? 'var(--txt)' : 'var(--txt-3)',
              border: active ? '1px solid var(--brd)' : '1px solid transparent',
            }}
          >
            <Icone className="w-3.5 h-3.5 shrink-0" />
            {label}
          </button>
        )
      })}
    </div>
  )
}
