import { describe, it, expect } from 'vitest'
import { categorieFacture, nomClient, libelleProjet, CATEGORIES } from './facturesListe'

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
