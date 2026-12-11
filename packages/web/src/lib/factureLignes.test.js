import { describe, it, expect } from 'vitest'
import { lignesDepuisDevis, ecartLignes, ligneAcompte, exigeEgaliteDevis } from './factureLignes'
import { titreTropLong } from './qontoFormat'
import { calcSynthese, TAUX_DEFAUT } from './cotisations'
import { applyCategoryDansMarge } from './devisLines'

// Un devis à deux blocs, dont un intermittent pur, pour que les cotisations
// patronales entrent dans Global sans figurer dans aucun prix de vente.
const CATS = [
  { id: 'c1', devis_id: 'd1', name: 'Équipe', sort_order: 0, dans_marge: true },
  { id: 'c2', devis_id: 'd1', name: 'Matériel', sort_order: 1, dans_marge: true },
]
const LINES = [
  { id: 'l1', devis_id: 'd1', category_id: 'c1', produit: 'Cadreur', regime: 'Intermittent Technicien',
    use_line: true, dans_marge: true, nb: 1, quantite: 2, unite: 'J', tarif_ht: 300, remise_pct: 0, cout_ht: null },
  { id: 'l2', devis_id: 'd1', category_id: 'c2', produit: 'Caméra', regime: 'Location matériel',
    use_line: true, dans_marge: true, nb: 1, quantite: 2, unite: 'J', tarif_ht: 150, remise_pct: 0, cout_ht: 50 },
]
const DEVIS = { tva_rate: 20 }

function synthese(global = {}) {
  return calcSynthese(applyCategoryDansMarge(LINES, CATS), 20, 30, TAUX_DEFAUT, global)
}

describe('lignesDepuisDevis', () => {
  it('rend une ligne par bloc, le bloc en titre et ses lignes en description', () => {
    const l = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, synthese())
    expect(l[0].titre).toBe('Équipe')
    expect(l[0].description).toBe('Cadreur')
    expect(l[0].prix_ht).toBe(600)
    expect(l[1].titre).toBe('Matériel')
    expect(l[1].prix_ht).toBe(300)
  })

  it('la somme des lignes egale totalHTFinal, Global comprise', () => {
    const s = synthese({ marge_globale_pct: 12, assurance_pct: 1.5 })
    const l = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, s)
    expect(ecartLignes(l, s.totalHTFinal)).toBe(0)
  })

  it('porte les cotisations patronales dans Global, qu aucun prix de vente ne contient', () => {
    const s = synthese()
    const l = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, s)
    const global = l.find((x) => x.titre === 'Global')
    // 600 de brut intermittent à 0,67 = 402 de cotisations facturées.
    expect(s.totalCharges).toBe(402)
    expect(global.prix_ht).toBe(402)
    expect(global.description).toContain('Cotisations patronales facturées')
  })

  it('rend Global negative quand la remise en montant depasse le sous-total', () => {
    const s = synthese({ remise_globale_montant: 2000 })
    const l = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, s)
    const global = l.find((x) => x.titre === 'Global')
    expect(global.prix_ht).toBeLessThan(0)
    expect(ecartLignes(l, s.totalHTFinal)).toBe(0)
  })

  it('omet un bloc dont toutes les lignes sont desactivees', () => {
    const lines = LINES.map((l) => (l.category_id === 'c2' ? { ...l, use_line: false } : l))
    const s = calcSynthese(applyCategoryDansMarge(lines, CATS), 20, 30, TAUX_DEFAUT, {})
    const out = lignesDepuisDevis(CATS, applyCategoryDansMarge(lines, CATS), DEVIS, s)
    expect(out.map((x) => x.titre)).not.toContain('Matériel')
  })

  it('omet Global quand aucun ajustement ne la peuple', () => {
    const lines = LINES.filter((l) => l.id === 'l2')
    const s = calcSynthese(applyCategoryDansMarge(lines, CATS), 20, 30, TAUX_DEFAUT, {})
    const out = lignesDepuisDevis(CATS, applyCategoryDansMarge(lines, CATS), DEVIS, s)
    expect(out.map((x) => x.titre)).toEqual(['Matériel'])
  })

  it('numerote sort_order a partir de 0 et met Global en dernier', () => {
    const s = synthese({ assurance_pct: 2 })
    const out = lignesDepuisDevis(CATS, applyCategoryDansMarge(LINES, CATS), DEVIS, s)
    expect(out.map((x) => x.sort_order)).toEqual(out.map((_, i) => i))
    expect(out[out.length - 1].titre).toBe('Global')
  })

  it('fait tomber la facture juste malgre les arrondis de ligne', () => {
    // 3 × 33,333 = 99,999 par bloc : chaque bloc arrondi gagne un dixieme de
    // centime, et l assurance garantit qu une ligne Global existe pour les
    // absorber.
    const lines = [
      { ...LINES[0], regime: 'Prestation facturée', quantite: 3, tarif_ht: 33.333, cout_ht: 0 },
      { ...LINES[1], quantite: 3, tarif_ht: 33.333, cout_ht: 0 },
    ]
    const s = calcSynthese(applyCategoryDansMarge(lines, CATS), 20, 30, TAUX_DEFAUT, { assurance_pct: 1 })
    const out = lignesDepuisDevis(CATS, applyCategoryDansMarge(lines, CATS), DEVIS, s)
    expect(out.find((x) => x.titre === 'Global')).toBeTruthy()
    expect(ecartLignes(out, s.totalHTFinal)).toBe(0)
  })
})

describe('ecartLignes', () => {
  it('rend l ecart en euros quand une ligne a ete modifiee a la main', () => {
    expect(ecartLignes([{ prix_ht: 100 }, { prix_ht: 50 }], 160)).toBe(-10)
  })
})

describe('ligneAcompte', () => {
  it('nomme le type et le pourcentage, le devis en description', () => {
    const l = ligneAcompte(
      { type: 'acompte', montant_ht: 390.6, tva_pct: 20 },
      'DE202612-001-V02',
      30,
    )
    expect(l.titre).toBe('Acompte 30 %')
    expect(l.description).toBe('Sur devis DE202612-001-V02')
    expect(l.prix_ht).toBe(390.6)
    expect(l.quantite).toBe(1)
    expect(l.sort_order).toBe(0)
  })

  it('tient dans les 40 caracteres de Qonto, type le plus long compris', () => {
    const l = ligneAcompte({ type: 'acompte_intermediaire', montant_ht: 100 }, 'DE202612-001-V02', 15)
    expect(l.titre).toBe('Acompte intermédiaire 15 %')
    expect(titreTropLong(l.titre)).toBe(false)
  })

  it('nomme le solde par son nom', () => {
    expect(ligneAcompte({ type: 'solde', montant_ht: 1 }, 'DE202612-001-V02', 70).titre)
      .toBe('Solde 70 %')
  })

  it('laisse la description vide sans reference de devis', () => {
    expect(ligneAcompte({ type: 'acompte', montant_ht: 1 }, '', 30).description).toBe('')
  })
})

describe('exigeEgaliteDevis', () => {
  it('n exige l egalite que de la facture globale', () => {
    expect(exigeEgaliteDevis('globale')).toBe(true)
    expect(exigeEgaliteDevis('acompte')).toBe(false)
    expect(exigeEgaliteDevis('acompte_intermediaire')).toBe(false)
    expect(exigeEgaliteDevis('solde')).toBe(false)
  })
})
