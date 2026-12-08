import { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import ErrorBoundary from './components/ErrorBoundary'
import ConfirmHost from './components/ConfirmHost'
import RequireRole from './components/guards/RequireRole'
// RequirePermission est disponible (src/components/guards/RequirePermission.jsx)
// pour les futures routes granulaires outil+action — non utilisé pour l'instant.
import Layout from './components/Layout'
import Login from './pages/Login'
import HomePage from './pages/HomePage'
import Dashboard from './pages/Dashboard'
import Projets from './pages/Projets'
import ProjetLayout from './pages/ProjetLayout'
import Clients from './pages/Clients'
import BDD from './pages/BDD'
import Compta from './pages/Compta'
import Embauches from './pages/Embauches'
import Crew from './pages/Contacts'
import DevisPublic from './pages/DevisPublic'
import FicheIntermittent from './pages/FicheIntermittent'
import DevisLotPublic from './pages/DevisLotPublic'

// Page client des plans éditables : embarque tldraw (~460 Ko gzip) → lazy.
const PlanClientView = lazy(() => import('./features/plans/canvas/PlanClientView'))
import CheckSession from './pages/CheckSession'
import RenduSession from './pages/RenduSession'
import LivrableShareSession from './pages/LivrableShareSession'
import EquipeShareSession from './pages/EquipeShareSession'
import DerouleShareSession from './pages/DerouleShareSession'
import MatosShareSession from './pages/MatosShareSession'
import PlansShareSession from './pages/PlansShareSession'
import ProjectShareSession from './pages/ProjectShareSession'
import ProjectShareEquipeSession from './pages/ProjectShareEquipeSession'
import ProjectShareLivrablesSession from './pages/ProjectShareLivrablesSession'
import ProjectShareMaterielSession from './pages/ProjectShareMaterielSession'
import ProjectSharePlansSession from './pages/ProjectSharePlansSession'
import ProjectShareDerouleSession from './pages/ProjectShareDerouleSession'
import ProjectShareLogistiqueV0Session from './pages/ProjectShareLogistiqueV0Session'
import ShareLogistiqueSession from './pages/ShareLogistiqueSession'
import ShareMusiqueAutorSession from './pages/ShareMusiqueAutorSession'
import Unauthorized from './pages/Unauthorized'
import AcceptInvite from './pages/AcceptInvite'
import Settings from './pages/admin/Settings'
import PlanningGlobal from './pages/PlanningGlobal'

// ─── Groupes de rôles (alias lisibles pour les gardes) ──────────────────────
const ROLES_FINANCE = ['admin', 'charge_prod'] // /compta, /dashboard global, /parametres admin
const ROLES_BDD = ['admin', 'charge_prod', 'coordinateur'] // /clients, /crew, /bdd (interne, pas prestataire)

// Onglets projet
import ProjetTab from './pages/tabs/ProjetTab'
import DevisTab from './pages/tabs/DevisTab'
import FacturesTab from './pages/tabs/FacturesTab'
import BudgetReelTab from './pages/tabs/BudgetReelTab'
import DashboardProjetTab from './pages/tabs/DashboardProjetTab'
import EquipeTab from './pages/tabs/EquipeTab'
import PlanningTab from './pages/tabs/PlanningTab'
import DerouleTab from './pages/tabs/DerouleTab'
import LogistiqueTab from './pages/tabs/LogistiqueTab'
import ProductionTab from './pages/tabs/ProductionTab'
import MusiquesTab from './pages/tabs/MusiquesTab'
import ContenusTab from './pages/tabs/ContenusTab'
import ShareContenusSession from './pages/ShareContenusSession'
import MoodboardTab from './pages/tabs/MoodboardTab'
import FeedbackPage from './pages/FeedbackPage'
import LivrablesTab from './pages/tabs/LivrablesTab'
import MaterielTab from './pages/tabs/MaterielTab'
import EmbauchesTab from './pages/tabs/EmbauchesTab'
import PlansTab from './pages/tabs/PlansTab'
import AccessTab from './pages/tabs/AccessTab'

// Pages placeholders (à créer si besoin)
function _Placeholder({ title }) {
  return (
    <div className="flex flex-col items-center justify-center h-full p-12 text-center">
      <p className="text-2xl mb-2">🚧</p>
      <p className="text-sm font-medium" style={{ color: 'var(--txt)' }}>
        {title}
      </p>
      <p className="text-xs mt-1" style={{ color: 'var(--txt-3)' }}>
        Page en cours de construction
      </p>
    </div>
  )
}

function PrivateRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading)
    return (
      <div
        className="flex items-center justify-center h-screen"
        style={{ background: 'var(--bg)' }}
      >
        <div className="flex flex-col items-center gap-3">
          <div
            className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: 'var(--blue)', borderTopColor: 'transparent' }}
          />
          <p className="text-sm" style={{ color: 'var(--txt-3)' }}>
            Chargement…
          </p>
        </div>
      </div>
    )
  return user ? children : <Navigate to="/login" replace />
}

function AppRoutes() {
  return (
    <Routes>
      {/* Public */}
      <Route path="/login" element={<Login />} />
      <Route path="/devis/public/:token" element={<DevisPublic />} />
      {/* La fiche que l'intermittent remplit lui-même. Écriture seule : la
          page ne lit jamais l'annuaire, donc un lien qui circule n'ouvre
          rien. Cf. migration 20261209a. */}
      <Route path="/fiche/:token" element={<FicheIntermittent />} />
      <Route path="/devis/lot/:token" element={<DevisLotPublic />} />
      <Route
        path="/plans/share/:token"
        element={
          <Suspense
            fallback={
              <div
                className="min-h-screen flex items-center justify-center text-sm"
                style={{ background: '#0b0d10', color: 'rgba(255,255,255,0.6)' }}
              >
                Chargement du plan…
              </div>
            }
          >
            <PlanClientView />
          </Suspense>
        }
      />
      {/* Checklist terrain — accès anonyme via token (MAT-10). Le token fait
          authentification : pas de PrivateRoute, ne passe PAS dans Layout. */}
      <Route path="/check/:token" element={<CheckSession />} />
      {/* Checklist terrain — accès authenticated direct (MAT-14). Même UI
          plein écran que /check/:token, mais l'identité vient du user connecté
          (pas de NamePrompt). La RLS + les RPC *_authed vérifient
          can_read_outil('materiel') serveur-side. Hors Layout pour garder
          l'expérience "mode chantier" sans sidebar projet. */}
      <Route
        path="/projets/:id/materiel/check/:versionId?"
        element={
          <PrivateRoute>
            <CheckSession mode="authed" />
          </PrivateRoute>
        }
      />
      {/* Rendu (loueur) — accès anonyme via token (MAT-13C). Mirror
          de /check/:token mais scope phase='rendu'. Un token essais
          ouvert ici provoque une erreur "phase mismatch" décodée en
          UX par RenduSession. */}
      <Route path="/rendu/:token" element={<RenduSession />} />
      {/* Partage public livrables (LIV-24). Vue READ-ONLY simplifiée pour le
          client externe (sans auth). Le payload est filtré côté serveur via
          la RPC share_livrables_fetch (SECURITY DEFINER). Hors Layout app. */}
      <Route path="/share/livrables/:token" element={<LivrableShareSession />} />
      <Route path="/share/equipe/:token" element={<EquipeShareSession />} />
      {/* Partage public déroulé (Vague 2). Vue READ-ONLY filtrée par token,
          show_sensitive contrôle l'exposition des notes internes + coords
          membres. La RPC share_deroule_fetch est SECURITY DEFINER. Hors Layout. */}
      <Route path="/share/deroule/:token" element={<DerouleShareSession />} />
      {/* Partage public matériel (MATOS-SHARE). Vue READ-ONLY filtrée par
          token.config (loueurs, qté, remarques, flags, checklist, photos).
          La RPC share_matos_fetch est SECURITY DEFINER et applique les
          filtres sensibles (numero_reference loueurs jamais exposé, etc.).
          Hors Layout app. */}
      <Route path="/share/materiel/:token" element={<MatosShareSession />} />
      {/* Partage public plans (PLANS-SHARE). Vue READ-ONLY filtrée par
          scope (all/selection) + show_versions toggle. La RPC
          share_plans_fetch (SECURITY DEFINER) applique le filtre. Les
          signed URLs Storage sont générées côté client via une policy
          storage.objects qui n'autorise anon que si un token actif
          existe sur le projet. Hors Layout app. */}
      <Route path="/share/plans/:token" element={<PlansShareSession />} />
      {/* Portail projet (PROJECT-SHARE). Lien public unique qui agrège
          plusieurs sous-pages share (équipe, livrables, …). Le hub liste les
          pages activées pour le token et chaque sous-route délègue le rendu
          aux composants share existants (EquipeShareView / LivrableShareView).
          Les RPC share_projet_*_fetch sont SECURITY DEFINER et appliquent les
          mêmes filtres que les share dédiés. Hors Layout app. */}
      <Route path="/share/projet/:token" element={<ProjectShareSession />} />
      <Route
        path="/share/projet/:token/equipe"
        element={<ProjectShareEquipeSession />}
      />
      <Route
        path="/share/projet/:token/livrables"
        element={<ProjectShareLivrablesSession />}
      />
      <Route
        path="/share/projet/:token/materiel"
        element={<ProjectShareMaterielSession />}
      />
      <Route
        path="/share/projet/:token/plans"
        element={<ProjectSharePlansSession />}
      />
      <Route
        path="/share/projet/:token/deroule"
        element={<ProjectShareDerouleSession />}
      />
      <Route
        path="/share/projet/:token/logistique_v0"
        element={<ProjectShareLogistiqueV0Session />}
      />
      {/* Lien dédié au module Logistique (logistique_share_tokens) — pas de
          hub portail. */}
      <Route
        path="/share/logistique/:token"
        element={<ShareLogistiqueSession />}
      />
      {/* Portail Contenus : suivi photographes (lecture) et équipe festival
          (écriture derrière mot de passe). Cf. 20260821c_contenus_share.sql */}
      <Route path="/share/contenus/:token" element={<ShareContenusSession />} />

      {/* Portail RP autorisations musiques (MUS-7 A3) — lecture-écriture
          limitée via token, sans compte. */}
      <Route
        path="/share/musiques-autor/:token"
        element={<ShareMusiqueAutorSession />}
      />
      {/* Rendu (loueur) — accès authenticated direct. Même patron
          que /projets/:id/materiel/check/:versionId? mais scope rendu. */}
      <Route
        path="/projets/:id/materiel/rendu/:versionId?"
        element={
          <PrivateRoute>
            <RenduSession mode="authed" />
          </PrivateRoute>
        }
      />
      <Route path="/unauthorized" element={<Unauthorized />} />
      <Route path="/accept-invite" element={<AcceptInvite />} />

      {/* Private */}
      <Route
        path="/"
        element={
          <PrivateRoute>
            <Layout />
          </PrivateRoute>
        }
      >
        {/* Accueil par défaut */}
        <Route index element={<Navigate to="/accueil" replace />} />
        <Route path="accueil" element={<HomePage />} />

        {/* Projets — accessible à tous (prestataire voit uniquement les siens, RLS côté ch3B) */}
        <Route path="projets" element={<Projets />} />

        {/* Planning global (PG-1) — vue cross-projets. RLS côté events
            filtre les accès : chacun voit les events des projets où il est
            membre. Pas de garde de rôle : accessible à tous les users. */}
        <Route path="planning" element={<PlanningGlobal />} />

        {/* Base de données — réservé interne (pas prestataire) */}
        <Route
          path="clients"
          element={
            <RequireRole roles={ROLES_BDD}>
              <Clients />
            </RequireRole>
          }
        />
        <Route
          path="crew"
          element={
            <RequireRole roles={ROLES_BDD}>
              <Crew />
            </RequireRole>
          }
        />
        <Route
          path="produits"
          element={
            <RequireRole roles={ROLES_BDD}>
              <BDD />
            </RequireRole>
          }
        />
        <Route
          path="bdd"
          element={
            <RequireRole roles={ROLES_BDD}>
              <BDD />
            </RequireRole>
          }
        />

        {/* Finance — admin et chargé de prod uniquement */}
        <Route
          path="dashboard"
          element={
            <RequireRole roles={ROLES_FINANCE}>
              <Dashboard />
            </RequireRole>
          }
        />
        <Route
          path="compta"
          element={
            <RequireRole roles={ROLES_FINANCE}>
              <Compta />
            </RequireRole>
          }
        />

        {/* Embauches — admin uniquement : la vue d'ensemble expose le coût
            réel et la marge de tous les dossiers. L'onglet projet, lui, passe
            par la clé outil `embauches` et reste ouvrable à un externe. */}
        <Route
          path="embauches"
          element={
            <RequireRole roles={['admin']}>
              <Embauches />
            </RequireRole>
          }
        />

        {/* Admin uniquement */}
        <Route
          path="parametres"
          element={
            <RequireRole roles={['admin']}>
              <Settings />
            </RequireRole>
          }
        />

        {/* Retours / Idées — accessible à tous les users connectés */}
        <Route path="feedback" element={<FeedbackPage />} />

        {/* ── Layout projet avec onglets ─────────────────────────────────── */}
        <Route path="projets/:id" element={<ProjetLayout />}>
          <Route index element={<Navigate to="projet" replace />} />
          <Route path="projet" element={<ProjetTab />} />
          <Route path="devis" element={<DevisTab />} />
          <Route path="devis/:devisId" element={<DevisTab />} />
          <Route path="equipe" element={<EquipeTab />} />
          <Route path="logistique" element={<LogistiqueTab />} />
          <Route path="deroule" element={<DerouleTab />} />
          <Route path="planning" element={<PlanningTab />} />
          <Route path="production" element={<ProductionTab />} />
          <Route path="musiques" element={<MusiquesTab />} />
          <Route path="contenus" element={<ContenusTab />} />
          <Route path="moodboard" element={<MoodboardTab />} />
          <Route path="livrables" element={<LivrablesTab />} />
          <Route path="materiel" element={<MaterielTab />} />
          <Route path="embauches" element={<EmbauchesTab />} />
          <Route path="plans" element={<PlansTab />} />
          <Route path="budget" element={<BudgetReelTab />} />
          <Route path="factures" element={<FacturesTab />} />
          <Route path="dashboard" element={<DashboardProjetTab />} />
          <Route
            path="access"
            element={
              <RequireRole roles={['admin', 'charge_prod']}>
                <AccessTab />
              </RequireRole>
            }
          />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/accueil" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
          <ConfirmHost />
          <Toaster
            position="top-right"
            gutter={8}
            toastOptions={{
              // Styles par défaut appliqués à tous les toasts
              duration: 3500,
              style: {
                background: '#1f2937',
                color: '#f9fafb',
                fontSize: '14px',
                padding: '12px 16px',
                borderRadius: '10px',
                boxShadow: '0 10px 25px -5px rgba(0,0,0,0.2)',
              },
              success: {
                iconTheme: { primary: '#10b981', secondary: '#ecfdf5' },
              },
              error: {
                duration: 5000,
                iconTheme: { primary: '#ef4444', secondary: '#fef2f2' },
              },
            }}
          />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  )
}
