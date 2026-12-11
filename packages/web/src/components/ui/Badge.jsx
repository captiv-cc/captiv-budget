/**
 * La pastille d'état.
 *
 * `on` dit sur quel fond elle est posée, parce qu'un vert lisible sur noir
 * ne l'est pas sur une carte claire, et inversement.
 */
const TONS = {
  neutral: { dark: ['var(--bg-elev)', 'var(--txt-3)'], light: ['#f1efe8', '#5f5e5a'] },
  green: { dark: ['rgba(0,200,117,.14)', 'var(--green)'], light: ['#eaf3de', '#3b6d11'] },
  orange: { dark: ['rgba(255,159,10,.14)', 'var(--orange)'], light: ['#faeeda', '#854f0b'] },
  red: { dark: ['rgba(255,71,87,.14)', 'var(--red)'], light: ['#fcebeb', '#a32d2d'] },
  blue: { dark: ['var(--blue-bg)', 'var(--blue)'], light: ['#e6f1fb', '#185fa5'] },
}

export default function Badge({ tone = 'neutral', on = 'dark', className = '', children }) {
  const [bg, fg] = (TONS[tone] || TONS.neutral)[on]
  return (
    <span
      className={`inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded-md whitespace-nowrap ${className}`}
      style={{ background: bg, color: fg }}
    >
      {children}
    </span>
  )
}
