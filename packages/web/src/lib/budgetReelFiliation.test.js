import { describe, it, expect } from 'vitest'
import { planifierReaffectation } from './budgetReelFiliation'

// Un coût saisi sur une ligne de la V1, et la ligne de la V2 qui en descend.
const coutSurV1 = { id: 'reel-1', devis_line_id: 'v1-cadreur' }
const ligneV2 = { id: 'v2-cadreur', source_line_id: 'v1-cadreur' }

describe('planifierReaffectation', () => {
  it('rattache un coût à la ligne de la nouvelle version qui descend de la sienne', () => {
    const plan = planifierReaffectation([coutSurV1], [ligneV2])
    expect(plan.aDeplacer).toEqual([{ reelId: 'reel-1', versLigne: 'v2-cadreur' }])
    expect(plan.orphelins).toEqual([])
  })

  it('laisse orphelin un coût dont aucune ligne de la nouvelle version ne descend', () => {
    const plan = planifierReaffectation([coutSurV1], [{ id: 'v2-autre', source_line_id: null }])
    expect(plan.aDeplacer).toEqual([])
    expect(plan.orphelins).toEqual(['reel-1'])
  })

  it('ne touche pas un coût déjà rattaché à la nouvelle version', () => {
    const dejaLa = { id: 'reel-2', devis_line_id: 'v2-cadreur' }
    const plan = planifierReaffectation([dejaLa], [ligneV2])
    expect(plan.aDeplacer).toEqual([])
    expect(plan.orphelins).toEqual([])
  })

  it('ignore les additifs, qui ne sont attachés à aucune ligne de devis', () => {
    const additif = { id: 'reel-3', devis_line_id: null, is_additif: true }
    const plan = planifierReaffectation([additif, coutSurV1], [ligneV2])
    expect(plan.aDeplacer).toEqual([{ reelId: 'reel-1', versLigne: 'v2-cadreur' }])
    expect(plan.orphelins).toEqual([])
  })

  it('suit une filiation sur deux versions, V1 vers V2 vers V3', () => {
    // La V3 descend de la V2, qui descend de la V1. Un coût resté sur la V1
    // doit rejoindre la V3 : sinon déplacer deux fois perdrait tout.
    const lignesV3 = [{ id: 'v3-cadreur', source_line_id: 'v2-cadreur' }]
    const plan = planifierReaffectation([coutSurV1], lignesV3, [ligneV2])
    expect(plan.aDeplacer).toEqual([{ reelId: 'reel-1', versLigne: 'v3-cadreur' }])
  })

  it('ne rattache pas deux coûts à la même ligne', () => {
    // Deux coûts sur la même ligne de V1 ne devraient pas exister, mais si la
    // base en porte, on en déplace un seul : l'écran n'en montrerait qu'un.
    const second = { id: 'reel-9', devis_line_id: 'v1-cadreur' }
    const plan = planifierReaffectation([coutSurV1, second], [ligneV2])
    expect(plan.aDeplacer).toHaveLength(1)
    expect(plan.orphelins).toEqual(['reel-9'])
  })

  it('rend un plan vide sans rien casser quand on ne lui donne rien', () => {
    expect(planifierReaffectation(null, null)).toEqual({ aDeplacer: [], orphelins: [] })
  })
})

import { messageDeplacement } from './budgetReelFiliation'

describe('messageDeplacement', () => {
  it('accorde le singulier', () => {
    const m = messageDeplacement({ nSuivent: 1, nOrphelins: 0, eurosOrphelins: 0, devis: 'V02' })
    expect(m).toContain('Le coût déjà saisi sera rattaché à la ligne correspondante')
    expect(m).not.toContain('suivraont')
  })

  it('accorde le pluriel', () => {
    const m = messageDeplacement({ nSuivent: 24, nOrphelins: 0, eurosOrphelins: 0, devis: 'V02' })
    expect(m).toContain('Les 24 coûts déjà saisis seront rattachés aux lignes correspondantes')
  })

  it('le dit quand rien n’est saisi', () => {
    const m = messageDeplacement({ nSuivent: 0, nOrphelins: 0, eurosOrphelins: 0, devis: 'V02' })
    expect(m).toContain("Aucun coût n'est encore saisi")
  })

  it('avertit des coûts qui ne suivront pas, avec leur montant', () => {
    const m = messageDeplacement({ nSuivent: 3, nOrphelins: 2, eurosOrphelins: 450, devis: 'V02' })
    expect(m).toContain('2 coûts')
    expect(m).toContain('450')
    expect(m).toContain('ne pourront pas suivre')
  })

  it('n’avertit pas quand tout suit', () => {
    const m = messageDeplacement({ nSuivent: 3, nOrphelins: 0, eurosOrphelins: 0, devis: 'V02' })
    expect(m).not.toContain('ne pourr')
  })

  it("n'emploie jamais de tiret cadratin, interdit en interface", () => {
    const m = messageDeplacement({ nSuivent: 2, nOrphelins: 1, eurosOrphelins: 90, devis: 'V02' })
    expect(m).not.toContain('—')
  })
})
