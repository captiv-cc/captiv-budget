import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import ProjectAvatar from '../features/projets/components/ProjectAvatar'
import LivrablesGlobalWidget from '../features/livrables/components/LivrablesGlobalWidget'
import NotificationsWidget from '../components/NotificationsWidget'
import AujourdhuiBloc from '../features/accueil/AujourdhuiBloc'
import { Button, Card, MetricCard, Badge, SectionTitle } from '../components/ui'
import { FolderOpen, Users, Plus, ArrowRight, Lock } from 'lucide-react'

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

const STATUT_TON = { prospect: 'orange', en_cours: 'green', termine: 'blue', archive: 'neutral' }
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
  const [stats, setStats] = useState({
    projetsActifs: 0,
    livrables: 0,
    crew: 0,
    crewConfirmes: 0,
    prochaineEcheance: null,
  })

  const charger = useCallback(async () => {
    setChargement(true)
    try {
      const { data: projs } = await supabase
        .from('projects')
        .select(
          'id, title, status, date_debut, date_fin, lieu_text, cover_url, clients(nom_commercial)'
        )
        .eq('org_id', org.id)
        .in('status', ['prospect', 'en_cours'])
        .order('updated_at', { ascending: false })
        .limit(8)

      const { count: nbActifs } = await supabase
        .from('projects')
        .select('id', { count: 'exact', head: true })
        .eq('org_id', org.id)
        .eq('status', 'en_cours')

      // Livrables encore ouverts. Cohérent avec LIVRABLE_STATUTS_TERMINES.
      const { count: nbLivrables } = await supabase
        .from('livrables')
        .select('id', { count: 'exact', head: true })
        .is('deleted_at', null)
        .not('statut', 'in', '("livre","archive")')

      // Crew : le nombre de personnes affectées aux projets en cours, et
      // combien ont leur contrat. Un nombre seul ne dit rien, il lui faut
      // sa référence.
      const idsEnCours = (projs || []).filter((p) => p.status === 'en_cours').map((p) => p.id)
      let crew = 0
      let crewConfirmes = 0
      if (idsEnCours.length) {
        const { data: membres } = await supabase
          .from('projet_membres')
          .select('id, movinmotion_contrat_ok')
          .in('project_id', idsEnCours)
          .not('contact_id', 'is', null)
        crew = membres?.length || 0
        crewConfirmes = (membres || []).filter((m) => m.movinmotion_contrat_ok).length
      }

      const prochaine = (projs || [])
        .map((p) => p.date_debut)
        .filter((d) => joursAvant(d) != null)
        .sort()[0]

      setProjets(projs || [])
      setStats({
        projetsActifs: nbActifs || 0,
        livrables: nbLivrables || 0,
        crew,
        crewConfirmes,
        prochaineEcheance: prochaine || null,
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
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mb-7">
          {[...Array(4)].map((_, i) => (
            <div
              key={i}
              className="rounded-xl animate-pulse"
              style={{ background: 'var(--bg-surf)', height: 96 }}
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mb-7">
          <MetricCard label="Projets" value={stats.projetsActifs} sub="en cours" />
          <MetricCard
            label="Crew"
            value={stats.crew}
            progress={stats.crew ? stats.crewConfirmes / stats.crew : null}
            sub={stats.crew ? `${stats.crewConfirmes} avec contrat` : 'aucun affecté'}
          />
          <MetricCard
            label="Livrables"
            value={stats.livrables}
            sub={stats.livrables ? 'en cours' : 'aucun en attente'}
          />
          <MetricCard
            label="Prochaine échéance"
            value={jours != null ? `${jours} j` : '—'}
            sub={jours != null ? `début ${fmtDate(stats.prochaineEcheance)}` : 'rien de planifié'}
          />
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
            Projets en cours
          </SectionTitle>

          {chargement ? (
            <Card className="text-center text-sm" style={{ color: 'var(--txt-3)', padding: 32 }}>
              Chargement
            </Card>
          ) : projets.length === 0 ? (
            <Card className="text-center" style={{ padding: 40 }}>
              <FolderOpen className="w-9 h-9 mx-auto mb-3" style={{ color: 'var(--txt-3)' }} />
              <p className="text-sm" style={{ color: 'var(--txt-3)' }}>
                {isInternal ? 'Aucun projet en cours' : 'Aucun projet ne t’est assigné'}
              </p>
              {isInternal && (
                <Button variant="secondary" size="sm" icon={Plus} to="/projets" className="mt-4">
                  Créer un projet
                </Button>
              )}
            </Card>
          ) : (
            <div className="flex flex-col gap-2">
              {projets.map((p) => (
                <Link key={p.id} to={`/projets/${p.id}`} className="block">
                  <Card
                    tone="light"
                    className="flex items-center gap-3"
                    style={{ padding: '13px 15px' }}
                  >
                    <ProjectAvatar project={p} size={30} rounded="lg" />
                    <div className="flex-1 min-w-0">
                      <p
                        className="text-[13px] truncate"
                        style={{ color: 'var(--card-lt-txt)' }}
                      >
                        {p.title}
                      </p>
                      <p
                        className="text-[11px] truncate"
                        style={{ color: 'var(--card-lt-txt-2)' }}
                      >
                        {[
                          p.clients?.nom_commercial,
                          p.lieu_text,
                          p.date_debut && `à partir du ${fmtDate(p.date_debut)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Pas encore de date'}
                      </p>
                    </div>
                    <Badge tone={STATUT_TON[p.status] || 'neutral'} on="light">
                      {STATUT_LIBELLE[p.status] || p.status}
                    </Badge>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-6">
          {/* `discret` retire les notifications commerciales. */}
          <NotificationsWidget discret />

          <div>
            <SectionTitle description="Les quinze jours qui viennent.">
              Deadlines à venir
            </SectionTitle>
            <LivrablesGlobalWidget orgId={org?.id} daysAhead={14} limit={8} />
          </div>

          <div>
            <SectionTitle>Raccourcis</SectionTitle>
            <div className="flex flex-col gap-2">
              {isInternal ? (
                <>
                  <Button variant="secondary" icon={FolderOpen} to="/projets" className="justify-start">
                    Projets
                  </Button>
                  <Button variant="secondary" icon={Users} to="/crew" className="justify-start">
                    Crew
                  </Button>
                </>
              ) : (
                <Button variant="secondary" icon={FolderOpen} to="/projets" className="justify-start">
                  Mes projets
                </Button>
              )}
            </div>
          </div>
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
