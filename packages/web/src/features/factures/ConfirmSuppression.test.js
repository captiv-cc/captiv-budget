import { describe, it, expect } from 'vitest'
import { phraseSuppression } from './ConfirmSuppression'

describe('phraseSuppression', () => {
  it('nomme le numero et dit que Qonto garde la facture', () => {
    const p = phraseSuppression({ numero: 'F-2026-0055' })
    expect(p).toContain('F-2026-0055')
    expect(p).toContain('Qonto')
    expect(p).toContain('client')
  })

  it('previent aussi quand il n y a qu un lien Qonto', () => {
    // Une facture peut porter le lien sans le numero : elle existe chez
    // Qonto quand meme, et la phrase doit le dire.
    expect(phraseSuppression({ qonto_url: 'https://app.qonto.com/x' })).toContain('Qonto')
  })

  it('reste sobre quand la facture n est jamais partie', () => {
    const p = phraseSuppression({ statut: 'planifiee' })
    expect(p).not.toContain('Qonto')
    expect(p).toContain('irréversible')
  })

  it('ne met pas de tiret cadratin', () => {
    // Regle du depot : jamais de tiret cadratin dans un texte d'interface.
    expect(phraseSuppression({ numero: 'F-1' })).not.toContain('—')
    expect(phraseSuppression({})).not.toContain('—')
  })
})
