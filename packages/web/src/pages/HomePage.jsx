import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import ProjectAvatar from '../features/projets/components/ProjectAvatar'
import LivrablesGlobalWidget from '../features/livrables/components/LivrablesGlobalWidget'
import NotificationsWidget from '../components/NotificationsWidget'
import AujourdhuiBloc from '../features/accueil/AujourdhuiBloc'
import SurLeTerrain from '../features/accueil/SurLeTerrain'
import { Button, Card, EtatVide, MetricCard, SectionTitle } from '../components/ui'
import { Plus, ArrowRight, Lock } from 'lucide-react'

// ════════════════════════════════════════════════════════════════════════════
// Accueil
// ════════════════════════════════════════════════════════════════════════════
//
// Deux décisions structurent cette page.
//
// 1. ELLE NE PORTE PAS D'ARGENT. Pas de marge, pas de montant, pas de
//    facture, pour personne, admin compris. Ce n'est pas une question de
//    permission (canSeeFinance existe et fonctionne) mais de discrétion :
//    l'accueil s'ouvre en réunion, à côté d'un client ou d'un prestataire,
//    et une permission ne protège pas de quelqu'un qui regarde l'écran.
//    Les chiffres vivent dans /compta et /dashboard, déjà réservés aux
//    rôles finance par RequireRole. Même règle pour les notifications :
//    les « devis_* » restent dans la cloche.
//
// 2. ELLE RÉPOND À « QUE DOIS-JE FAIRE », PAS À « QU'Y A-T-IL ». Le bloc
//    « Aujourd'hui » passe devant les compteurs : trois compteurs à zéro
//    n'apprennent rien, une pluie annoncée sur un jour de tournage si.
// ════════════════════════════════════════════════════════════════════════════

function salutation() {
  const h = new Date().getHours()
  if (h < 12) return 'Bonjour'
  if (h < 18) return 'Bon après-midi'
  return 'Bonsoir'
}

function fmtDate(d) {
  if (!d) return null
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

// Les onglets qu'on rejoint le plus souvent depuis l'accueil. Les chemins
// correspondent à ALL_TABS dans ProjetLayout.jsx.
const ONGLETS_RAPIDES = [
  { path: 'devis', label: 'Devis' },
  { path: 'equipe', label: 'Équipe' },
  { path: 'deroule', label: 'Déroulé' },
  { path: 'materiel', label: 'Matériel' },
]

const STATUT_LIBELLE = {
  prospect: 'Prospect',
  en_cours: 'En cours',
  termine: 'Terminé',
  archive: 'Archivé',
}

/** Jours avant la prochaine échéance, ou null. */
function joursAvant(date) {
  if (!date) return null
  const n = Math.ceil((new Date(date) - new Date()) / 86400000)
  return n >= 0 ? n : null
}

export default function HomePage() {
  const { profile, org, isInternal, canSeeFinance } = useAuth()

  const [chargement, setChargement] = useState(true)
  const [projets, setProjets] = useState([])
  const [presences, setPresences] = useState([])
  const [stats, setStats] = useState({
    projetsActifs: 0,
    livrables: 0,
    livrablesEnRetard: 0,
    crew: 0,
    crewComplet: true,
    crewIntermittents: 0,
    prochaineEcheance: null,
  })

  const charger = useCallback(async () => {
    setChargement(true)
    try {
      // Les compteurs sont calculés par des requêtes qui leur sont propres.
      // Les dériver de la liste affichée, limitée à huit projets triés par
      // date de modification, donnait « Crew 0 » sur une organisation dont
      // les huit projets les plus récents sont des prospects, pendant que le
      // bloc du dessus annonçait huit contrats non signés. Un compteur qui
      // contredit son voisin est pire qu'un compteur absent.
      // allSettled et non all : si une requête est annulée (le double montage
      // de React en développement, une navigation pendant le chargement), un
      // Promise.all ne se résout jamais et l'accueil reste sur « Chargement »
      // pour toujours. Un compteur manquant vaut mieux qu'une page figée.
      const reponses = await Promise.allSettled([
        supabase
          .from('projects')
          .select(
            'id, title, status, date_debut, date_fin, lieu_text, cover_url, clients(nom_commercial)',
          )
          .eq('org_id', org.id)
          .in('status', ['prospect', 'en_cours'])
          .order('status', { ascending: false })
          .order('updated_at', { ascending: false })
          .limit(6),

        supabase
          .from('projects')
          .select('id', { count: 'exact', head: true })
          .eq('org_id', org.id)
          .eq('status', 'en_cours'),

        // Une seule requête pour le compteur Crew et pour « Sur le terrain ».
        // count exact et limite explicite : PostgREST tronque à 1 000 lignes
        // sans le dire, et un compteur silencieusement plafonné est pire
        // qu'un compteur absent.
        supabase
          .from('projet_membres')
          .select('id, regime, presence_days, projects!inner(id, title, org_id, status)', {
            count: 'exact',
          })
          .eq('projects.org_id', org.id)
          .eq('projects.status', 'en_cours')
          .not('contact_id', 'is', null)
          .order('id', { ascending: true })
          .limit(1000),

        supabase
          .from('livrables')
          .select('id, date_livraison, projects!inner(org_id)')
          .eq('projects.org_id', org.id)
          .is('deleted_at', null)
          .not('statut', 'in', '("livre","archive")'),

        supabase
          .from('projects')
          .select('date_debut')
          .eq('org_id', org.id)
          .eq('status', 'en_cours')
          .gte('date_debut', new Date().toISOString().slice(0, 10))
          .order('date_debut', { ascending: true })
          .limit(1),

        // « Sur le terrain » lit projet_session_membres, la source que lit
        // la Logistique, et non projet_membres.presence_days qui n'en est
        // qu'un miroir : sur un projet dont le miroir est resté en arrière,
        // l'accueil annonçait sept personnes sur le terrain là où la
        // logistique n'en connaissait que quatre.
        supabase
          .from('projet_session_membres')
          .select('membre_id, presence_days, projects!inner(id, title, org_id, status)')
          .eq('projects.org_id', org.id)
          .eq('projects.status', 'en_cours')
          .limit(1000),
      ])

      const lu = (i) => (reponses[i].status === 'fulfilled' ? reponses[i].value : {})
      const { data: projs } = lu(0)
      const { count: nbActifs } = lu(1)
      const { data: membres, count: nbMembres } = lu(2)
      const { data: livrables } = lu(3)
      const { data: prochains } = lu(4)
      const { data: presences } = lu(5)

      const auj = new Date().toISOString().slice(0, 10)
      const enRetard = (livrables || []).filter(
        (l) => l.date_livraison && l.date_livraison < auj,
      ).length

      if (projs) setProjets(projs)
      setPresences(presences || [])
      setStats({
        projetsActifs: nbActifs || 0,
        livrables: livrables?.length || 0,
        livrablesEnRetard: enRetard,
        crew: nbMembres ?? membres?.length ?? 0,
        // Au-delà de mille membres on n'a pas tout : on garde le compte
        // exact, mais on renonce à la proportion plutôt que d'en donner
        // une fausse.
        crewComplet: (membres?.length || 0) === (nbMembres ?? membres?.length ?? 0),
        // Le compteur portait une jauge « 4 avec contrat » sur tout le crew.
        // Elle n'avait pas de sens : un Interne, un Externe ou un
        // prestataire Technique n'a pas de contrat d'intermittence, donc la
        // jauge annonçait un manque qui n'existait pas. Le suivi des
        // contrats est porté par la règle « Aujourd'hui », qui ne regarde
        // que les intermittents ; ici on dit seulement combien ils sont.
        crewIntermittents: (membres || []).filter((m) =>
          String(m.regime || '').startsWith('Intermittent'),
        ).length,
        prochaineEcheance: prochains?.[0]?.date_debut || null,
      })
    } finally {
      setChargement(false)
    }
  }, [org])

  useEffect(() => {
    if (org?.id) charger()
  }, [org, charger])

  const prenom = profile?.full_name?.split(' ')[0] || profile?.prenom || ''
  const jours = joursAvant(stats.prochaineEcheance)

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-end justify-between mb-7">
        <div>
          <h1 className="text-xl font-medium" style={{ color: 'var(--txt)' }}>
            {salutation()}
            {prenom ? `, ${prenom}` : ''}
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--txt-3)' }}>
            {new Date().toLocaleDateString('fr-FR', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </p>
        </div>
        {isInternal && (
          <Button variant="primary" icon={Plus} to="/projets">
            Nouveau projet
          </Button>
        )}
      </div>

      <AujourdhuiBloc orgId={org?.id} />

      <SectionTitle description="Tous projets en cours confondus.">
        Où en est la production
      </SectionTitle>
      {chargement ? (
        <div
          className="mb-8 animate-pulse"
          style={{
            height: 92,
            borderTop: '1px solid var(--brd-sub)',
            borderBottom: '1px solid var(--brd-sub)',
          }}
        />
      ) : (
        <div
          className="bande-chiffres grid grid-cols-2 md:grid-cols-4 mb-8"
          style={{
            borderTop: '1px solid var(--brd-sub)',
            borderBottom: '1px solid var(--brd-sub)',
          }}
        >
          {[
            {
              label: 'Projets',
              value: stats.projetsActifs,
              sub: 'en cours',
            },
            {
              label: 'Crew',
              value: stats.crew,
              sub: !stats.crew
                ? 'personne d\u2019affecté'
                : !stats.crewComplet
                  ? 'sur les projets en cours'
                  : stats.crewIntermittents
                    ? `dont ${stats.crewIntermittents} intermittent${stats.crewIntermittents > 1 ? 's' : ''}`
                    : 'aucun intermittent',
            },
            {
              label: 'Livrables',
              value: stats.livrables,
              valueColor: stats.livrablesEnRetard ? 'var(--orange)' : undefined,
              sub: stats.livrablesEnRetard
                ? `dont ${stats.livrablesEnRetard} en retard`
                : stats.livrables
                  ? 'aucun en retard'
                  : 'aucun en cours',
            },
            {
              label: 'Prochain tournage',
              value: jours != null ? `${jours} j` : '\u2014',
              sub: jours != null ? fmtDate(stats.prochaineEcheance) : 'aucune date posée',
            },
          ].map((m) => (
            <div key={m.label}>
              <MetricCard tone="bare" {...m} />
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <SectionTitle
            count={projets.length || null}
            action={
              projets.length > 0 ? (
                <Button variant="ghost" size="sm" iconRight={ArrowRight} to="/projets">
                  Tous
                </Button>
              ) : null
            }
          >
            Projets ouverts
          </SectionTitle>

          {chargement ? (
            <Card padded={false}>
              <EtatVide>Chargement…</EtatVide>
            </Card>
          ) : projets.length === 0 ? (
            <Card padded={false}>
              <EtatVide
                action={
                  isInternal ? (
                    <Button variant="secondary" size="sm" icon={Plus} to="/projets">
                      Créer un projet
                    </Button>
                  ) : null
                }
              >
                {isInternal ? 'Aucun projet en cours' : 'Aucun projet ne t\u2019est assigné'}
              </EtatVide>
            </Card>
          ) : (
            // Une liste est une liste : des lignes séparées par un filet,
            // pas des cartes espacées. Huit cartes à 60 px d'intervalle
            // poussaient le reste de la page sous la ligne de flottaison
            // pour n'afficher qu'un titre et un client.
            <Card padded={false} className="overflow-hidden">
              {projets.map((p, i) => {
                // Les projets sont triés par statut : on n'écrit la pastille
                // qu'au changement. Six pastilles « Prospect » identiques
                // alignées n'apprennent rien et encombrent la ligne.
                const nouveauStatut = i === 0 || projets[i - 1].status !== p.status
                return (
                  <div key={p.id}>
                    {nouveauStatut && (
                      <div
                        className="px-4 pt-3 pb-1.5 text-[10px] font-medium uppercase tracking-wider"
                        style={{
                          color: 'var(--txt-3)',
                          borderTop: i === 0 ? 'none' : '1px solid var(--brd-sub)',
                        }}
                      >
                        {STATUT_LIBELLE[p.status] || p.status}
                      </div>
                    )}
                    <div
                      className="group flex items-center gap-3 px-4 py-2 transition-colors"
                      style={{ borderTop: nouveauStatut ? 'none' : '1px solid var(--brd-sub)' }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hov)')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      <Link
                        to={`/projets/${p.id}`}
                        className="flex items-center gap-3 flex-1 min-w-0 py-1"
                      >
                        <ProjectAvatar project={p} size={28} rounded="lg" />
                        <div className="min-w-0">
                          <p className="text-sm truncate" style={{ color: 'var(--txt)' }}>
                            {p.title}
                          </p>
                          <p className="text-[11px] truncate" style={{ color: 'var(--txt-3)' }}>
                            {[
                              p.clients?.nom_commercial,
                              p.lieu_text,
                              p.date_debut && `à partir du ${fmtDate(p.date_debut)}`,
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'Pas de date posée'}
                          </p>
                        </div>
                      </Link>

                      {/* Accès direct aux onglets. L'accueil sert surtout à
                          rejoindre un projet, et passer par la fiche pour
                          cliquer ensuite sur un onglet coûtait un clic de
                          plus à chaque fois. Masqué sur téléphone, où la
                          ligne entière mène au projet.

                          Internes seulement : ProjetLayout masque ces onglets
                          aux prestataires selon leurs droits d'outil, et des
                          raccourcis posés ici contourneraient ce filtre. Les
                          rôles internes, eux, le traversent de toute façon. */}
                      {isInternal && (
                        <div className="hidden md:flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                          {ONGLETS_RAPIDES.map((o) => (
                            <Link
                              key={o.path}
                              to={`/projets/${p.id}/${o.path}`}
                              className="text-[11px] px-2 py-1 rounded-md transition-colors"
                              style={{ color: 'var(--txt-2)' }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.background = 'var(--bg-elev)'
                                e.currentTarget.style.color = 'var(--txt)'
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.background = 'transparent'
                                e.currentTarget.style.color = 'var(--txt-2)'
                              }}
                            >
                              {o.label}
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {/* `discret` retire les notifications commerciales. */}
          <NotificationsWidget discret />

          <div>
            <SectionTitle description="Les retards et les quinze jours qui viennent.">
              Deadlines à venir
            </SectionTitle>
            <LivrablesGlobalWidget orgId={org?.id} daysAhead={14} limit={8} />
          </div>

          {isInternal && (
            <div>
              <SectionTitle description="Les jours de tournage qui viennent.">
                Sur le terrain
              </SectionTitle>
              <Card padded={false}>
                <SurLeTerrain membres={presences} />
              </Card>
            </div>
          )}
        </div>
      </div>

      {canSeeFinance && (
        <p
          className="flex items-center gap-2 text-[11px] mt-8 pt-4"
          style={{ color: 'var(--txt-3)', borderTop: '1px solid var(--brd-sub)' }}
        >
          <Lock className="w-3 h-3 shrink-0" />
          <span>
            Marges, factures et budget réel sont dans{' '}
            <Link to="/dashboard" style={{ color: 'var(--blue)' }}>
              Dashboard
            </Link>{' '}
            et{' '}
            <Link to="/compta" style={{ color: 'var(--blue)' }}>
              Compta
            </Link>
            {', hors de cette page qui s\u2019ouvre en réunion.'}
          </span>
        </p>
      )}
    </div>
  )
}
