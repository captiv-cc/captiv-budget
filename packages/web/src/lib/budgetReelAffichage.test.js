import { describe, it, expect } from 'vitest'
import { afficherRegime, partagerLesLignes } from './budgetReelAffichage'

describe('afficherRegime', () => {
  it("montre toujours le regime Interne, qui change le calcul de la marge", () => {
    const bloc = [{ regime: 'Interne' }, { regime: 'Interne' }]
    expect(afficherRegime({ regime: 'Interne' }, bloc)).toBe(true)
  })

  it('masque un regime identique sur tout le bloc', () => {
    const bloc = [{ regime: 'Technique' }, { regime: 'Technique' }]
    expect(afficherRegime({ regime: 'Technique' }, bloc)).toBe(false)
  })

  it('montre un regime des que le bloc en melange deux', () => {
    const bloc = [{ regime: 'Interne' }, { regime: 'Externe' }]
    expect(afficherRegime({ regime: 'Externe' }, bloc)).toBe(true)
  })

  it("ne montre rien quand la ligne n a pas de regime", () => {
    expect(afficherRegime({}, [{}, {}])).toBe(false)
  })

  it('montre le regime d un bloc d une seule ligne qui est Interne', () => {
    expect(afficherRegime({ regime: 'Interne' }, [{ regime: 'Interne' }])).toBe(true)
  })
})

describe('partagerLesLignes', () => {
  const l = (id) => ({ id })

  it('replie les lignes saisies dont le cout reel est nul', () => {
    const r = partagerLesLignes([l('a'), l('b')],
      { a: { montant_ht: 0 }, b: { montant_ht: 253.59 } })
    expect(r.repliees.map((x) => x.id)).toEqual(['a'])
    expect(r.visibles.map((x) => x.id)).toEqual(['b'])
  })

  it("ne replie jamais une ligne sans saisie, qui reste a faire", () => {
    const r = partagerLesLignes([l('a')], {})
    expect(r.repliees).toEqual([])
    expect(r.visibles.map((x) => x.id)).toEqual(['a'])
  })

  it('ne replie rien quand le bloc entier est sans cout', () => {
    const r = partagerLesLignes([l('a'), l('b')],
      { a: { montant_ht: 0 }, b: { montant_ht: 0 } })
    expect(r.repliees).toEqual([])
    expect(r.visibles.length).toBe(2)
  })

  it('traite un montant absent comme une absence de saisie', () => {
    const r = partagerLesLignes([l('a'), l('b')],
      { a: { montant_ht: null }, b: { montant_ht: 253.59 } })
    expect(r.repliees).toEqual([])
  })

  it('rend des listes vides sans entree', () => {
    expect(partagerLesLignes([], {})).toEqual({ visibles: [], repliees: [] })
  })
})
