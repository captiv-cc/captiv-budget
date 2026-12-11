import { useState, useEffect } from 'react'
import { CloudRain, FileSignature, Bed, Package, Sparkles, MessageSquare } from 'lucide-react'
import { Button, Card } from '../../components/ui'
import { chargerSuggestions } from './regles'

/**
 * Le bloc « Aujourd'hui » de l'accueil.
 *
 * Il prend la place qu'occupait un gros chiffre dans la maquette C. Ce chiffre
 * était un montant, et l'accueil ne porte plus d'argent : c'est donc ce bloc
 * qui donne sa hiérarchie à la page.
 *
 * Il répond à « qu'est-ce que je dois faire », pas à « qu'est-ce qu'il y a ».
 * Les compteurs à zéro n'apprennent rien ; une pluie annoncée sur un jour de
 * tournage, si.
 *
 * Pour l'instant alimenté par des règles écrites à la main. À l'étape 3 du
 * chantier IA, l'agent produira la même forme de sortie et ce composant ne
 * changera pas.
 */

const ICONES = {
  meteo: CloudRain,
  contrat: FileSignature,
  hebergement: Bed,
  livrable: Package,
}

const COULEURS = {
  red: '#a32d2d',
  orange: '#ba7517',
  neutre: 'var(--card-lt-txt-2)',
}

export default function AujourdhuiBloc({ orgId, estAdmin = false }) {
  const [suggestions, setSuggestions] = useState([])
  const [chargement, setChargement] = useState(true)

  useEffect(() => {
    let vivant = true
    setChargement(true)
    chargerSuggestions(orgId, { estAdmin }).then((s) => {
      if (vivant) {
        setSuggestions(s)
        setChargement(false)
      }
    })
    return () => {
      vivant = false
    }
  }, [orgId, estAdmin])

  // Rien à signaler : on le dit en une ligne plutôt que de laisser un bloc
  // vide, qui ferait croire à un chargement raté.
  const phrase = chargement
    ? 'Lecture en cours.'
    : suggestions.length === 0
      ? 'Rien ne demande ton attention pour le moment.'
      : suggestions.length === 1
        ? 'Une chose mérite ton attention.'
        : `${suggestions.length} choses méritent ton attention.`

  return (
    <Card tone="light" className="mb-7" style={{ padding: '16px 17px' }}>
      <div className="flex items-center gap-2">
        <Sparkles className="w-4 h-4" style={{ color: '#185fa5' }} />
        <h2 className="text-base font-medium" style={{ color: 'var(--card-lt-txt)' }}>
          Aujourd&rsquo;hui
        </h2>
      </div>
      <p className="text-xs mt-0.5" style={{ color: 'var(--card-lt-txt-2)' }}>
        {phrase}
      </p>

      {suggestions.length > 0 && (
        <div className="mt-3.5">
          {suggestions.map((s) => {
            const Icone = ICONES[s.icone] || Package
            return (
              <div
                key={s.id}
                className="flex items-center gap-3 py-2.5"
                style={{ borderTop: '1px solid var(--card-lt-brd)' }}
              >
                <Icone
                  className="w-[18px] h-[18px] shrink-0"
                  style={{ color: COULEURS[s.ton] || COULEURS.neutre }}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs" style={{ color: 'var(--card-lt-txt)' }}>
                    {s.titre}
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--card-lt-txt-2)' }}>
                    {s.detail}
                  </p>
                </div>
                <Button variant="light" size="sm" to={s.lien} className="shrink-0">
                  {s.libelleLien}
                </Button>
              </div>
            )
          })}
        </div>
      )}

      {/* Préfigure le panneau de conversation. Inerte tant que l'agent n'est
          pas branché : on n'ouvre pas une porte qui ne mène nulle part. */}
      <p
        className="flex items-center gap-1.5 text-[11px] mt-3"
        style={{ color: 'var(--card-lt-txt-2)' }}
      >
        <MessageSquare className="w-3 h-3" />
        L&rsquo;assistant pourra bientôt répondre à tes questions ici
      </p>
    </Card>
  )
}
