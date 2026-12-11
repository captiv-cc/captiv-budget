/**
 * EtatVide : une phrase, alignée à gauche.
 *
 * Le Desk encadrait ses vides : une icône de 40 px centrée, une marge de
 * 24 px au-dessus et au-dessous, le tout dans une carte bordée. « Aucune
 * deadline dans les 14 jours » occupait ainsi la hauteur de six lignes
 * réelles. Multiplié par le nombre de blocs vides d'un écran, c'est ce
 * qui donne l'impression d'une page qui flotte.
 *
 * Un vide n'a rien à dire : il le dit en une ligne. Aligné à gauche, pas
 * centré, parce qu'une phrase courte centrée dans une boîte large se lit
 * comme un gabarit en attente de contenu.
 *
 * `action` sert quand il y a réellement quelque chose à faire ; sans
 * quoi on n'offre rien, et on ne met pas de bouton pour meubler.
 *
 * Ce n'est PAS pour l'écran vide d'un module entier, celui qu'on voit à
 * la première ouverture d'Embauches ou de Contenus. Là, le vide est le
 * contenu principal : il a besoin d'expliquer ce qu'est un dossier et
 * d'offrir de le créer, et une ligne grise ne suffit pas. La règle vaut
 * pour un bloc vide DANS une page déjà remplie, où il ne doit pas peser
 * plus que ce qu'il a à dire.
 */
export default function EtatVide({ children, action, className = '' }) {
  return (
    <div className={`px-4 py-3 flex items-center justify-between gap-3 ${className}`}>
      <p className="text-xs" style={{ color: 'var(--txt-3)' }}>
        {children}
      </p>
      {action}
    </div>
  )
}
