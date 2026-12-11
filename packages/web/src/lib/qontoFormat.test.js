import { describe, it, expect } from 'vitest'
import { champsQonto, titreTropLong, TITRE_MAX } from './qontoFormat'

describe('champsQonto', () => {
  it('rend les montants en decimal a point, deux decimales', () => {
    expect(champsQonto({ prix_ht: 1234.5 }).prix_ht).toBe('1234.50')
  })

  it('rend la TVA en taux decimal', () => {
    expect(champsQonto({ tva_pct: 20 }).tva).toBe('0.2')
    expect(champsQonto({ tva_pct: 5.5 }).tva).toBe('0.055')
  })

  it('rend une quantite entiere sans decimales inutiles', () => {
    expect(champsQonto({ quantite: 1 }).quantite).toBe('1')
    expect(champsQonto({ quantite: 2.5 }).quantite).toBe('2.5')
  })

  it('garde les retours a la ligne de la description', () => {
    expect(champsQonto({ description: 'Cadreur\nAssistant' }).description).toBe('Cadreur\nAssistant')
  })

  it('ne tronque jamais le titre', () => {
    const long = 'A'.repeat(60)
    expect(champsQonto({ titre: long }).titre).toBe(long)
  })

  it('rend un montant negatif tel quel', () => {
    expect(champsQonto({ prix_ht: -250 }).prix_ht).toBe('-250.00')
  })
})

describe('titreTropLong', () => {
  it('accepte un titre de 40 caracteres et refuse 41', () => {
    expect(TITRE_MAX).toBe(40)
    expect(titreTropLong('A'.repeat(40))).toBe(false)
    expect(titreTropLong('A'.repeat(41))).toBe(true)
  })

  it('compte les caracteres accentues pour un', () => {
    expect(titreTropLong('É'.repeat(40))).toBe(false)
  })
})
