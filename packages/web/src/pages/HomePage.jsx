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
    livrablesEnRetard: 0,
    crew: 0,
    crewConfirmes: 0,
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
      const [
        { data: projs },
        { count: nbActifs },
        { data: membres },
        { data: livrables },
        { data: prochains },
      ] = await Promise.all([
        supabase
          .from('projects')
          .select(
            'id, title, status, date_debut, date_fin, lieu_text, cover_url, clients(nom_commercial)'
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

        supabase
          .from('projet_membres')
          .select('id, movinmotion_contrat_ok, projects!inner(org_id, status)')
          .eq('projects.org_id', org.id)
          .eq('projects.status', 'en_cours')
          .not('contact_id', 'is', null),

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
      ])

      const auj = new Date().toISOString().slice(0, 10)
      const enRetard = (livrables || []).filter(
        (l) => l.date_livraison && l.date_livraison < auj
      ).length

      setProjets(projs || [])
      setStats({
        projetsActifs: nbActifs || 0,
        livrables: livrables?.length || 0,
        livrablesEnRetard: enRetard,
        crew: membres?.length || 0,
        crewConfirmes: (membres || []).filter((m) => m.movinmotion_contrat_ok).length,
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
          <MetricCard tone="dark" label="Projets" value={stats.projetsActifs} sub="en cours" />
          <MetricCard
            tone="dark"
            label="Crew"
            value={stats.crew}
            progress={stats.crew ? stats.crewConfirmes / stats.crew : null}
            sub={stats.crew ? `${stats.crewConfirmes} avec contrat` : 'personne d\u2019affecté'}
          />
          <MetricCard
            tone="dark"
            label="Livrables"
            value={stats.livrables}
            valueColor={stats.livrablesEnRetard ? 'var(--orange)' : undefined}
            sub={
              stats.livrablesEnRetard
                ? `dont ${stats.livrablesEnRetard} en retard`
                : stats.livrables
                  ? 'aucun en retard'
                  : 'aucun en cours'
            }
          />
          <MetricCard
            tone="dark"
            label="Prochain tournage"
            value={jours != null ? `${jours} j` : '\u2014'}
            sub={jours != null ? fmtDate(stats.prochaineEcheance) : 'aucune date posée'}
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
            Projets ouverts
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
            // Une liste est une liste : des lignes séparées par un filet,
            // pas des cartes espacées. Huit cartes à 60 px d'intervalle
            // poussaient le reste de la page sous la ligne de flottaison
            // pour n'afficher qu'un titre et un client.
            <Card padded={false} className="overflow-hidden">
              {projets.map((p, i) => (
                <Link
                  key={p.id}
                  to={`/projets/${p.id}`}
                  className="flex items-center gap-3 px-4 py-2.5 transition-colors"
                  style={{ borderTop: i === 0 ? 'none' : '1px solid var(--brd-sub)' }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hov)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  <ProjectAvatar project={p} size={28} rounded="lg" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] truncate" style={{ color: 'var(--txt)' }}>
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
                  <Badge tone={STATUT_TON[p.status] || 'neutral'}>
                    {STATUT_LIBELLE[p.status] || p.status}
                  </Badge>
                </Link>
              ))}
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
