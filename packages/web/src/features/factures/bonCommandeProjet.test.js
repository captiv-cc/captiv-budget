import { describe, it, expect } from 'vitest'
import {
  ecrireBonCommandeProjet,
  messageBonCommande,
} from './bonCommandeProjet'

/** Un faux client Supabase qui rend ce qu'on lui dit de rendre. */
function client(reponse) {
  const chaine = {
    from: () => chaine,
    update: () => chaine,
    eq: () => chaine,
    select: () => Promise.resolve(reponse),
  }
  return chaine
}

describe('ecrireBonCommandeProjet', () => {
  it('ecrit quand la base rend la ligne', async () => {
    const v = await ecrireBonCommandeProjet(client({ data: [{ id: 'p1' }] }), 'p1', 'BC-9', 'BC-1')
    expect(v).toBe('ecrit')
  })

  it('voit le refus silencieux, zero ligne et aucune erreur', async () => {
    // Le piege : PostgREST ne leve rien quand la policy refuse. Tester
    // `error` seul laisserait croire que c'est passe.
    const v = await ecrireBonCommandeProjet(client({ data: [], error: null }), 'p1', 'BC-9', 'BC-1')
    expect(v).toBe('refuse')
  })

  it('voit le refus bruyant', async () => {
    const v = await ecrireBonCommandeProjet(
      client({ data: null, error: { code: '42501' } }),
      'p1',
      'BC-9',
      'BC-1',
    )
    expect(v).toBe('refuse')
  })

  it('n ecrit rien quand la valeur ne change pas', async () => {
    const jamais = { from: () => { throw new Error('la base ne doit pas etre appelee') } }
    expect(await ecrireBonCommandeProjet(jamais, 'p1', 'BC-1', 'BC-1')).toBe('inchange')
    expect(await ecrireBonCommandeProjet(jamais, 'p1', '', null)).toBe('inchange')
  })

  it('n ecrit rien sans projet', async () => {
    const jamais = { from: () => { throw new Error('la base ne doit pas etre appelee') } }
    expect(await ecrireBonCommandeProjet(jamais, null, 'BC-9', null)).toBe('inchange')
  })
})

describe('messageBonCommande', () => {
  it('ne dit rien quand tout va bien', () => {
    expect(messageBonCommande('ecrit')).toBe('')
    expect(messageBonCommande('inchange')).toBe('')
  })

  it('dit pourquoi le projet n a pas bouge', () => {
    const m = messageBonCommande('refuse')
    expect(m).toContain('enregistré sur la facture')
    expect(m).toContain('infos du projet')
    expect(m).not.toContain('—')
  })
})
