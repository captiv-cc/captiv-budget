import { describe, it, expect } from 'vitest'
import {
  categorieFacture,
  facturesDuFiltre,
  facturesFacturees,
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
    expect(facturesDuFiltre(toutes, 'retard')).toEqual([B])
  })

  it('laisse une planifiee echue dans les planifiees', () => {
    // Elle n'est pas partie chez le client, donc il n'est pas en retard de la
    // payer : c'est a nous de l'envoyer.
    expect(facturesDuFiltre(toutes, 'planifiee')).toEqual([C])
  })

  it('rend une liste vide pour un filtre inconnu plutot que tout', () => {
    expect(facturesDuFiltre(toutes, 'brouillon')).toEqual([])
  })
})

describe('facturesFacturees', () => {
  const emise = { statut: 'emise', montant_ttc: 1200 }
  const retard = { statut: 'emise', date_echeance: '2020-01-01', montant_ttc: 600 }
  const reglee = { statut: 'reglee', montant_ttc: 240 }
  const planifiee = { statut: 'planifiee', montant_ttc: 9000 }
  const annulee = { statut: 'annulee', montant_ttc: 5000 }

  it('ne compte pas une planifiee comme facturee', () => {
    // Une planifiee n'est pas partie : l'annoncer dans « Total facturé »
    // gonflait le chiffre de factures que le client n'a jamais reçues.
    expect(facturesFacturees([emise, retard, reglee, planifiee, annulee])).toEqual([
      emise,
      retard,
      reglee,
    ])
  })

  it('ne compte pas une annulee', () => {
    expect(facturesFacturees([annulee])).toEqual([])
  })

  it('accepte une liste absente', () => {
    expect(facturesFacturees()).toEqual([])
  })
})

describe('le filtre « en attente » regroupe ce que le client doit', () => {
  const aVenir = { statut: 'emise', date_echeance: '2099-01-01' }
  const echue = { statut: 'emise', date_echeance: '2020-01-01' }
  const planifiee = { statut: 'planifiee' }
  const reglee = { statut: 'reglee' }
  const toutes = [aVenir, echue, planifiee, reglee]

  it('compte l emise a venir ET l emise echue', () => {
    // Une facture echue reste due : l'exclure faisait dire 7 200 € a Compta
    // quand l'onglet du projet disait 8 640 € sous le meme mot.
    expect(facturesDuFiltre(toutes, 'attente')).toEqual([aVenir, echue])
  })

  it('n y met ni planifiee ni reglee', () => {
    const liste = facturesDuFiltre(toutes, 'attente')
    expect(liste).not.toContain(planifiee)
    expect(liste).not.toContain(reglee)
  })

  it('la tuile et sa liste disent le meme nombre', () => {
    expect(facturesDuFiltre(toutes, 'attente')).toHaveLength(2)
  })
})
