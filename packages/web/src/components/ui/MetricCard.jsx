import Card from './Card'

/**
 * Le chiffre clé.
 *
 * Deux règles, tirées de la comparaison avec la référence que Hugo a
 * fournie :
 *
 * 1. Le chiffre est GROS. L'ancien accueil l'écrivait en 20 px, ce qui
 *    donnait un tableau de bord qu'on devait lire au lieu de voir.
 *
 * 2. Le chiffre est SITUÉ. « 11 crew », c'est beaucoup ? peu ? Un nombre
 *    seul ne veut rien dire. `sub` porte la référence, et `progress`
 *    (de 0 à 1) la montre.
 */
export default function MetricCard({
  label,
  value,
  sub,
  progress = null,
  tone = 'light',
  valueColor,
  className = '',
}) {
  const clair = tone === 'light'
  const couleurLabel = clair ? 'var(--card-lt-txt-2)' : 'var(--txt-3)'
  const couleurValeur = valueColor || (clair ? 'var(--card-lt-txt)' : 'var(--txt)')

  return (
    <Card tone={tone} className={className}>
      <p className="text-[11px] mb-2" style={{ color: couleurLabel }}>
        {label}
      </p>
      <p className="font-medium leading-none" style={{ fontSize: 27, color: couleurValeur }}>
        {value}
      </p>
      {progress != null && (
        <div
          className="h-1 rounded-full mt-3 mb-1.5 overflow-hidden"
          style={{ background: clair ? 'var(--card-lt-track)' : 'var(--bg-hov)' }}
        >
          <div
            className="h-1 rounded-full"
            style={{
              width: `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`,
              background: clair ? 'var(--card-lt-fill)' : 'var(--green)',
            }}
          />
        </div>
      )}
      {sub && (
        <p className={`text-[10px] ${progress == null ? 'mt-1.5' : ''}`} style={{ color: couleurLabel }}>
          {sub}
        </p>
      )}
    </Card>
  )
}
