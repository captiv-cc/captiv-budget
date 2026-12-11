import { describe, it, expect } from 'vitest'
import { payloadPrevision } from './previsionPayload'

const saisie = {
  projectId: 'p1',
  lotId: 'l1',
  devisId: 'd1',
  type: 'acompte',
  montantHT: '10000',
  prevueLe: '2027-01-02',
  bonCommande: 'BC-9',
}
const ctx = { objet: 'PROJET TEST-001 : Festival', tvaPct: 20 }

describe('payloadPrevision', () => {
  it('pose objet, TVA et delai a la creation', () => {
    const p = payloadPrevision(saisie, ctx, null)
    expect(p.objet).toBe('PROJET TEST-001 : Festival')
    expect(p.tva_pct).toBe(20)
    expect(p.delai_paiement).toBe(30)
    expect(p.statut).toBe('planifiee')
    expect(p.date_emission).toBe('2027-01-02')
  })

  it('pose l echeance, pour que la facture puisse etre en retard', () => {
    // Une prevision sans echeance passee en emise n'etait jamais comptee en
    // retard : ni date_envoi ni date_echeance, et isLate exige l'une des deux.
    expect(payloadPrevision(saisie, ctx, null).date_echeance).toBe('2027-02-01')
  })

  it('ne touche ni objet ni TVA ni delai a la modification', () => {
    // Trois champs que cet ecran ne montre pas. Les reecrire efface un objet
    // corrige a la main, un delai negocie et une TVA a 10 %.
    const existante = { id: 'f1', objet: 'Acompte tournage, tranche 1', tva_pct: 10, delai_paiement: 45 }
    const p = payloadPrevision(saisie, ctx, existante)
    expect(p).not.toHaveProperty('objet')
    expect(p).not.toHaveProperty('tva_pct')
    expect(p).not.toHaveProperty('delai_paiement')
  })

  it('calcule l echeance avec le delai deja enregistre a la modification', () => {
    const existante = { id: 'f1', delai_paiement: 45 }
    expect(payloadPrevision(saisie, ctx, existante).date_echeance).toBe('2027-02-16')
  })

  it('n invente pas de devis sur une facture hors lot', () => {
    const p = payloadPrevision({ ...saisie, lotId: '', devisId: 'd1' }, ctx, null)
    expect(p.lot_id).toBeNull()
    expect(p.devis_id).toBeNull()
  })
})
