/**
 * La carte du Desk.
 *
 * tone="dark"  : le défaut, --bg-surf sur --bg.
 * tone="light" : carte claire sur le fond noir, pour les écrans qu'on lit.
 *                Les chiffres y ressortent nettement mieux. À ne jamais
 *                utiliser sur une grille de travail.
 */
export default function Card({
  tone = 'dark',
  padded = true,
  className = '',
  style,
  children,
  ...props
}) {
  const clair = tone === 'light'
  const base = clair
    ? { background: 'var(--card-lt)', color: 'var(--card-lt-txt)', border: 'none' }
    : { background: 'var(--bg-surf)', border: '1px solid var(--brd)', color: 'var(--txt)' }

  return (
    <div
      className={`rounded-xl ${padded ? 'p-4' : ''} ${className}`}
      style={{ ...base, ...style }}
      {...props}
    >
      {children}
    </div>
  )
}
