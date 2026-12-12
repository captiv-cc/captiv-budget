import { describe, it, expect } from 'vitest'
import {
  pctFacture,
  resteARepartir,
  pctDepart,
  objetFacture,
  objetSuitBonCommande,
  blocageDepassement,
  montantDepuisPct,
  pctDepuisMontant,
  resteEnEuros,
  montantSolde,
  resteApres,
} from './planFacturation'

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

describe('objetFacture, avec bon de commande', () => {
  it('ajoute le bon de commande entre parentheses', () => {
    expect(objetFacture({ ref_projet: '2612NICO', title: 'NICOLLIN' }, 'PO26-077'))
      .toBe('PROJET 2612NICO : NICOLLIN (BC PO26-077)')
  })

  it("se passe de la reference projet, que la plupart des projets n'ont pas", () => {
    expect(objetFacture({ title: 'CHECK IN x CDISCOUNT' }, 'PO26-077'))
      .toBe('PROJET : CHECK IN x CDISCOUNT (BC PO26-077)')
  })

  it('ne met rien quand le bon de commande est vide', () => {
    expect(objetFacture({ title: 'NICOLLIN' }, '')).toBe('PROJET : NICOLLIN')
    expect(objetFacture({ title: 'NICOLLIN' }, null)).toBe('PROJET : NICOLLIN')
  })

  it('coupe les espaces autour du bon de commande', () => {
    expect(objetFacture({ title: 'NICOLLIN' }, '  PO26-077  '))
      .toBe('PROJET : NICOLLIN (BC PO26-077)')
  })
})

describe('objetSuitBonCommande', () => {
  const projet = { title: 'CHECK IN x CDISCOUNT' }

  it("complete l'objet que personne n'a retouche", () => {
    expect(
      objetSuitBonCommande('PROJET : CHECK IN x CDISCOUNT', projet, '', 'PO26-077'),
    ).toBe('PROJET : CHECK IN x CDISCOUNT (BC PO26-077)')
  })

  it('remplace un ancien bon de commande par le nouveau', () => {
    expect(
      objetSuitBonCommande(
        'PROJET : CHECK IN x CDISCOUNT (BC PO26-001)', projet, 'PO26-001', 'PO26-077',
      ),
    ).toBe('PROJET : CHECK IN x CDISCOUNT (BC PO26-077)')
  })

  it("retire le bon de commande quand on l'efface", () => {
    expect(
      objetSuitBonCommande(
        'PROJET : CHECK IN x CDISCOUNT (BC PO26-001)', projet, 'PO26-001', '',
      ),
    ).toBe('PROJET : CHECK IN x CDISCOUNT')
  })

  it('ne touche jamais a un objet ecrit a la main', () => {
    expect(
      objetSuitBonCommande('Prestation captation festival', projet, '', 'PO26-077'),
    ).toBe('Prestation captation festival')
  })

  it('ne touche a rien hors projet, ou il n\'y a pas d\'objet calculable', () => {
    expect(objetSuitBonCommande('Ma facture', null, '', 'PO26-077')).toBe('Ma facture')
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

describe('les deux unites du montant', () => {
  it('rend null quand il n y a pas de base de calcul', () => {
    expect(pctDepuisMontant(10000, 0)).toBeNull()
    expect(pctDepuisMontant(10000, null)).toBeNull()
    expect(montantDepuisPct(50, 0)).toBeNull()
  })

  it('convertit dans les deux sens, sur l exemple de Hugo', () => {
    expect(pctDepuisMontant(10000, 17783)).toBeCloseTo(56.2, 1)
    expect(montantDepuisPct(30, 17783)).toBeCloseTo(5334.9, 2)
  })

  it('ne plafonne pas le pourcentage a 100', () => {
    expect(pctDepuisMontant(20000, 17783)).toBeCloseTo(112.5, 1)
  })
})

describe('le reste et le solde, en euros', () => {
  it('calcule le reste en euros, jamais par le pourcentage arrondi', () => {
    // 10 000 € sur 17 783 € : le solde est 7 783 €, pas 7 788,95 € que
    // donnerait 43,8 % arrondi au dixieme.
    const factures = [{ id: 'a', montant_ht: 10000, statut: 'emise' }]
    expect(resteEnEuros(factures, 17783)).toBe(7783)
    expect(montantSolde(factures, 17783)).toBe(7783)
  })

  it('exclut les annulees et la facture en cours d edition', () => {
    const factures = [
      { id: 'a', montant_ht: 10000, statut: 'emise' },
      { id: 'b', montant_ht: 5000, statut: 'annulee' },
      { id: 'c', montant_ht: 2000, statut: 'planifiee' },
    ]
    expect(resteEnEuros(factures, 17783, 'c')).toBe(7783)
  })

  it('traverse un avoir sans basculer en depassement', () => {
    const factures = [
      { id: 'a', montant_ht: 10000, statut: 'emise' },
      { id: 'b', montant_ht: -2000, statut: 'emise' },
    ]
    expect(resteEnEuros(factures, 17783)).toBe(9783)
  })

  it('rend le total quand il n y a aucune facture', () => {
    expect(montantSolde([], 17783)).toBe(17783)
  })

  it('survit a une facture hors lot, sans devis de reference', () => {
    // lot_id nul : pas de devis, donc pas de base. Zero, pas NaN.
    expect(resteEnEuros([], 0)).toBe(0)
    expect(montantSolde([], null)).toBe(0)
  })
})

describe('resteApres', () => {
  const base = 17783

  it('compte la facture en cours de saisie', () => {
    // La spec donne cet exemple : 10 000 € saisis sur un devis a 17 783 €,
    // il doit rester 44 %. L'affichage ne bougeait pas pendant la frappe,
    // parce qu'il excluait la facture courante.
    const r = resteApres([], base, null, 10000)
    expect(r.euros).toBe(7783)
    expect(r.pct).toBe(43.8)
  })

  it('retire aussi ce que les autres factures du lot ont deja pris', () => {
    const autres = [{ id: 'a', montant_ht: 5000 }]
    expect(resteApres(autres, base, null, 10000).euros).toBe(2783)
  })

  it('ne compte pas deux fois la facture qu on modifie', () => {
    const factures = [{ id: 'f1', montant_ht: 4000 }]
    expect(resteApres(factures, base, 'f1', 10000).euros).toBe(7783)
  })

  it('passe en negatif quand on depasse, sans plafonner', () => {
    const r = resteApres([], base, null, 20000)
    expect(r.euros).toBeLessThan(0)
    expect(r.pct).toBeLessThan(0)
  })

  it('rend null sans base de calcul', () => {
    expect(resteApres([], 0, null, 1000)).toBeNull()
    expect(resteApres([], null, null, 1000)).toBeNull()
  })

  it('traverse un montant negatif, qui est un avoir', () => {
    expect(resteApres([], base, null, -1000).euros).toBe(18783)
  })
})
