/**
 * Le titre de section.
 *
 * L'ancien faisait 12 px, en majuscules et en gris discret : tout avait le
 * même poids et l'œil ne savait pas où se poser. C'est ce qui donnait le plus
 * l'impression d'une interface bâclée, bien avant la palette.
 *
 * `description` est la phrase qui dit ce qu'on regarde. Facultative, mais
 * c'est elle qui fait la différence quand elle est là.
 */
export default function SectionTitle({ children, count, description, action, className = '' }) {
  return (
    <div className={`mb-3 ${className}`}>
      <div className="flex items-center gap-2.5">
        <h2 className="text-base font-medium" style={{ color: 'var(--txt)' }}>
          {children}
        </h2>
        {count != null && (
          <span
            className="text-[11px] px-1.5 py-0.5 rounded-md"
            style={{ background: 'var(--bg-surf)', color: 'var(--txt-3)' }}
          >
            {count}
          </span>
        )}
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {description && (
        <p className="text-xs mt-1" style={{ color: 'var(--txt-3)' }}>
          {description}
        </p>
      )}
    </div>
  )
}
