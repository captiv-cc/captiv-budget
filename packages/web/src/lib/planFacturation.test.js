import { describe, it, expect } from 'vitest'
import { pctFacture, resteARepartir, pctDepart, objetFacture, blocageDepassement } from './planFacturation'

describe('pctFacture', () => {
  it('rend le pourcentage du devis, arrondi au dixieme', () => {
    expect(pctFacture({ montant_ht: 300 }, 1000)).toBe(30)
    expect(pctFacture({ montant_ht: 333 }, 1000)).toBe(33.3)
  })

  it('rend 0 sans devis chiffre', () => {
    expect(pctFacture({ montant_ht: 300 }, 0)).toBe(0)
  })
})

describe('resteARepartir', () => {
  it('somme les pourcentages et rend le reste', () => {
    const r = resteARepartir([{ montant_ht: 300 }, { montant_ht: 400 }], 1000)
    expect(r.pctTotal).toBe(70)
    expect(r.pctReste).toBe(30)
    expect(r.depasse).toBe(false)
  })

  it('exclut les factures annulees', () => {
    const r = resteARepartir(
      [{ montant_ht: 300 }, { montant_ht: 900, statut: 'annulee' }],
      1000,
    )
    expect(r.pctTotal).toBe(30)
  })

  it('signale le depassement et rend un reste negatif', () => {
    const r = resteARepartir([{ montant_ht: 800 }, { montant_ht: 400 }], 1000)
    expect(r.depasse).toBe(true)
    expect(r.pctReste).toBe(-20)
  })

  it('ne depasse pas a exactement 100', () => {
    expect(resteARepartir([{ montant_ht: 1000 }], 1000).depasse).toBe(false)
  })

  it('rend un plan vide sans facture', () => {
    expect(resteARepartir([], 1000)).toEqual({ pctTotal: 0, pctReste: 100, depasse: false })
  })
})

describe('pctDepart', () => {
  it('propose l acompte du devis, et son complement pour le solde', () => {
    expect(pctDepart('acompte', 30)).toBe(30)
    expect(pctDepart('acompte_intermediaire', 30)).toBe(30)
    expect(pctDepart('solde', 30)).toBe(70)
  })

  it('propose 100 pour une facture globale', () => {
    expect(pctDepart('globale', 30)).toBe(100)
  })
})

describe('objetFacture', () => {
  it('nomme le projet par sa reference et son titre', () => {
    expect(objetFacture({ ref_projet: '2612NICO', title: 'NICOLLIN' }))
      .toBe('PROJET 2612NICO : NICOLLIN')
  })

  it('omet la reference quand le projet n en a pas', () => {
    expect(objetFacture({ title: 'NICOLLIN' })).toBe('PROJET : NICOLLIN')
  })

  it('rend une chaine vide sans projet', () => {
    expect(objetFacture(null)).toBe('')
  })
})

describe('blocage du depassement', () => {
  it('bloque la facture qui fait franchir les 100 %', () => {
    const autres = [{ montant_ht: 50, statut: 'emise' }]
    expect(blocageDepassement(autres, { montant_ht: 60 }, 100)).toBe(true)
  })

  it('ne bloque pas celle qui laisse le total sous 100 %', () => {
    const autres = [{ montant_ht: 50, statut: 'emise' }]
    expect(blocageDepassement(autres, { montant_ht: 40 }, 100)).toBe(false)
  })

  it('ne condamne pas la modale d un lot deja au-dessus de 100 %', () => {
    // Donnees anciennes : les autres factures depassent deja a elles seules.
    // Interdire d enregistrer rendrait inaccessibles le numero Qonto, la date
    // de reglement et les notes de chacune d elles.
    const autres = [{ montant_ht: 120, statut: 'emise' }]
    expect(blocageDepassement(autres, { montant_ht: 10 }, 100)).toBe(false)
  })

  it('ne bloque rien sans total de devis', () => {
    expect(blocageDepassement([{ montant_ht: 500 }], { montant_ht: 500 }, 0)).toBe(false)
  })
})
