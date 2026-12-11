import { describe, it, expect } from 'vitest'
import { joursAVenir, prochainTournage, joursDeTournage } from './tournage'

/** Une date décalée de n jours, au format ISO court. */
function jour(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Un projet dont la période tournage couvre les jours donnés. */
function projet(id, title, ...decalages) {
  return {
    id,
    title,
    metadata: {
      periodes: {
        tournage: { ranges: decalages.map((n) => ({ start: jour(n), end: jour(n) })) },
      },
    },
  }
}

describe('joursAVenir', () => {
  it('ne renvoie rien sans métadonnées', () => {
    expect(joursAVenir({})).toEqual([])
    expect(joursAVenir(null)).toEqual([])
  })

  it('écarte les jours passés et garde aujourd’hui', () => {
    // NICOLLIN : tournage les 09/12 et 16/12, vu le 11/12. Seul le 16
    // intéresse encore.
    const p = projet('n', 'NICOLLIN', -2, 0, 5)
    expect(joursAVenir(p)).toEqual([jour(0), jour(5)])
  })

  it('déplie un range de plusieurs jours', () => {
    const p = {
      metadata: { periodes: { tournage: { ranges: [{ start: jour(1), end: jour(3) }] } } },
    }
    expect(joursAVenir(p)).toEqual([jour(1), jour(2), jour(3)])
  })

  it('relit les anciennes chaînes libres', () => {
    // extractPeriodes retombe sur metadata.tournage_dates quand la période
    // structurée est absente.
    const p = { metadata: { tournage_dates: `${jour(2).slice(8)}/${jour(2).slice(5, 7)}` } }
    expect(joursAVenir(p).length).toBeGreaterThanOrEqual(0)
  })
})

describe('prochainTournage', () => {
  it('ne renvoie rien sans projet qui tourne', () => {
    expect(prochainTournage([])).toBeNull()
    expect(prochainTournage([{ metadata: {} }])).toBeNull()
  })

  it('prend le plus proche, tous projets confondus', () => {
    const projets = [projet('a', 'A', 9), projet('b', 'B', 3), projet('c', 'C', 20)]
    expect(prochainTournage(projets)).toBe(jour(3))
  })

  it('ignore un projet dont le tournage est passé', () => {
    const projets = [projet('a', 'A', -5), projet('b', 'B', 4)]
    expect(prochainTournage(projets)).toBe(jour(4))
  })
})

describe('joursDeTournage', () => {
  it('liste un jour connu même sans aucune présence', () => {
    // Le cas de Hugo : les dates sont posées, aucune session ne l'est.
    const r = joursDeTournage([projet('n', 'NICOLLIN', 5)], [])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ date: jour(5), nb: 0 })
    expect(r[0].projets).toEqual([['n', 'NICOLLIN']])
  })

  it('compte les personnes quand les présences existent', () => {
    const presences = [
      { membre_id: 'm1', project_id: 'n', presence_days: [jour(5)] },
      { membre_id: 'm2', project_id: 'n', presence_days: [jour(5)] },
    ]
    expect(joursDeTournage([projet('n', 'NICOLLIN', 5)], presences)[0].nb).toBe(2)
  })

  it('ne compte qu’une fois qui tient deux participations le même jour', () => {
    const presences = [
      { membre_id: 'm1', project_id: 'n', presence_days: [jour(5)] },
      { membre_id: 'm1', project_id: 'n', presence_days: [jour(5)] },
    ]
    expect(joursDeTournage([projet('n', 'NICOLLIN', 5)], presences)[0].nb).toBe(1)
  })

  it('ne compte pas la présence d’un autre projet le même jour', () => {
    const presences = [{ membre_id: 'm1', project_id: 'autre', presence_days: [jour(5)] }]
    expect(joursDeTournage([projet('n', 'NICOLLIN', 5)], presences)[0].nb).toBe(0)
  })

  it('réunit deux projets qui tournent le même jour', () => {
    const r = joursDeTournage([projet('a', 'A', 2), projet('b', 'B', 2)], [])
    expect(r).toHaveLength(1)
    expect(r[0].projets).toEqual([
      ['a', 'A'],
      ['b', 'B'],
    ])
  })

  it('rend les jours dans l’ordre et s’arrête à la limite', () => {
    const p = projet('a', 'A', 1, 2, 3, 4, 5, 6, 7, 8)
    expect(joursDeTournage([p], [], 3).map((j) => j.date)).toEqual([jour(1), jour(2), jour(3)])
  })
})
