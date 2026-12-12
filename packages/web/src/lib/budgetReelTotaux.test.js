import { describe, it, expect } from 'vitest'
import { cascade, compterSaisies, resteOuEconomie, resteExterne } from './budgetReelTotaux'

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

describe('compterSaisies', () => {
  it('compte une saisie a zero comme une saisie', () => {
    // « Ca n'a rien coute » est une decision, pas une absence. L'en-tete
    // exigeait > 0 et le bloc acceptait != null : 11 lignes saisies d'un
    // cote, 16/16 de l'autre, sur le meme ecran.
    const c = compterSaisies([{ id: 'a' }, { id: 'b' }], { a: { montant_ht: 0 }, b: { montant_ht: 50 } })
    expect(c.total).toBe(2)
    expect(c.saisies).toBe(2)
  })

  it('ne compte pas une ligne sans entree', () => {
    const c = compterSaisies([{ id: 'a' }, { id: 'b' }], { a: { montant_ht: 50 } })
    expect(c.total).toBe(2)
    expect(c.saisies).toBe(1)
  })

  it('ne compte pas une entree a montant absent', () => {
    const c = compterSaisies([{ id: 'a' }], { a: { montant_ht: null, tva_rate: 20 } })
    expect(c.saisies).toBe(0)
  })

  it('accepte des listes absentes', () => {
    expect(compterSaisies(undefined, undefined)).toEqual({ total: 0, saisies: 0 })
  })
})

describe('resteOuEconomie', () => {
  it('dit economie, pas reste a engager, quand tout est confirme', () => {
    // 16 lignes sur 16 confirmees, 277,83 € d'ecart : il n'y a plus rien a
    // engager, c'est une economie. L'ecran disait « reste a engager », ce qui
    // laissait croire a de la depense a venir.
    const r = resteOuEconomie(10277.83, 10000, 16, 16)
    expect(r.type).toBe('economie')
    expect(r.montant).toBeCloseTo(277.83, 2)
  })

  it('dit reste a engager quand il reste des lignes a saisir', () => {
    const r = resteOuEconomie(10000, 4000, 16, 7)
    expect(r.type).toBe('reste')
    expect(r.montant).toBe(6000)
  })

  it('dit depassement quand tout est confirme au-dela du prevu', () => {
    const r = resteOuEconomie(10000, 11500, 16, 16)
    expect(r.type).toBe('depassement')
    expect(r.montant).toBe(1500)
  })

  it('dit depassement meme s il reste des lignes a saisir', () => {
    // Deja au-dela du prevu avec des lignes non saisies : ce n'est plus un
    // reste, c'est un depassement, et l'annoncer comme un reste de 0 €
    // cacherait le probleme.
    const r = resteOuEconomie(10000, 11500, 16, 7)
    expect(r.type).toBe('depassement')
    expect(r.montant).toBe(1500)
  })

  it('ne dit ni economie ni depassement sur un lot vide', () => {
    const r = resteOuEconomie(0, 0, 0, 0)
    expect(r.type).toBe('rien')
    expect(r.montant).toBe(0)
  })

  it('ne dit rien quand prevu et confirme se valent exactement', () => {
    const r = resteOuEconomie(10000, 10000, 16, 16)
    expect(r.type).toBe('rien')
    expect(r.montant).toBe(0)
  })
})

describe('cascade, le pourcentage quand rien n est saisi', () => {
  it('rend null quand aucun cout n est enregistre, et non 100 %', () => {
    // Un bloc vendu 2 640 € dont le cout est a zero affichait « 100 % », ce
    // que la spec nomme : une donnee manquante qui se lit comme une victoire.
    const c = cascade([], 2640)
    expect(c.pctMargeBrute).toBeNull()
  })

  it('rend bien 100 % quand le lot est entierement interne', () => {
    // La, le cout nul n'est pas une donnee manquante : il n'y a vraiment
    // aucune depense externe, et 100 % est la verite.
    const c = cascade([{ regime: 'Interne', montant_ht: 800 }], 800)
    expect(c.pctMargeBrute).toBe(1)
  })
})

describe('resteExterne', () => {
  it('ne reclame pas a Hugo de se payer lui-meme', () => {
    // La spec donne le chiffre : « son total du passe de 2 960,17 € a
    // 2 160,17 € ». L'interne ne sort pas, donc il n'est du a personne.
    const r = resteExterne([
      { regime: 'Interne', montant_ht: 800, paye: false },
      { regime: 'Technique', montant_ht: 2160.17, paye: false },
    ])
    expect(r).toBeCloseTo(2160.17, 2)
  })

  it('ne compte pas ce qui est deja paye', () => {
    expect(
      resteExterne([
        { regime: 'Technique', montant_ht: 100, paye: true },
        { regime: 'Technique', montant_ht: 50, paye: false },
      ]),
    ).toBe(50)
  })

  it('accepte une liste absente et des montants illisibles', () => {
    expect(resteExterne(undefined)).toBe(0)
    expect(resteExterne([{ regime: 'Frais', montant_ht: 'dix' }])).toBe(0)
  })
})
