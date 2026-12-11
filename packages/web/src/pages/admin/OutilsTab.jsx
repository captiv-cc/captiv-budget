/**
 * Onglet Outils : les préréglages par type de projet.
 *
 * Pour chaque type de projet, la liste des outils qu'un projet neuf de ce type
 * affiche dans son menu. Les types sont en colonnes, les onglets du projet
 * (ALL_TABS) en lignes. Lecture et écriture sur `org_outils_prereglages`.
 *
 * Règles :
 *   - Pas de ligne pour un type = pas de préréglage, le projet affiche tout.
 *     La colonne apparaît alors entièrement cochée.
 *   - Décocher tous les outils supprime la ligne au lieu d'enregistrer une
 *     liste vide : sinon un projet neuf de ce type n'aurait que le socle.
 *   - Le socle (Projet, Accès) est toujours affiché : case cochée, désactivée,
 *     jamais enregistrée.
 *   - Chaque clic s'enregistre seul, et l'écran ne change qu'après la réponse
 *     de la base. Une écriture que la RLS refuse renvoie error null et zéro
 *     ligne : on la compte comme un échec, rien ne change à l'écran.
 *   - Si le chargement échoue, la grille n'est pas affichée : une grille qui
 *     ne sait pas ce qu'elle montre afficherait « tout coché » et un clic
 *     écraserait le préréglage réellement enregistré.
 *
 * Accessible uniquement aux admins (route gardée via Settings).
 */
import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { notify } from '../../lib/notify'
import { SOCLE, basculer, actionPrereglage } from '../../lib/outils'
import { TYPES_PROJET } from '../../lib/typesProjet'
import { ALL_TABS } from '../ProjetLayout'
import { GROUPS } from '../../components/ProjectSideNav'

export default function OutilsTab() {
  const { org } = useAuth()
  const toutesLesCles = useMemo(() => ALL_TABS.map((t) => t.key), [])
  // Mêmes lignes, même ordre que le panneau Outils d'un projet (ordre de GROUPS).
  const onglets = useMemo(() => {
    const parCle = new Map(ALL_TABS.map((t) => [t.key, t]))
    const ordonnes = GROUPS.flatMap((g) => g.keys.map((k) => parCle.get(k)).filter(Boolean))
    const vus = new Set(ordonnes.map((t) => t.key))
    return [...ordonnes, ...ALL_TABS.filter((t) => !vus.has(t.key))]
  }, [])
  // type_projet -> liste de clés ; un type absent n'a pas de préréglage.
  const [prereglages, setPrereglages] = useState({})
  const [chargement, setChargement] = useState(true)
  const [echec, setEchec] = useState(false)
  const [essai, setEssai] = useState(0)
  const [enCours, setEnCours] = useState(null) // type en cours d'écriture

  useEffect(() => {
    if (!org?.id) {
      setChargement(false)
      setEchec(true)
      return
    }
    let annule = false
    setChargement(true)
    setEchec(false)
    ;(async () => {
      // Au plus huit lignes par organisation (une par type) : très loin des
      // 1 000 lignes où PostgREST tronque.
      const { data, error } = await supabase
        .from('org_outils_prereglages')
        .select('type_projet, outils')
        .eq('org_id', org.id)
      if (annule) return
      if (error) setEchec(true)
      else setPrereglages(Object.fromEntries((data || []).map((r) => [r.type_projet, r.outils || []])))
      setChargement(false)
    })()
    return () => { annule = true }
  }, [org?.id, essai])

  // Liste affichée pour un type : null (aucun préréglage) = tout coché.
  const liste = (type) => prereglages[type] ?? null
  const estCoche = (type, cle) => SOCLE.includes(cle) || liste(type) == null || liste(type).includes(cle)

  async function clic(type, cle) {
    if (SOCLE.includes(cle) || enCours) return
    const avant = liste(type)
    // On ne stocke jamais le socle : il est toujours affiché.
    const apres = basculer(cle, avant, toutesLesCles).filter((c) => !SOCLE.includes(c))
    setEnCours(type)
    try {
      if (actionPrereglage(apres, toutesLesCles) === 'supprimer') {
        // Liste vide ou complète : on supprime la ligne (pas de préréglage =
        // tout afficher), jamais de liste complète figée.
        if (avant != null) {
          const { data, error } = await supabase
            .from('org_outils_prereglages')
            .delete()
            .eq('org_id', org.id)
            .eq('type_projet', type)
            .select('id')
          if (error || !data || data.length === 0) throw new Error('refus')
        }
        setPrereglages((p) => {
          const n = { ...p }
          delete n[type]
          return n
        })
        notify.success(`Plus de préréglage pour ${type} : un projet de ce type affichera tous les outils.`)
      } else {
        const { data, error } = await supabase
          .from('org_outils_prereglages')
          .upsert({ org_id: org.id, type_projet: type, outils: apres }, { onConflict: 'org_id,type_projet' })
          .select('type_projet, outils')
        if (error || !data || data.length === 0) throw new Error('refus')
        setPrereglages((p) => ({ ...p, [type]: data[0].outils || apres }))
      }
    } catch {
      notify.error('La modification n\'a pas été enregistrée.')
    } finally {
      setEnCours(null)
    }
  }

  if (chargement) {
    return (
      <div className="flex items-center justify-center h-40">
        <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--txt-3)' }} />
      </div>
    )
  }

  if (echec) {
    return (
      <div>
        <h2 className="text-base font-semibold" style={{ color: 'var(--txt)' }}>
          Préréglages par type
        </h2>
        <p className="text-xs mt-2" style={{ color: 'var(--txt-3)' }}>
          Les préréglages n&apos;ont pas pu être chargés.
        </p>
        <button
          type="button"
          onClick={() => setEssai((n) => n + 1)}
          className="ui-btn text-xs font-medium rounded-md px-3 mt-3"
          style={{ minHeight: 44, border: '1px solid var(--brd)', color: 'var(--txt)' }}
        >
          Réessayer
        </button>
      </div>
    )
  }

  return (
    <div>
      <h2 className="text-base font-semibold" style={{ color: 'var(--txt)' }}>
        Préréglages par type
      </h2>
      <p className="text-xs mt-1 mb-4" style={{ color: 'var(--txt-3)' }}>
        Les outils cochés sont ceux qu&apos;un nouveau projet de ce type affiche dans son menu. Un type sans
        préréglage affiche tous les outils. Les projets existants ne changent pas.
      </p>

      <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--brd-sub)' }}>
        <table className="text-xs w-full" style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--brd-sub)' }}>
              <th className="text-left font-medium px-3" style={{ color: 'var(--txt-3)', minWidth: 160, height: 44 }}>
                Outil
              </th>
              {TYPES_PROJET.map((type) => (
                <th key={type} className="font-medium px-2" style={{ color: 'var(--txt-2)', minWidth: 96, paddingTop: 6, paddingBottom: 6 }}>
                  {type}
                  <span
                    className="block text-[10px] font-normal"
                    style={{ color: 'var(--txt-3)' }}
                  >
                    {liste(type) == null ? 'Tous les outils' : 'Préréglage'}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {onglets.map((tab) => {
              const socle = SOCLE.includes(tab.key)
              return (
                <tr key={tab.key} style={{ borderBottom: '1px solid var(--brd-sub)' }}>
                  <th
                    scope="row"
                    className="text-left font-normal px-3"
                    style={{ color: socle ? 'var(--txt-3)' : 'var(--txt)', height: 44 }}
                  >
                    {tab.label}
                  </th>
                  {TYPES_PROJET.map((type) => (
                    <td key={type} className="text-center" style={{ height: 44 }}>
                      <label
                        className="flex items-center justify-center"
                        style={{ minHeight: 44, cursor: socle ? 'default' : 'pointer' }}
                      >
                        <input
                          type="checkbox"
                          checked={estCoche(type, tab.key)}
                          disabled={socle || enCours != null}
                          onChange={() => clic(type, tab.key)}
                          aria-label={`${tab.label}, ${type}`}
                          style={{ width: 16, height: 16 }}
                        />
                      </label>
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
