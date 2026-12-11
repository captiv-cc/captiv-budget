/**
 * Sur le terrain : les prochains jours de tournage, et combien de personnes
 * y sont attendues.
 *
 * Remplace le bloc « Raccourcis », qui ne faisait que redire le rail de
 * gauche, présent sur tous les écrans. Un raccourci vers une page déjà
 * accessible en un clic n'est pas un raccourci, c'est du remplissage.
 *
 * Ce bloc, lui, dit quelque chose qu'aucun autre endroit de l'accueil ne
 * dit : la dimension calendaire. Les compteurs disent combien, les
 * deadlines disent quand il faut rendre, celui-ci dit quand on tourne.
 *
 * Les dates viennent de `projects.metadata.periodes.tournage`, que la fiche
 * projet possède. L'effectif, lui, vient des participations de session.
 * Pas d'argent ici, l'accueil s'ouvre en réunion.
 */
import { Link } from 'react-router-dom'
import { EtatVide } from '../../components/ui'
import { joursDeTournage } from './tournage'

const JOUR = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

export default function SurLeTerrain({ projets, presences }) {
  const jours = joursDeTournage(projets, presences)

  if (!jours.length) {
    return <EtatVide>Aucun jour de tournage à venir.</EtatVide>
  }

  return (
    <div>
      {jours.map((j, i) => {
        // Un seul projet ce jour-là : la ligne entière y mène. Plusieurs :
        // on les nomme sans lier, parce qu'il faudrait choisir lequel.
        const unique = j.projets.length === 1 ? j.projets[0] : null
        const Ligne = unique ? Link : 'div'
        const props = unique ? { to: `/projets/${unique[0]}/deroule` } : {}

        return (
          <Ligne
            key={j.date}
            {...props}
            className="flex items-center gap-3 px-4 py-2.5 transition-colors"
            style={{
              borderTop: i === 0 ? 'none' : '1px solid var(--brd-sub)',
              // Plancher tactile : ces lignes sont des liens, et la règle
              // CSS des 44 px ne vise que button et .ui-btn.
              minHeight: 44,
            }}
            onMouseEnter={(e) => {
              if (unique) e.currentTarget.style.background = 'var(--bg-hov)'
            }}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <span className="text-[11px] shrink-0" style={{ color: 'var(--txt-2)', minWidth: 76 }}>
              {JOUR.format(new Date(`${j.date}T12:00:00`))}
            </span>
            <span className="text-[11px] truncate flex-1" style={{ color: 'var(--txt-3)' }}>
              {j.projets.map(([, titre]) => titre).join(', ')}
            </span>
            {/* Pas d'effectif tant qu'aucune session ne porte de présence :
                la date est connue, l'équipe non. Mieux vaut un blanc qu'un
                « 0 pers. » qui laisse croire que personne n'y va. */}
            {j.nb > 0 && (
              <span className="text-[11px] shrink-0" style={{ color: 'var(--txt-3)' }}>
                {j.nb} pers.
              </span>
            )}
          </Ligne>
        )
      })}
    </div>
  )
}
