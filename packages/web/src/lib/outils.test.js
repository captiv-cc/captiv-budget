import { describe, it, expect } from 'vitest'
import { estAffiche, filtrerOnglets, unionPrereglages, basculer } from './outils'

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
    { type_projet: 'Événement', outils: ['projet', 'deroule'] },
    { type_projet: 'Captation', outils: ['projet', 'musiques'] },
  ]
  it('réunit les listes de plusieurs types, sans doublon', () => {
    expect(unionPrereglages(['Événement', 'Captation'], pre).sort())
      .toEqual(['deroule', 'musiques', 'projet'])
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
      .toEqual(['deroule', 'projet'])
  })
})

describe('basculer', () => {
  const toutes = ['projet', 'devis', 'musiques', 'access']
  it('décocher depuis null matérialise la liste complète moins la clé', () => {
    expect(basculer('musiques', null, toutes).sort()).toEqual(['access', 'devis', 'projet'])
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
