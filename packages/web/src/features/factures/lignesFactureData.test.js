import { describe, it, expect } from 'vitest'
import { preparerInsert } from './lignesFactureData'

describe('preparerInsert', () => {
  it('attache la facture et renumerote sort_order', () => {
    const out = preparerInsert('f1', [
      { titre: 'B', prix_ht: 10, sort_order: 7 },
      { titre: 'A', prix_ht: 20, sort_order: 2 },
    ])
    expect(out.map((l) => l.sort_order)).toEqual([0, 1])
    expect(out.every((l) => l.facture_id === 'f1')).toBe(true)
  })

  it('ne transmet pas les champs absents de la table', () => {
    const out = preparerInsert('f1', [{ titre: 'A', prix_ht: 1, id: 'vieux', devis_id: 'x' }])
    expect(out[0].id).toBeUndefined()
    expect(out[0].devis_id).toBeUndefined()
  })

  it('met les defauts de la table sur une ligne incomplete', () => {
    const out = preparerInsert('f1', [{ titre: 'A', prix_ht: 5 }])
    expect(out[0].quantite).toBe(1)
    expect(out[0].tva_pct).toBe(20)
  })
})
