import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import {
  ROLES,
  INTERNAL_ROLES,
  can as canFn,
  canSee as canSeeFn,
  hasRole as hasRoleFn,
  isInternal as isInternalFn,
  isPrestataire as isPrestataireFn,
} from '../lib/permissions'

const AuthContext = createContext(null)

// Valeurs par défaut pour app_settings, utilisées tant que la BDD n'a
// pas répondu (premier render) et en fallback si la table est vide.
const DEFAULT_APP_SETTINGS = {
  product_name: 'CAPTIV DESK',
  product_tagline: 'La gestion de projets simplifiée',
  product_url: 'https://desk.captiv.cc',
  product_support_email: 'contact@captiv.cc',
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [org, setOrg] = useState(null)
  const [appSettings, setAppSettings] = useState(DEFAULT_APP_SETTINGS)
  const [loading, setLoading] = useState(true)

  // ─── Chargement de app_settings (paramètres produit globaux) ──────────────
  // Catégorie C de MT_RULES : table partagée entre toutes les orgs, lecture
  // publique. Chargée une fois au mount, indépendamment de l'auth (utile pour
  // la page Login qui doit afficher le nom du produit avant connexion).
  useEffect(() => {
    let cancelled = false
    supabase
      .from('app_settings')
      .select('*')
      .eq('key', 'global')
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return
        setAppSettings({ ...DEFAULT_APP_SETTINGS, ...data })
      })
    return () => {
      cancelled = true
    }
  }, [])

  // ─── Chargement du profil ─────────────────────────────────────────────────
  // Depuis chantier 3B, les permissions outil vivent PAR PROJET (project_access
  // + project_access_permissions). On ne charge donc plus rien de global ici —
  // les pages-projet instancient leur propre contexte via useProjectPermissions.
  const loadProfile = useCallback(async (userId) => {
    const { data: prof, error: profErr } = await supabase.from('profiles').select('*').eq('id', userId).single()

    if (profErr) {
      console.error('[Auth] load profile:', profErr)
    }

    if (!prof) {
      setProfile(null)
      setOrg(null)
      return
    }

    setProfile(prof)

    // Organisation
    if (prof.org_id) {
      const { data: orgData, error: orgErr } = await supabase
        .from('organisations')
        .select('*')
        .eq('id', prof.org_id)
        .single()
      if (orgErr) console.error('[Auth] load org:', orgErr)
      if (orgData) setOrg(orgData)
    }
  }, [])

  // ─── Cycle de vie Supabase Auth ───────────────────────────────────────────
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
      if (session?.user) loadProfile(session.user.id).finally(() => setLoading(false))
      else setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      if (session?.user) loadProfile(session.user.id)
      else {
        setProfile(null)
        setOrg(null)
      }
    })

    return () => subscription.unsubscribe()
  }, [loadProfile])

  // ─── API d'authentification (inchangée) ───────────────────────────────────
  async function signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error }
  }

  async function signUp(email, password, fullName) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    })
    return { data, error }
  }

  async function signOut() {
    await supabase.auth.signOut()
    setUser(null)
    setProfile(null)
    setOrg(null)
  }

  async function createOrg(name, siret, email) {
    if (!user) return { error: 'Not authenticated' }

    const { data: newOrg, error: orgErr } = await supabase
      .from('organisations')
      // La table n'a pas de colonne « name » : legal_name est obligatoire,
      // display_name est le nom commercial affiché. Insérer « name »
      // échouait, donc aucune organisation ne pouvait être créée ici.
      .insert({ legal_name: name, display_name: name, siret, email })
      .select()
      .single()

    if (orgErr) return { error: orgErr.message }

    // Insert default cotisation taux
    const { error: cotErr } = await supabase.from('cotisation_config').insert([
      {
        org_id: newOrg.id,
        key: 'Intermittent Technicien',
        value: 0.67,
        label: 'Taux charges patronales IT',
      },
      {
        org_id: newOrg.id,
        key: 'Intermittent Artiste',
        value: 0.67,
        label: 'Taux charges patronales IA',
      },
      { org_id: newOrg.id, key: 'Salarié CDD', value: 0.45, label: 'Taux charges patronales CDD' },
      {
        org_id: newOrg.id,
        key: 'Auto-entrepreneur',
        value: 0,
        label: 'Pas de charges côté client',
      },
      { org_id: newOrg.id, key: 'Prestation facturée', value: 0, label: 'Prestation externe HT' },
    ])
    if (cotErr) {
      console.error('[Auth] cotisation config:', cotErr)
      // Non-blocking: la configuration par défaut peut être recréée plus tard
    }

    // Update profile : créateur = admin par défaut
    const { error: profErr } = await supabase
      .from('profiles')
      .update({ org_id: newOrg.id, role: 'admin' })
      .eq('id', user.id)

    if (profErr) return { error: profErr.message }

    setOrg(newOrg)
    await loadProfile(user.id)
    return { org: newOrg }
  }

  // ─── Dérivés rôle ─────────────────────────────────────────────────────────
  const role = profile?.role || ROLES.COORDINATEUR

  // ─── API rôle (globale, stable) ───────────────────────────────────────────
  // On garde un permCtx "léger" (rôle seul) pour les helpers globaux.
  // Les permissions par outil sont résolues PAR PROJET via useProjectPermissions.
  const permCtx = useMemo(() => ({ role, permissions: {} }), [role])

  // hasRole reste global : c'est une simple comparaison de rôle.
  const hasRole = useCallback((roles) => hasRoleFn(permCtx, roles), [permCtx])

  // can/canSee globaux : bypassent pour les internes, renvoient false pour
  // les prestataires (qui doivent passer par useProjectPermissions). Gardés
  // pour la rétro-compat de certains appels sidebar.
  const can = useCallback((outil, action) => canFn(permCtx, outil, action), [permCtx])
  const canSee = useCallback((outil) => canSeeFn(permCtx, outil), [permCtx])

  // ─── Dérivés legacy (compatibilité ascendante avec le code existant) ─────
  const canSeeFinance = role === 'admin' || role === 'charge_prod'
  const canSeeCrewBudget = INTERNAL_ROLES.includes(role)
  const isAdmin = role === ROLES.ADMIN
  const isChargeProd = role === 'charge_prod'
  const isCoordinateur = role === 'coordinateur'
  const isInternal = isInternalFn(permCtx)
  const isPrestataire = isPrestataireFn(permCtx)

  return (
    <AuthContext.Provider
      value={{
        // État
        user,
        profile,
        org,
        setOrg, // exposé pour les pages admin (Paramètres > Organisation) qui
                // poussent une MAJ optimiste après PATCH sans recharger la session
        appSettings, // paramètres produit globaux (nom, tagline, URLs)
        loading,
        // Rôle
        role,
        isAdmin,
        isChargeProd,
        isCoordinateur,
        isInternal,
        isPrestataire,
        // API rôle / permissions globales (internes uniquement)
        can,
        canSee,
        hasRole,
        // Legacy
        canSeeFinance,
        canSeeCrewBudget,
        // Auth actions
        signIn,
        signUp,
        signOut,
        createOrg,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext)
