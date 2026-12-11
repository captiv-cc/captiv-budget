import { describe, it, expect } from 'vitest'
import { payloadTiers } from './payloadTiers'

describe('payloadTiers', () => {
  it('ne remplit jamais les deux colonnes a la fois', () => {
    // Review Focus 4 : budget_reel_un_seul_tiers refuse les deux. Un payload
    // qui garde l'ancienne valeur en posant la nouvelle serait rejete par la
    // base avec une erreur que l'ecran ne sait pas expliquer.
    expect(payloadTiers({ type: 'fournisseur', id: 'f1' })).toEqual({
      fournisseur_id: 'f1',
      contact_id: null,
    })
    expect(payloadTiers({ type: 'contact', id: 'c1' })).toEqual({
      fournisseur_id: null,
      contact_id: 'c1',
    })
  })

  it('vide les deux colonnes quand on retire le tiers', () => {
    expect(payloadTiers(null)).toEqual({ fournisseur_id: null, contact_id: null })
    expect(payloadTiers({ type: 'sans_tiers', id: null })).toEqual({
      fournisseur_id: null,
      contact_id: null,
    })
  })

  it('porte la nature quand le choix en donne une', () => {
    expect(payloadTiers({ type: 'fournisseur', id: 'f1', nature: 'societe' })).toEqual({
      fournisseur_id: 'f1',
      contact_id: null,
      tiers_nature: 'societe',
    })
  })

  it('refuse une nature hors des quatre valeurs du CHECK', () => {
    // Sinon la base leve un check_violation que l'ecran ne sait pas traduire.
    expect(payloadTiers({ type: 'contact', id: 'c1', nature: 'inventee' })).toEqual({
      fournisseur_id: null,
      contact_id: 'c1',
    })
  })

  it('ignore un identifiant absent plutot que de poser undefined', () => {
    // undefined disparait d'un payload JSON : la colonne ne serait pas mise a
    // jour, et l'ecran afficherait l'ancien tiers apres l'avoir change.
    expect(payloadTiers({ type: 'fournisseur' })).toEqual({
      fournisseur_id: null,
      contact_id: null,
    })
  })
})
