// Les primitives partagées du Desk. Elles n'existaient pas : chaque écran
// réécrivait ses boutons et ses cartes à la main, d'où 362 signatures de
// style distinctes pour 591 boutons.
//
// Tout nouveau dessin passe par ici. Les anciens écrans migrent au fil de
// l'eau, quand on les touche pour une autre raison, jamais en masse.
export { default as Button } from './Button'
export { default as Card } from './Card'
export { default as MetricCard } from './MetricCard'
export { default as Badge } from './Badge'
export { default as SectionTitle } from './SectionTitle'
export { default as EtatVide } from './EtatVide'
