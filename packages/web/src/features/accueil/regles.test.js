import { describe, it, expect } from 'vitest'
import { compterContrats, compterNuits, compterSansHebergement } from './regles'

describe('compterContrats', () => {
  it('ne renvoie rien sans embauche', () => {
    expect(compterContrats([])).toEqual({ aFaire: 0, aSigner: 0, total: 0 })
    expect(compterContrats(null)).toEqual({ aFaire: 0, aSigner: 0, total: 0 })
  })

  it('sépare le contrat à rédiger de celui qui attend une signature', () => {
    // Les deux conditions sont celles d'ATraiter.jsx, pour que l'accueil
    // et l'écran Embauches donnent le même compte.
    const embauches = [
      { id: 'a', contrat_fait: false, contrat_signe: false },
      { id: 'b', contrat_fait: true, contrat_signe: false },
      { id: 'c', contrat_fait: true, contrat_signe: true },
    ]
    expect(compterContrats(embauches)).toEqual({ aFaire: 1, aSigner: 1, total: 2 })
  })

  it('ne compte pas deux fois une ligne à faire ET non signée', () => {
    // Sans contrat rédigé, la signature n'est pas encore un sujet.
    expect(compterContrats([{ id: 'a', contrat_fait: false, contrat_signe: false }])).toEqual({
      aFaire: 1,
      aSigner: 0,
      total: 1,
    })
  })

  it('ne retient rien quand tout est signé', () => {
    const embauches = [
      { id: 'a', contrat_fait: true, contrat_signe: true },
      { id: 'b', contrat_fait: true, contrat_signe: true },
    ]
    expect(compterContrats(embauches).total).toBe(0)
  })

  it('reproduit le « 0/7 signés » de l’écran Embauches', () => {
    // Capture de Hugo : 7 embauches, 6 contrats à faire, 1 à faire signer.
    const embauches = [
      ...Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, contrat_fait: false })),
      { id: 's', contrat_fait: true, contrat_signe: false },
    ]
    expect(compterContrats(embauches)).toEqual({ aFaire: 6, aSigner: 1, total: 7 })
  })
})

describe('compterNuits', () => {
  it('ne compte aucune nuit pour un seul jour', () => {
    expect(compterNuits(['2026-05-07'])).toBe(0)
    expect(compterNuits([])).toBe(0)
    expect(compterNuits(null)).toBe(0)
  })

  it('compte une nuit entre deux jours qui se suivent', () => {
    expect(compterNuits(['2026-05-07', '2026-05-08'])).toBe(1)
  })

  it('ne relie pas deux séjours séparés', () => {
    // 07-08 puis 11-13 : une nuit plus deux, pas quatre.
    expect(
      compterNuits(['2026-05-07', '2026-05-08', '2026-05-11', '2026-05-12', '2026-05-13']),
    ).toBe(3)
  })

  it('se moque de l’ordre et des doublons', () => {
    expect(compterNuits(['2026-05-08', '2026-05-07', '2026-05-08'])).toBe(1)
  })

  it('passe un changement de mois', () => {
    expect(compterNuits(['2026-05-31', '2026-06-01'])).toBe(1)
  })
})

describe('compterSansHebergement', () => {
  const jours = (...d) => d.map((x) => `2026-05-0${x}`)

  it('ignore celui qui ne dort pas sur place', () => {
    const parts = [{ membre_id: 'm1', presence_days: jours(7) }]
    expect(compterSansHebergement(parts, new Set())).toBe(0)
  })

  it('compte celui qui dort sur place sans chambre', () => {
    const parts = [{ membre_id: 'm1', presence_days: jours(7, 8) }]
    expect(compterSansHebergement(parts, new Set())).toBe(1)
  })

  it('n’alerte pas quand la chambre est attribuée', () => {
    const parts = [{ membre_id: 'm1', presence_days: jours(7, 8) }]
    expect(compterSansHebergement(parts, new Set(['m1']))).toBe(0)
  })

  it('réunit les sessions d’un même membre avant de compter', () => {
    // Deux sessions d'un jour chacune, qui se suivent : une nuit.
    const parts = [
      { membre_id: 'm1', presence_days: jours(7) },
      { membre_id: 'm1', presence_days: jours(8) },
    ]
    expect(compterSansHebergement(parts, new Set())).toBe(1)
  })

  it('ne renvoie rien sans participation', () => {
    expect(compterSansHebergement([], new Set())).toBe(0)
    expect(compterSansHebergement(null, new Set())).toBe(0)
  })
})
