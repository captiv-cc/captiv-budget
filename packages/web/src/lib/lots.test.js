import { describe, it, expect } from 'vitest'
import { formatNumeroDevis } from './lots'

describe('formatNumeroDevis', () => {
  it('suffixe le numéro du lot par la version du devis, sur deux chiffres', () => {
    expect(formatNumeroDevis({ numero: 'DE202612-001' }, { version_number: 2 })).toBe(
      'DE202612-001-V02',
    )
  })

  it("rend une chaîne vide quand le lot n'a pas encore de numéro", () => {
    expect(formatNumeroDevis({ numero: null }, { version_number: 1 })).toBe('')
  })

  it('traite une version absente comme la version 1', () => {
    expect(formatNumeroDevis({ numero: 'DE202601-012' }, {})).toBe('DE202601-012-V01')
  })
})
