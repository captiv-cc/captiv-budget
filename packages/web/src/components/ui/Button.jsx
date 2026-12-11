import { Link } from 'react-router-dom'

/**
 * Le bouton du Desk.
 *
 * Il n'en existait aucun : 591 boutons écrits à la main, 362 signatures de
 * style distinctes, dont 259 n'apparaissant qu'une seule fois. Assombrir un
 * seul bleu avait demandé de toucher 136 fichiers.
 *
 * Variantes :
 *   primary   — l'action principale, une seule par écran
 *   secondary — bordure, fond transparent, le défaut
 *   ghost     — ni fond ni bordure
 *   light     — pour poser sur une carte claire (voir Card tone="light")
 *
 * La hauteur minimale de 44 px sur téléphone est déjà imposée par index.css,
 * inutile de la répéter ici.
 */

const VARIANTES = {
  primary: {
    background: 'var(--blue-solid)',
    color: '#ffffff',
    border: '1px solid transparent',
  },
  secondary: {
    background: 'transparent',
    color: 'var(--txt)',
    border: '1px solid var(--brd)',
  },
  ghost: {
    background: 'transparent',
    color: 'var(--txt-2)',
    border: '1px solid transparent',
  },
  light: {
    background: 'transparent',
    color: 'var(--card-lt-txt)',
    border: '1px solid var(--card-lt-brd)',
  },
}

const TAILLES = {
  sm: 'text-xs px-2.5 py-1.5 gap-1.5 rounded-md',
  md: 'text-sm px-4 py-2 gap-2 rounded-lg',
}

export default function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  iconRight: IconRight,
  to,
  href,
  className = '',
  style,
  children,
  ...props
}) {
  const v = VARIANTES[variant] || VARIANTES.secondary
  // `ui-btn` sert au plancher tactile de 44 px défini dans index.css : la
  // règle existante ne vise que <button>, or un bouton rendu en <a> (avec
  // `to` ou `href`) y échappait.
  const classes = `ui-btn inline-flex items-center justify-center font-medium transition-colors whitespace-nowrap ${TAILLES[size] || TAILLES.md} ${className}`
  const styles = { ...v, ...style }
  const tailleIcone = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'

  const contenu = (
    <>
      {Icon && <Icon className={`${tailleIcone} shrink-0`} />}
      {children}
      {IconRight && <IconRight className={`${tailleIcone} shrink-0`} />}
    </>
  )

  if (to) {
    return (
      <Link to={to} className={classes} style={styles} {...props}>
        {contenu}
      </Link>
    )
  }
  if (href) {
    return (
      <a href={href} className={classes} style={styles} {...props}>
        {contenu}
      </a>
    )
  }
  return (
    <button type="button" className={classes} style={styles} {...props}>
      {contenu}
    </button>
  )
}
