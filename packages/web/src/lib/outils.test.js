import { describe, it, expect, vi } from 'vitest'
import { estAffiche, filtrerOnglets, unionPrereglages, basculer, estComplet, actionPrereglage, appliquerPrereglage } from './outils'

describe('estAffiche', () => {
  it('null affiche tout', () => {
    expect(estAffiche('musiques', null)).toBe(true)
  })
  it('une liste vide n’affiche que le socle', () => {
    expect(estAffiche('projet', [])).toBe(true)
    expect(estAffiche('access', [])).toBe(true)
    expect(estAffiche('musiques', [])).toBe(false)
  })
  it('le socle s’affiche même absent de la liste', () => {
    expect(estAffiche('projet', ['devis'])).toBe(true)
  })
  it('une clé inconnue dans la liste n’empêche rien', () => {
    expect(estAffiche('devis', ['devis', 'onglet_supprime'])).toBe(true)
  })
})

describe('filtrerOnglets', () => {
  const tabs = [{ key: 'projet' }, { key: 'devis' }, { key: 'musiques' }]
  it('garde l’onglet ouvert même masqué, à sa place, et le marque', () => {
    const r = filtrerOnglets(tabs, ['projet', 'musiques'], 'devis')
    expect(r.map((t) => t.key)).toEqual(['projet', 'devis', 'musiques'])
    expect(r.find((t) => t.key === 'devis').masque).toBe(true)
  })
  it('ne marque pas un onglet affiché', () => {
    expect(filtrerOnglets(tabs, null, 'devis').every((t) => !t.masque)).toBe(true)
  })
  it('sans onglet actif, masqué veut dire absent', () => {
    expect(filtrerOnglets(tabs, ['projet'], null).map((t) => t.key)).toEqual(['projet'])
  })
})

describe('unionPrereglages', () => {
  const pre = [
    { type_projet: 'Événement', outils: ['devis', 'deroule'] },
    { type_projet: 'Captation', outils: ['devis', 'musiques'] },
  ]
  it('réunit les listes de plusieurs types, sans doublon', () => {
    expect(unionPrereglages(['Événement', 'Captation'], pre).sort())
      .toEqual(['deroule', 'devis', 'musiques'].sort())
  })
  it('sans type, pas de préréglage', () => {
    expect(unionPrereglages(null, pre)).toBeNull()
    expect(unionPrereglages([], pre)).toBeNull()
  })
  it('un type sans préréglage ne donne pas de liste', () => {
    expect(unionPrereglages(['Fiction'], pre)).toBeNull()
  })
  it('un type connu et un type sans réglage donnent la liste du premier', () => {
    expect(unionPrereglages(['Événement', 'Fiction'], pre).sort())
      .toEqual(['deroule', 'devis'].sort())
  })
})

describe('basculer', () => {
  const toutes = ['projet', 'devis', 'musiques', 'access']
  it('décocher depuis null matérialise les clés hors socle moins la clé', () => {
    expect(basculer('musiques', null, toutes)).toEqual(['devis'])
  })
  it('depuis null, aucune clé du socle n’est produite', () => {
    const res = basculer('devis', null, toutes)
    expect(res).not.toContain('projet')
    expect(res).not.toContain('access')
  })
  it('le socle ne se décoche pas : la liste revient inchangée', () => {
    expect(basculer('projet', null, toutes)).toBeNull()
    expect(basculer('access', ['devis'], toutes)).toEqual(['devis'])
    expect(basculer('projet', [], toutes)).toEqual([])
  })
  it('décocher une clé présente la retire', () => {
    expect(basculer('musiques', ['projet', 'musiques'], toutes)).toEqual(['projet'])
  })
  it('cocher une clé absente l’ajoute, sans doublon', () => {
    expect(basculer('musiques', ['projet'], toutes).sort())
      .toEqual(['musiques', 'projet'])
  })
})

describe('estComplet', () => {
  const toutes = ['projet', 'devis', 'musiques', 'access']
  it('null n’est pas une liste', () => {
    expect(estComplet(null, toutes)).toBe(false)
  })
  it('une liste sans socle mais avec tous les autres outils revient à null', () => {
    expect(estComplet(['devis', 'musiques'], toutes)).toBe(true)
  })
  it('une liste stockée avec le socle revient aussi à null', () => {
    expect(estComplet(['projet', 'devis', 'musiques', 'access'], toutes)).toBe(true)
  })
  it('un outil manquant empêche le retour à null', () => {
    expect(estComplet(['projet', 'devis', 'access'], toutes)).toBe(false)
    expect(estComplet([], toutes)).toBe(false)
  })
  it('cocher tout après un décochage depuis null redonne un ensemble complet', () => {
    const decoche = basculer('musiques', null, toutes)
    expect(estComplet(basculer('musiques', decoche, toutes), toutes)).toBe(true)
  })
})

describe('actionPrereglage', () => {
  const toutes = ['projet', 'devis', 'musiques', 'access']
  it('décocher puis recocher depuis « aucun préréglage » supprime la ligne', () => {
    const decoche = basculer('musiques', null, toutes)
    expect(actionPrereglage(decoche, toutes)).toBe('ecrire')
    expect(actionPrereglage(basculer('musiques', decoche, toutes), toutes)).toBe('supprimer')
  })
  it('une liste vide supprime la ligne', () => {
    expect(actionPrereglage([], toutes)).toBe('supprimer')
  })
})

describe('unionPrereglages et socle', () => {
  it('filtre le socle d’une ligne héritée', () => {
    expect(unionPrereglages(['A'], [{ type_projet: 'A', outils: ['projet', 'devis', 'access'] }])).toEqual(['devis'])
  })
})

// Client simulé : lecture des préréglages puis update().eq().select().
function faux({ lecture, ecriture, leve } = {}) {
  const update = vi.fn()
  const client = {
    from: (table) => {
      if (leve) throw new Error('boum')
      if (table === 'org_outils_prereglages') {
        return { select: () => ({ eq: async () => lecture }) }
      }
      return {
        update: (v) => {
          update(v)
          return { eq: () => ({ select: async () => ecriture }) }
        },
      }
    },
  }
  return { client, update }
}

describe('appliquerPrereglage', () => {
  const prereglages = [{ type_projet: 'Événement', outils: ['devis'] }]

  it('écrit l’union et renvoie ok', async () => {
    const { client, update } = faux({
      lecture: { data: prereglages, error: null },
      ecriture: { data: [{ id: 'p1' }], error: null },
    })
    expect(await appliquerPrereglage(client, 'o1', 'p1', ['Événement'])).toBe('ok')
    expect(update).toHaveBeenCalledWith({ outils_actifs: ['devis'] })
  })
  it('aucun préréglage correspondant : rien n’est écrit', async () => {
    const { client, update } = faux({ lecture: { data: prereglages, error: null } })
    expect(await appliquerPrereglage(client, 'o1', 'p1', ['Clip'])).toBe('aucun')
    expect(update).not.toHaveBeenCalled()
  })
  it('sans organisation ou sans type : aucun, sans requête', async () => {
    const { client } = faux({ leve: true })
    expect(await appliquerPrereglage(client, undefined, 'p1', ['Événement'])).toBe('aucun')
    expect(await appliquerPrereglage(client, 'o1', 'p1', [])).toBe('aucun')
  })
  it('lecture en erreur : echec, ne lève pas', async () => {
    const { client, update } = faux({ lecture: { data: null, error: { message: 'x' } } })
    expect(await appliquerPrereglage(client, 'o1', 'p1', ['Événement'])).toBe('echec')
    expect(update).not.toHaveBeenCalled()
  })
  it('écriture en erreur : echec', async () => {
    const { client } = faux({
      lecture: { data: prereglages, error: null },
      ecriture: { data: null, error: { message: 'x' } },
    })
    expect(await appliquerPrereglage(client, 'o1', 'p1', ['Événement'])).toBe('echec')
  })
  it('zéro ligne modifiée : echec', async () => {
    const { client } = faux({
      lecture: { data: prereglages, error: null },
      ecriture: { data: [], error: null },
    })
    expect(await appliquerPrereglage(client, 'o1', 'p1', ['Événement'])).toBe('echec')
  })
  it('le client qui lève : echec, ne lève pas', async () => {
    const { client } = faux({ leve: true })
    expect(await appliquerPrereglage(client, 'o1', 'p1', ['Événement'])).toBe('echec')
  })
})
