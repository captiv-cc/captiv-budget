import { describe, it, expect } from 'vitest'
import { cascade } from './budgetReelTotaux'

describe('cascade', () => {
  it('ne compte pas l interne dans les couts externes', () => {
    // Un cout externe sort de la societe. L'interne, non : c'est Hugo.
    // Les additionner fait disparaitre son benefice dans une depense.
    const c = cascade(
      [
        { regime: 'Interne', montant_ht: 800 },
        { regime: 'Technique', montant_ht: 500 },
      ],
      2000,
    )
    expect(c.coutsExternes).toBe(500)
    expect(c.margeBrute).toBe(1500)
    expect(c.interne).toBe(800)
    expect(c.reste).toBe(700)
  })

  it('les deux parts de la marge brute s additionnent a la marge brute', () => {
    const c = cascade(
      [
        { regime: 'Interne', montant_ht: 800 },
        { regime: 'Frais', montant_ht: 120 },
      ],
      2000,
    )
    expect(c.interne + c.reste).toBeCloseTo(c.margeBrute, 9)
  })

  it('un lot entierement interne a zero cout externe', () => {
    // Review Focus 3 : la marge brute egale la vente, et rien ne divise par
    // zero. C'est le bloc Production de Check in Capta, qui affichait
    // « marge 0 % » alors qu'il porte 800 € de benefice.
    const c = cascade([{ regime: 'Interne', montant_ht: 800 }], 800)
    expect(c.coutsExternes).toBe(0)
    expect(c.margeBrute).toBe(800)
    expect(c.interne).toBe(800)
    expect(c.reste).toBe(0)
    expect(c.pctMargeBrute).toBe(1)
  })

  it('rend null et non 100 % quand il n y a pas de vente', () => {
    // Une marge de 100 % sur un cout nul est une donnee manquante qui se lit
    // comme une victoire. L'ecran doit pouvoir dire « pas de donnee ».
    expect(cascade([], 0).pctMargeBrute).toBeNull()
    expect(cascade([{ regime: 'Frais', montant_ht: 0 }], 0).pctMargeBrute).toBeNull()
  })

  it('ignore un montant absent ou illisible plutot que de rendre NaN', () => {
    const c = cascade(
      [
        { regime: 'Frais', montant_ht: null },
        { regime: 'Frais' },
        { regime: 'Frais', montant_ht: 'quarante' },
      ],
      100,
    )
    expect(c.coutsExternes).toBe(0)
    expect(Number.isNaN(c.margeBrute)).toBe(false)
    expect(c.margeBrute).toBe(100)
  })

  it('accepte une liste absente', () => {
    const c = cascade(undefined, 100)
    expect(c.coutsExternes).toBe(0)
    expect(c.margeBrute).toBe(100)
  })

  it('compte une ligne sans regime comme un cout externe', () => {
    // budget_reel.regime est nullable. Une ligne sans regime est une depense
    // tant que rien ne dit qu'elle est interne : se tromper dans ce sens
    // sous-estime la marge, ce qui ne fait perdre d'argent a personne.
    const c = cascade([{ montant_ht: 200 }], 1000)
    expect(c.coutsExternes).toBe(200)
    expect(c.interne).toBe(0)
  })

  it('une marge negative reste negative, sans plancher', () => {
    const c = cascade([{ regime: 'Technique', montant_ht: 1500 }], 1000)
    expect(c.margeBrute).toBe(-500)
    expect(c.reste).toBe(-500)
  })
})
