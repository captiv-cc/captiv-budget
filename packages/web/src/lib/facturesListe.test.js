import { describe, it, expect } from 'vitest'
import {
  categorieFacture,
  facturesDuFiltre,
  nomClient,
  libelleProjet,
  CATEGORIES,
} from './facturesListe'

describe('categorieFacture', () => {
  it('classe une facture échue et émise en retard', () => {
    expect(categorieFacture({ statut: 'emise', date_echeance: '2020-01-01' })).toBe('retard')
  })

  it('ne met jamais une réglée ni une annulée en retard', () => {
    expect(categorieFacture({ statut: 'reglee', date_echeance: '2020-01-01' })).toBe('reglee')
    expect(categorieFacture({ statut: 'annulee', date_echeance: '2020-01-01' })).toBe('annulee')
  })

  it('distingue une émise à venir d une planifiée', () => {
    expect(categorieFacture({ statut: 'emise', date_echeance: '2099-01-01' })).toBe('emise')
    expect(categorieFacture({ statut: 'planifiee' })).toBe('planifiee')
  })

  it('ne connaît que les quatre statuts de la base plus le retard dérivé', () => {
    // Compta filtrait sur en_attente, envoyee et brouillon, que la base ignore.
    expect(CATEGORIES.map((c) => c.key)).toEqual([
      'retard',
      'emise',
      'planifiee',
      'reglee',
      'annulee',
    ])
  })

  it('retombe sur planifiee pour un statut hérité', () => {
    expect(categorieFacture({ statut: 'brouillon' })).toBe('planifiee')
  })
})

describe('nomClient', () => {
  it('préfère le client de la facture à celui du projet', () => {
    const f = {
      clients: { nom_commercial: 'Direct' },
      projects: { clients: { nom_commercial: 'Via projet' } },
    }
    expect(nomClient(f)).toBe('Direct')
  })

  it('retombe sur le client du projet', () => {
    expect(nomClient({ projects: { clients: { nom_commercial: 'Via projet' } } })).toBe('Via projet')
  })

  it('rend une chaîne vide quand le client a été supprimé', () => {
    // factures.client_id est ON DELETE SET NULL : la facture survit sans client.
    expect(nomClient({ client_id: null, clients: null, projects: null })).toBe('')
    expect(nomClient({})).toBe('')
  })
})

describe('libelleProjet', () => {
  it('rend le titre du projet', () => {
    expect(libelleProjet({ project_id: 'p1', projects: { title: 'NICOLLIN' } })).toBe('NICOLLIN')
  })

  it('dit « Hors projet » quand il n y a pas de projet', () => {
    expect(libelleProjet({ project_id: null })).toBe('Hors projet')
  })

  it('ne rend jamais une chaîne vide quand le projet existe mais n a pas de titre', () => {
    // Une chaîne vide se lirait comme un bug de chargement.
    expect(libelleProjet({ project_id: 'p1', projects: { title: '' } })).toBe('Projet sans nom')
  })
})

describe('facturesDuFiltre', () => {
  const A = { statut: 'emise', date_echeance: '2099-01-01' } // emise a venir
  const B = { statut: 'emise', date_echeance: '2020-01-01' } // emise echue
  const C = { statut: 'planifiee', date_echeance: '2020-01-01' } // planifiee echue
  const D = { statut: 'reglee', date_echeance: '2020-01-01' }
  const E = { statut: 'annulee' }
  const toutes = [A, B, C, D, E]

  it('rend tout sans filtre', () => {
    expect(facturesDuFiltre(toutes, 'all')).toEqual(toutes)
  })

  it('une tuile et son filtre ne peuvent pas diverger', () => {
    // La tuile « En attente » comptait emise + retard et le clic filtrait sur
    // la seule emise : elle annonçait trois factures et en montrait une.
    // La meme fonction sert aux deux, donc l'ecart ne peut plus exister.
    for (const cle of ['emise', 'retard', 'planifiee', 'reglee', 'annulee']) {
      const liste = facturesDuFiltre(toutes, cle)
      expect(liste.every((f) => categorieFacture(f) === cle)).toBe(true)
    }
  })

  it('ne met une facture que dans une seule categorie', () => {
    const vues = ['retard', 'emise', 'planifiee', 'reglee', 'annulee'].flatMap((c) =>
      facturesDuFiltre(toutes, c),
    )
    expect(vues).toHaveLength(toutes.length)
  })

  it('compte le retard a part de l emise, comme l onglet du projet', () => {
    expect(facturesDuFiltre(toutes, 'emise')).toEqual([A])
    expect(facturesDuFiltre(toutes, 'retard')).toEqual([B, C])
  })

  it('rend une liste vide pour un filtre inconnu plutot que tout', () => {
    expect(facturesDuFiltre(toutes, 'brouillon')).toEqual([])
  })
})
