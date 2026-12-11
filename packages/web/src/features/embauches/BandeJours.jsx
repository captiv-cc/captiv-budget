// ════════════════════════════════════════════════════════════════════════════
// BandeJours — qui travaille quand, tous dossiers confondus
// ════════════════════════════════════════════════════════════════════════════
//
// Le seul angle que la vue d'un dossier ne peut pas donner : la même
// personne sur deux dossiers le même jour. Jusqu'ici rien ne le voyait, et
// ça ne se découvrait que le matin du tournage.
//
// Une ligne par intermittent, une case par jour. Rouge = deux dossiers le
// même jour.
//
// Deux lignes ne fusionnent que si elles désignent la MÊME fiche annuaire
// (04/12) : regrouper par nom faisait disparaître les lignes nommées à la
// main, deux « RENFORT 1 » n'étant pas la même personne. Les postes à
// pourvoir ont leur ligne aussi : un trou dans le planning se voit.
// ════════════════════════════════════════════════════════════════════════════

import { useMemo } from 'react'
import { AlertTriangle } from 'lucide-react'
import { estAPourvoir, feriesSet, nomEmbauche } from '../../lib/embauches'

const pad = (n) => String(n).padStart(2, '0')

/** Toutes les dates d'une période, bornes comprises. */
function datesEntre(debutISO, finISO) {
  const out = []
  const [ya, ma, da] = debutISO.split('-').map(Number)
  const fin = finISO
  const curseur = new Date(ya, ma - 1, da)
  for (let garde = 0; garde < 400; garde++) {
    const iso = `${curseur.getFullYear()}-${pad(curseur.getMonth() + 1)}-${pad(curseur.getDate())}`
    if (iso > fin) break
    out.push(iso)
    curseur.setDate(curseur.getDate() + 1)
  }
  return out
}

export default function BandeJours({ lignes = [], bornes, feriesExtra = [], onOuvrirDossier }) {
  const jours = useMemo(
    () => (bornes ? datesEntre(bornes.debut, bornes.fin) : []),
    [bornes],
  )
  const feries = useMemo(() => feriesSet(jours, feriesExtra), [jours, feriesExtra])

  const { personnes, chevauchements } = useMemo(() => {
    const index = new Map()

    for (const { embauche, dossier } of lignes) {
      // Une même personne peut porter deux lignes : on ne la reconnaît que
      // par sa fiche annuaire. Sans fiche, chaque ligne reste la sienne.
      const cle = embauche.contact_id || `ligne:${embauche.id}`
      if (!index.has(cle)) {
        index.set(cle, {
          cle,
          nom: nomEmbauche(embauche),
          ouvert: estAPourvoir(embauche),
          postes: new Set(),
          jours: new Map(),
        })
      }
      const fiche = index.get(cle)
      const poste = embauche.libelle_poste || embauche.poste_france_travail
      if (poste) fiche.postes.add(poste)
      for (const j of embauche.jours || []) {
        if (j.date_jour < bornes.debut || j.date_jour > bornes.fin) continue
        if (!fiche.jours.has(j.date_jour)) fiche.jours.set(j.date_jour, new Map())
        fiche.jours.get(j.date_jour).set(dossier?.id, dossier)
      }
    }

    const liste = [...index.values()]
      .filter((p) => p.jours.size > 0)
      .map((p) => ({ ...p, poste: [...p.postes].join(' · ') }))
      .sort((a, b) => a.nom.localeCompare(b.nom))

    let doubles = 0
    for (const p of liste) {
      for (const dossiers of p.jours.values()) if (dossiers.size > 1) doubles++
    }

    return { personnes: liste, chevauchements: doubles }
  }, [lignes, bornes])

  if (personnes.length === 0) return null

  const largeurCase = 14
  const largeurNom = 200

  return (
    <div
      className="rounded-xl p-3"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--txt-3)' }}>
          Qui travaille quand
        </span>
        {chevauchements > 0 && (
          <span
            className="flex items-center gap-1 text-[11px] font-medium"
            style={{ color: 'var(--red)' }}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            {chevauchements} chevauchement{chevauchements > 1 ? 's' : ''} : la même personne sur
            deux dossiers le même jour
          </span>
        )}
      </div>

      <div className="overflow-x-auto">
        <div style={{ minWidth: largeurNom + jours.length * largeurCase }}>
          {/* Numéros des jours */}
          <div className="flex items-end">
            <div style={{ width: largeurNom }} />
            {jours.map((j) => {
              const d = new Date(`${j}T00:00:00`)
              const dimanche = d.getDay() === 0
              const ferie = feries.has(j)
              return (
                <div
                  key={j}
                  className="text-[10px] text-center tabular-nums"
                  style={{
                    width: largeurCase,
                    color: ferie ? 'var(--amber)' : dimanche ? 'var(--txt-3)' : 'var(--txt-3)',
                    fontWeight: ferie || dimanche ? 700 : 400,
                  }}
                  title={ferie ? 'Férié' : dimanche ? 'Dimanche' : undefined}
                >
                  {j.slice(8)}
                </div>
              )
            })}
          </div>

          {personnes.map((p) => (
            <div key={p.cle} className="flex items-center" style={{ height: 18 }}>
              <div
                className="text-[11px] truncate pr-2"
                style={{ width: largeurNom }}
                title={p.poste ? `${p.nom} · ${p.poste}` : p.nom}
              >
                <span style={{ color: p.ouvert ? 'var(--txt-3)' : 'var(--txt-2)', fontStyle: p.ouvert ? 'italic' : 'normal' }}>
                  {p.nom}
                </span>
                {p.poste && (
                  <span style={{ color: 'var(--txt-3)' }}> · {p.poste}</span>
                )}
              </div>
              {jours.map((j) => {
                const dossiers = p.jours.get(j)
                const d = new Date(`${j}T00:00:00`)
                const repos = d.getDay() === 0 || feries.has(j)
                const conflit = dossiers && dossiers.size > 1
                const noms = dossiers ? [...dossiers.values()].map((d) => d?.nom || 'Dossier') : []
                return (
                  <button
                    key={j}
                    type="button"
                    disabled={!dossiers}
                    onClick={() => {
                      const premier = dossiers ? [...dossiers.values()][0] : null
                      if (premier) onOuvrirDossier?.(premier)
                    }}
                    className="flex items-center justify-center"
                    style={{ width: largeurCase, height: 18 }}
                    title={dossiers ? `${j.slice(8)} : ${noms.join(' + ')}` : undefined}
                  >
                    <span
                      className="rounded-sm"
                      style={{
                        width: largeurCase - 4,
                        height: 12,
                        background: conflit
                          ? 'var(--red)'
                          : dossiers
                            ? 'var(--blue-solid)'
                            : repos
                              ? 'var(--bg-elev)'
                              : 'transparent',
                        border: dossiers ? 'none' : '1px solid var(--brd-sub)',
                      }}
                    />
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
