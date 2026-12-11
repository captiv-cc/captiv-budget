import { describe, it, expect } from 'vitest'
import { peutCreerHorsProjet } from './facturesDroits'

describe('peutCreerHorsProjet', () => {
  it('réserve la création hors projet aux admins', () => {
    expect(peutCreerHorsProjet('admin')).toBe(true)
    expect(peutCreerHorsProjet('charge_prod')).toBe(false)
    expect(peutCreerHorsProjet('coordinateur')).toBe(false)
    expect(peutCreerHorsProjet(null)).toBe(false)
  })

  it('refuse un rôle inconnu plutôt que de le laisser passer', () => {
    expect(peutCreerHorsProjet('prestataire')).toBe(false)
    expect(peutCreerHorsProjet(undefined)).toBe(false)
    expect(peutCreerHorsProjet('')).toBe(false)
  })
})
