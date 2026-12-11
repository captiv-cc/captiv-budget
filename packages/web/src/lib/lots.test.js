import { describe, it, expect } from 'vitest'
import {
  formatNumeroDevis,
  pickRefDevis,
  devisAccepteApresFigeage,
  messageDeplacementBudget,
  refDevisClient,
} from './lots'

const v1 = { id: 'a', version_number: 1, status: 'accepte' }
const v2 = { id: 'b', version_number: 2, status: 'accepte' }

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

describe('pickRefDevis avec figeage', () => {
  it('rend le devis figé quand le lot en porte un', () => {
    expect(pickRefDevis([v1, v2], { budget_fige_devis_id: 'a' })).toBe(v1)
  })

  it("garde le comportement actuel quand le lot n'est pas figé", () => {
    expect(pickRefDevis([v1, v2], { budget_fige_devis_id: null })).toBe(v2)
  })

  it('garde le comportement actuel sans second argument', () => {
    expect(pickRefDevis([v1, v2])).toBe(v2)
  })

  it('retombe sur le comportement actuel si le devis figé a disparu', () => {
    expect(pickRefDevis([v1, v2], { budget_fige_devis_id: 'zzz' })).toBe(v2)
  })
})

describe('devisAccepteApresFigeage', () => {
  it('signale une version acceptée plus récente que celle figée', () => {
    expect(devisAccepteApresFigeage([v1, v2], { budget_fige_devis_id: 'a' })).toBe(v2)
  })

  it('rend null quand la version figée est la plus récente acceptée', () => {
    expect(devisAccepteApresFigeage([v1, v2], { budget_fige_devis_id: 'b' })).toBe(null)
  })

  it("rend null quand le lot n'est pas figé", () => {
    expect(devisAccepteApresFigeage([v1, v2], { budget_fige_devis_id: null })).toBe(null)
  })

  it('ignore une version plus récente qui n\'est pas acceptée', () => {
    const brouillon = { id: 'c', version_number: 3, status: 'brouillon' }
    expect(devisAccepteApresFigeage([v1, v2, brouillon], { budget_fige_devis_id: 'b' })).toBe(null)
  })
})

describe('messageDeplacementBudget', () => {
  const m = () =>
    messageDeplacementBudget(
      { numero: 'DE202612-001' },
      { version_number: 1 },
      { version_number: 3 },
    )

  it('nomme la version figée et la version acceptée', () => {
    expect(m()).toContain('DE202612-001-V01')
    expect(m()).toContain('DE202612-001-V03')
  })

  it("n'emploie aucun tiret cadratin, interdit dans l'interface", () => {
    expect(m()).not.toContain('\u2014')
  })

  it('rend une chaîne vide sans version plus récente', () => {
    expect(messageDeplacementBudget({ numero: 'DE202612-001' }, { version_number: 1 }, null)).toBe('')
  })
})

describe('refDevisClient', () => {
  const devisV2 = { version_number: 2, created_at: '2026-12-11T10:00:00Z' }

  it('rend le numero du lot quand il en porte un', () => {
    expect(refDevisClient({ numero: 'DE202612-001' }, devisV2, {})).toBe('DE202612-001-V02')
  })

  it('distingue deux lots du meme mois, ce que l ancien calcul ne faisait pas', () => {
    const a = refDevisClient({ numero: 'DE202612-001' }, devisV2, {})
    const b = refDevisClient({ numero: 'DE202612-002' }, devisV2, {})
    expect(a).not.toBe(b)
  })

  it('retombe sur la reference du projet, version comprise', () => {
    expect(refDevisClient(null, devisV2, { ref_projet: '2612NICO' })).toBe('DE2612NICO-V02')
  })

  it('retombe sur le mois de creation du devis sans reference de projet', () => {
    expect(refDevisClient(null, devisV2, {})).toBe('DE202612-V02')
  })
})
