import { describe, it, expect } from 'vitest'
import { grouperParJour } from './terrain'

/** Une date décalée de n jours, au format ISO court. */
function jour(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

const projetA = { id: 'a', title: 'Festival' }
const projetB = { id: 'b', title: 'Captation' }

describe('grouperParJour', () => {
  it('ne renvoie rien sans membre', () => {
    expect(grouperParJour([])).toEqual([])
    expect(grouperParJour(null)).toEqual([])
  })

  it('compte les personnes présentes chaque jour', () => {
    const r = grouperParJour([
      { membre_id: 'm1', presence_days: [jour(1), jour(2)], projects: projetA },
      { membre_id: 'm2', presence_days: [jour(1)], projects: projetA },
    ])
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ date: jour(1), nb: 2 })
    expect(r[1]).toMatchObject({ date: jour(2), nb: 1 })
  })

  it('écarte les jours passés mais garde aujourd’hui', () => {
    const r = grouperParJour([
      { membre_id: 'm1', presence_days: [jour(-3), jour(0), jour(1)], projects: projetA },
    ])
    expect(r.map((j) => j.date)).toEqual([jour(0), jour(1)])
  })

  it('réunit plusieurs projets sur un même jour sans les dupliquer', () => {
    const r = grouperParJour([
      { membre_id: 'm1', presence_days: [jour(1)], projects: projetA },
      { membre_id: 'm2', presence_days: [jour(1)], projects: projetB },
      { membre_id: 'm3', presence_days: [jour(1)], projects: projetA },
    ])
    expect(r).toHaveLength(1)
    expect(r[0].nb).toBe(3)
    expect(r[0].projets).toEqual([
      ['a', 'Festival'],
      ['b', 'Captation'],
    ])
  })

  it('rend les jours dans l’ordre et s’arrête à la limite', () => {
    const membres = [
      { membre_id: 'm1', presence_days: [1, 2, 3, 4, 5, 6, 7, 8].map(jour), projects: projetA },
    ]
    const r = grouperParJour(membres, 3)
    expect(r.map((j) => j.date)).toEqual([jour(1), jour(2), jour(3)])
  })

  it('ne compte qu’une fois qui tient deux participations le même jour', () => {
    // Deux sessions qui se chevauchent : une personne sur le terrain,
    // pas deux.
    const r = grouperParJour([
      { membre_id: 'm1', presence_days: [jour(1)], projects: projetA },
      { membre_id: 'm1', presence_days: [jour(1)], projects: projetA },
    ])
    expect(r[0].nb).toBe(1)
  })

  it('supporte un membre sans presence_days ni projet', () => {
    const r = grouperParJour([
      { membre_id: 'm1', presence_days: null, projects: projetA },
      { membre_id: 'm2', presence_days: [jour(1)], projects: null },
    ])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ nb: 1, projets: [] })
  })
})
