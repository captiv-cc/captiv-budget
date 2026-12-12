import { describe, it, expect, vi, beforeEach } from 'vitest'

// Journal des appels : on veut prouver l'ORDRE des requetes, pas leur contenu.
const journal = []
let echecInsert = null
let existantes = [{ id: 'vieille-1' }, { id: 'vieille-2' }]

// Faux client PostgREST : chainable, et chaque operation terminale journalise
// puis rend la forme { data, error } que le code attend.
vi.mock('../../lib/supabase', () => {
  const chaine = (resultat) => {
    const o = {}
    for (const m of ['select', 'eq', 'order', 'in', 'range']) {
      o[m] = () => (m === 'range' ? Promise.resolve(resultat()) : o)
    }
    o.then = (f) => Promise.resolve(resultat()).then(f)
    return o
  }
  return {
    supabase: {
      from: () => ({
        select: () => chaine(() => ({ data: existantes, error: null })).select(),
        insert: () => {
          journal.push('insert')
          return Promise.resolve({ error: echecInsert })
        },
        delete: () => {
          const o = chaine(() => {
            journal.push('delete')
            return { error: null }
          })
          return o
        },
      }),
    },
  }
})

const { preparerInsert, remplacerLignes } = await import('./lignesFactureData')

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

describe('remplacerLignes', () => {
  beforeEach(() => {
    journal.length = 0
    echecInsert = null
    existantes = [{ id: 'vieille-1' }, { id: 'vieille-2' }]
  })

  it('insere avant de supprimer', () => {
    // PostgREST n'offre pas de transaction. Supprimer d'abord, c'est accepter
    // qu'une coupure entre les deux requetes laisse la facture sans lignes.
    return remplacerLignes('f1', [{ titre: 'A', prix_ht: 10 }]).then(() => {
      expect(journal).toEqual(['insert', 'delete'])
    })
  })

  it('ne supprime rien quand l insert echoue', async () => {
    echecInsert = { message: 'tva_pct hors bornes' }
    await expect(remplacerLignes('f1', [{ titre: 'A', prix_ht: 10 }])).rejects.toBeTruthy()
    expect(journal).toEqual(['insert'])
  })

  it('supprime bien quand la nouvelle liste est vide', async () => {
    await remplacerLignes('f1', [])
    expect(journal).toEqual(['delete'])
  })
})
