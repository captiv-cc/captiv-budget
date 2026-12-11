import { describe, it, expect } from 'vitest'
import { etatDossier, compterNuits, compterSansHebergement } from './regles'

describe('etatDossier', () => {
  // infosManquantes épargne les postes à pourvoir et réclame email, date de
  // naissance et adresse. Un contact complet ne manque de rien.
  const complet = {
    email: 'x@y.fr',
    date_naissance: '1990-01-01',
    ville: 'Montpellier',
  }

  it('n’exige rien d’un poste encore à pourvoir', () => {
    // estAPourvoir : ni contact, ni nom. Personne n'est dessus, donc il n'y
    // a rien à réclamer, mais le contrat reste à faire.
    const e = [{ id: 'a', contrat_fait: false }]
    expect(etatDossier(e)).toMatchObject({ infos: 0, aFaire: 1 })
  })

  it('ne renvoie rien sans embauche', () => {
    expect(etatDossier([])).toEqual({ infos: 0, aFaire: 0, aSigner: 0, contrats: 0 })
    expect(etatDossier(null)).toEqual({ infos: 0, aFaire: 0, aSigner: 0, contrats: 0 })
  })

  it('sépare le contrat à rédiger de celui qui attend une signature', () => {
    const embauches = [
      { id: 'a', nom: 'Dupont', contact: complet, contrat_fait: false },
      {
        id: 'b',
        libelle_poste: 'Cadreur',
        contact: complet,
        contrat_fait: true,
        contrat_signe: false,
      },
      {
        id: 'c',
        libelle_poste: 'Cadreur',
        contact: complet,
        contrat_fait: true,
        contrat_signe: true,
      },
    ]
    expect(etatDossier(embauches)).toMatchObject({ aFaire: 1, aSigner: 1, contrats: 2 })
  })

  it('ne compte pas deux fois une ligne à rédiger ET non signée', () => {
    // Sans contrat rédigé, la signature n'est pas encore un sujet.
    const e = [{ id: 'a', nom: 'Dupont', contact: complet, contrat_fait: false }]
    expect(etatDossier(e)).toMatchObject({ aFaire: 1, aSigner: 0, contrats: 1 })
  })

  it('compte les fiches incomplètes à part des contrats', () => {
    const embauches = [
      // Contrat signé, mais il manque la date de naissance.
      {
        id: 'a',
        nom: 'Dupont',
        contact: { email: 'x@y.fr', ville: 'Montpellier' },
        contrat_fait: true,
        contrat_signe: true,
      },
    ]
    expect(etatDossier(embauches)).toMatchObject({ infos: 1, contrats: 0 })
  })

  it('reproduit le « 0/7 signés » de l’écran Embauches', () => {
    // Capture de Hugo : 7 embauches, 6 contrats à faire, 1 à faire signer.
    const embauches = [
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `f${i}`,
        nom: 'Dupont',
        contact: complet,
        contrat_fait: false,
      })),
      {
        id: 's',
        libelle_poste: 'Cadreur',
        contact: complet,
        contrat_fait: true,
        contrat_signe: false,
      },
    ]
    expect(etatDossier(embauches)).toMatchObject({ aFaire: 6, aSigner: 1, contrats: 7 })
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
