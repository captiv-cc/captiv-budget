import { describe, it, expect } from 'vitest'
import {
  lignesDepuisDevis,
  ecartLignes,
  ligneAcompte,
  exigeEgaliteDevis,
  baseEgalite,
  libelleBase,
  emissionBloquee,
  deriverLignes,
  refusChangementStatut,
} from './factureLignes'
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

describe('corrections de la relecture de branche', () => {
  it('compte la quantite dans l ecart, comme Qonto le fera', () => {
    // Qonto facture quantite x prix unitaire. Une ligne saisie a la main
    // « Jour supplementaire, Qte 3, Prix HT 500 » vaut 1 500 € chez lui.
    expect(ecartLignes([{ quantite: 3, prix_ht: 500 }], 1500)).toBe(0)
    expect(ecartLignes([{ quantite: 3, prix_ht: 500 }], 500)).toBe(1000)
  })

  it('traite une quantite absente comme 1', () => {
    expect(ecartLignes([{ prix_ht: 500 }], 500)).toBe(0)
    expect(ecartLignes([{ quantite: null, prix_ht: 500 }], 500)).toBe(0)
  })

  it('donne le montant que les lignes doivent egaler, selon le type', () => {
    const synthese = { totalHTFinal: 39416.77 }
    expect(baseEgalite({ type: 'globale', montant_ht: 12 }, synthese)).toBe(39416.77)
    expect(baseEgalite({ type: 'acompte', montant_ht: 455.7 }, synthese)).toBe(455.7)
    expect(baseEgalite({ type: 'solde', montant_ht: 0 }, synthese)).toBe(0)
  })

  it('mesure une globale sans devis a son propre montant', () => {
    // Avant, une globale sans synthese rendait null, donc aucun controle :
    // une facture hors projet aurait pu porter n'importe quelles lignes.
    // Une globale a toujours quelque chose a egaler.
    expect(baseEgalite({ type: 'globale', montant_ht: 1200 }, null)).toBe(1200)
    expect(baseEgalite({ type: 'globale', montant_ht: 1200 }, { totalHTFinal: null })).toBe(1200)
  })

  it('ne compare rien sans facture du tout', () => {
    expect(baseEgalite(null, { totalHTFinal: 10 })).toBe(null)
    expect(baseEgalite(undefined, null)).toBe(null)
  })

  it('enumere les lignes du bloc dans l ordre du devis, pas dans celui des id', () => {
    const cats = [{ id: 'c1', name: 'Equipe', sort_order: 0 }]
    const lines = [
      { id: 'zzz', category_id: 'c1', use_line: true, sort_order: 2, produit: 'Cadreur', quantite: 1, unit_price: 100 },
      { id: 'aaa', category_id: 'c1', use_line: true, sort_order: 0, produit: 'Realisateur', quantite: 1, unit_price: 100 },
      { id: 'mmm', category_id: 'c1', use_line: true, sort_order: 1, produit: 'Ingenieur du son', quantite: 1, unit_price: 100 },
    ]
    const out = lignesDepuisDevis(cats, lines, { tva_rate: 20 }, { totalHTFinal: 300 })
    expect(out[0].description).toBe('Realisateur\nIngenieur du son\nCadreur')
  })
})

describe('ameliorations demandees par Hugo le 11/12/2026', () => {
  it('regroupe les postes de meme libelle dans la description', () => {
    // Deux cadreurs sont deux personnes, mais « Cadreur / Cadreur » se lit
    // comme une faute de frappe sur la facture du client.
    const cats = [{ id: 'c1', name: 'Production', sort_order: 0 }]
    const l = (id, produit, sort) => ({
      id, category_id: 'c1', use_line: true, sort_order: sort,
      produit, quantite: 1, unit_price: 500,
    })
    const out = lignesDepuisDevis(
      cats,
      [l('a', 'Cadreur', 0), l('b', 'Cadreur', 1), l('c', 'Réalisateur', 2)],
      { tva_rate: 20 },
      { totalHTFinal: 1500 },
    )
    expect(out[0].description).toBe('Cadreur ×2\nRéalisateur')
  })

  it('ne touche pas une description sans doublon', () => {
    const cats = [{ id: 'c1', name: 'Production', sort_order: 0 }]
    const out = lignesDepuisDevis(
      cats,
      [{ id: 'a', category_id: 'c1', use_line: true, sort_order: 0, produit: 'Cadreur', quantite: 1, unit_price: 500 }],
      { tva_rate: 20 },
      { totalHTFinal: 500 },
    )
    expect(out[0].description).toBe('Cadreur')
  })

  it('refuse l emission quand les lignes ne tombent pas juste', () => {
    expect(emissionBloquee('emise', [{ prix_ht: 90 }], 100)).toBe(true)
    expect(emissionBloquee('reglee', [{ prix_ht: 90 }], 100)).toBe(true)
  })

  it('laisse emettre une facture juste, ou sans ligne du tout', () => {
    expect(emissionBloquee('emise', [{ prix_ht: 100 }], 100)).toBe(false)
    // Les factures d'avant cette etape n'ont aucune ligne : les bloquer
    // rendrait leur statut inchangeable.
    expect(emissionBloquee('emise', [], 100)).toBe(false)
    expect(emissionBloquee('emise', [{ prix_ht: 90 }], null)).toBe(false)
  })

  it('ne bloque ni une facture planifiee ni une annulee', () => {
    expect(emissionBloquee('planifiee', [{ prix_ht: 90 }], 100)).toBe(false)
    expect(emissionBloquee('annulee', [{ prix_ht: 90 }], 100)).toBe(false)
  })
})

describe('le pourcentage du titre s ecrit en francais', () => {
  it('met une virgule decimale, pas un point', () => {
    // Ce titre part chez le client. CLAUDE.md regle 2 : tout en francais.
    expect(ligneAcompte({ type: 'acompte', montant_ht: 100 }, '', 33.3).titre).toBe(
      'Acompte 33,3 %',
    )
  })

  it('laisse un pourcentage entier sans decimale', () => {
    expect(ligneAcompte({ type: 'acompte', montant_ht: 100 }, '', 30).titre).toBe('Acompte 30 %')
  })

  it('ne rend pas un titre bancal sur un pourcentage absent', () => {
    // Ce cas rendait « Solde 0 % ». Le zero de repli protegeait d'un
    // « null % » mais affirmait une part nulle, et ce titre part chez le
    // client. Sans base de calcul, on ne dit rien.
    expect(ligneAcompte({ type: 'solde', montant_ht: 100 }, '', null).titre).toBe('Solde')
    expect(ligneAcompte({ type: 'solde', montant_ht: 100 }, '', undefined).titre).toBe('Solde')
    expect(ligneAcompte({ type: 'solde', montant_ht: 100 }, '', 'abc').titre).toBe('Solde')
  })
})

describe('libelleBase', () => {
  it('parle du devis quand une globale en a un', () => {
    expect(libelleBase({ type: 'globale' }, { totalHTFinal: 39416.77 })).toBe('au devis')
  })

  it('parle de la facture quand la globale n a pas de devis', () => {
    // Une facture hors projet n'a pas de devis : « au devis » mentirait.
    expect(libelleBase({ type: 'globale' }, null)).toBe('au montant de la facture')
    expect(libelleBase({ type: 'globale' }, { totalHTFinal: null })).toBe(
      'au montant de la facture',
    )
  })

  it('parle de la facture pour un acompte, qu il y ait un devis ou non', () => {
    expect(libelleBase({ type: 'acompte' }, { totalHTFinal: 39416.77 })).toBe(
      'au montant de la facture',
    )
  })
})

describe('emissionBloquee ne bloque qu un changement de statut', () => {
  const lignesFausses = [{ quantite: 1, prix_ht: 400 }]

  it('refuse de FAIRE passer une facture en emise sur des lignes fausses', () => {
    expect(emissionBloquee('emise', lignesFausses, 450, 'planifiee')).toBe(true)
    expect(emissionBloquee('reglee', lignesFausses, 450, 'emise')).toBe(true)
  })

  it('laisse modifier une facture DEJA emise aux lignes fausses', () => {
    // Sinon, ouvrir une facture emise pour corriger une date grise le bouton
    // Enregistrer, avec un message qui dit qu'elle « ne peut pas passer en
    // Emise » alors qu'elle l'est : plus rien n'est modifiable, dont les
    // lignes qu'il faudrait corriger.
    expect(emissionBloquee('emise', lignesFausses, 450, 'emise')).toBe(false)
    expect(emissionBloquee('reglee', lignesFausses, 450, 'reglee')).toBe(false)
  })

  it('refuse une creation directement en emise sur des lignes fausses', () => {
    // Pas de statut initial : c'est une creation, donc un passage.
    expect(emissionBloquee('emise', lignesFausses, 450, null)).toBe(true)
    expect(emissionBloquee('emise', lignesFausses, 450)).toBe(true)
  })

  it('ne bloque rien quand les lignes tombent juste', () => {
    expect(emissionBloquee('emise', [{ quantite: 1, prix_ht: 450 }], 450, 'planifiee')).toBe(false)
  })
})

describe('deriverLignes', () => {
  const synthese = { totalHTFinal: 1000 }

  it('rend les lignes du devis pour une globale', () => {
    const devisData = {
      categories: [{ id: 'c1', name: 'Équipe', sort_order: 0, dans_marge: true }],
      lines: [
        {
          category_id: 'c1',
          produit: 'Cadreur',
          use_line: true,
          quantite: 2,
          tarif_ht: 500,
          nb: 1,
          regime: 'Location matériel',
        },
      ],
      devis: { tva_rate: 20, marge_globale_pct: 0, assurance_pct: 0 },
    }
    const l = deriverLignes({ type: 'globale', montant_ht: 1000 }, devisData, synthese, '', 100)
    expect(l.length).toBeGreaterThan(0)
    expect(l[0].titre).toBe('Équipe')
  })

  it('rend une seule ligne pour un acompte', () => {
    const l = deriverLignes({ type: 'acompte', montant_ht: 300, tva_pct: 20 }, null, synthese, 'DE-1', 30)
    expect(l).toHaveLength(1)
    expect(l[0].titre).toBe('Acompte 30 %')
    expect(l[0].prix_ht).toBe(300)
  })

  it('ne derive rien quand il n y a pas de quoi', () => {
    // Une globale sans devis fige n'a rien a reprendre, et un acompte a zero
    // poserait une ligne a zero euro que personne n'a demandee.
    expect(deriverLignes({ type: 'globale', montant_ht: 1000 }, null, null, '', 100)).toBeNull()
    expect(deriverLignes({ type: 'acompte', montant_ht: 0 }, null, synthese, '', 0)).toBeNull()
  })
})

describe('ligneAcompte sans pourcentage calculable', () => {
  it('omet le pourcentage plutot que d affirmer zero', () => {
    // Hors lot, ou sur un lot sans devis fige, le pourcentage n'a pas de
    // base. « Acompte 0 % » part tel quel dans le bloc Qonto puis sur le
    // document du client : un zero affirme la ou il n'y a rien a dire.
    const l = ligneAcompte({ type: 'acompte', montant_ht: 2000, tva_pct: 20 }, '', null)
    expect(l.titre).toBe('Acompte')
    expect(l.prix_ht).toBe(2000)
  })

  it('garde le pourcentage quand il existe, zero compris', () => {
    expect(ligneAcompte({ type: 'acompte', montant_ht: 0 }, '', 0).titre).toBe('Acompte 0 %')
    expect(ligneAcompte({ type: 'acompte', montant_ht: 300 }, '', 30).titre).toBe('Acompte 30 %')
  })
})

describe('refusChangementStatut', () => {
  const globale = { id: 'f1', type: 'globale', statut: 'planifiee', montant_ht: 1600 }

  it('refuse de passer en emise quand les lignes ne tombent pas juste', () => {
    // Le defaut trouve en relecture : la page Comptabilite changeait le
    // statut sans ce controle, offrant le contournement exact du garde-fou
    // que l'onglet du projet pose.
    const m = refusChangementStatut(globale, [{ prix_ht: 1000, quantite: 1 }], null, 'emise')
    expect(m).toContain('600,00')
    expect(m).toContain('moins')
  })

  it('laisse passer quand elles tombent juste', () => {
    expect(refusChangementStatut(globale, [{ prix_ht: 1600, quantite: 1 }], null, 'emise')).toBe('')
  })

  it('ne dit rien sur une annulation ou un retour en planifiee', () => {
    expect(refusChangementStatut(globale, [{ prix_ht: 1000, quantite: 1 }], null, 'annulee')).toBe('')
    expect(refusChangementStatut(globale, [{ prix_ht: 1000, quantite: 1 }], null, 'planifiee')).toBe('')
  })

  it('dit quand les lignes n ont pas pu etre lues', () => {
    expect(refusChangementStatut(globale, null, null, 'emise')).toContain('pas pu être lues')
  })

  it('se mesure au devis quand il y en a un', () => {
    const synthese = { totalHTFinal: 2000 }
    const m = refusChangementStatut(globale, [{ prix_ht: 1600, quantite: 1 }], synthese, 'emise')
    expect(m).toContain('le devis')
  })
})
