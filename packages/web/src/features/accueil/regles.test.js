import { describe, it, expect } from 'vitest'
import { compterContratsManquants, compterNuits, compterSansHebergement } from './regles'

describe('compterContratsManquants', () => {
  it('ne compte pas une personne deux fois parce qu’elle tient deux postes', () => {
    // Samuel CHIBON tient trois postes sur TEST CAPTIV : c'est un contrat.
    const membres = [
      { id: 'a', contact_id: 'sc', movinmotion_statut: 'a_integrer' },
      { id: 'b', contact_id: 'sc', movinmotion_statut: 'a_integrer' },
      { id: 'c', contact_id: 'sc', movinmotion_statut: null },
    ]
    expect(compterContratsManquants(membres)).toBe(1)
  })

  it('tient la personne pour couverte si un seul de ses postes porte le contrat', () => {
    // Le contrat est à la personne, pas au poste : un second poste laissé
    // à « à intégrer » ne la rend pas sans contrat.
    const membres = [
      { id: 'a', contact_id: 'sc', movinmotion_statut: 'contrat_signe' },
      { id: 'b', contact_id: 'sc', movinmotion_statut: 'a_integrer' },
    ]
    expect(compterContratsManquants(membres)).toBe(0)
  })

  it('n’exige rien d’une personne dont tous les postes sont non applicables', () => {
    const membres = [
      { id: 'a', contact_id: 'sc', movinmotion_statut: 'non_applicable' },
      { id: 'b', contact_id: 'sc', movinmotion_statut: 'non_applicable' },
    ]
    expect(compterContratsManquants(membres)).toBe(0)
  })

  it('respecte le choix « non applicable »', () => {
    expect(
      compterContratsManquants([{ id: 'a', contact_id: 'x', movinmotion_statut: 'non_applicable' }])
    ).toBe(0)
  })

  it('tient le contrat pour signé dès la signature et au-delà', () => {
    const membres = ['contrat_signe', 'paie_en_cours', 'paie_terminee'].map((s, i) => ({
      id: `m${i}`,
      contact_id: `c${i}`,
      movinmotion_statut: s,
    }))
    expect(compterContratsManquants(membres)).toBe(0)
  })

  it('accepte encore l’ancienne case cochée', () => {
    expect(
      compterContratsManquants([
        { id: 'a', contact_id: 'x', movinmotion_statut: null, movinmotion_contrat_ok: true },
      ])
    ).toBe(0)
  })

  it('compte ceux qui ne sont ni signés ni écartés', () => {
    const membres = [
      { id: 'a', contact_id: 'x', movinmotion_statut: 'a_integrer' },
      { id: 'b', contact_id: 'y', movinmotion_statut: 'integre' },
      { id: 'c', contact_id: 'z', movinmotion_statut: null },
    ]
    expect(compterContratsManquants(membres)).toBe(3)
  })

  it('retombe sur la ligne quand le contact manque', () => {
    expect(compterContratsManquants([{ id: 'a', contact_id: null }])).toBe(1)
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
    expect(compterNuits(['2026-05-07', '2026-05-08', '2026-05-11', '2026-05-12', '2026-05-13'])).toBe(3)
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
