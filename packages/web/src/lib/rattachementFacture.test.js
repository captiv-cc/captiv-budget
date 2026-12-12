import { describe, it, expect } from 'vitest'
import {
  facturesRattachables,
  rattachementDeLaLigne,
  lignesARattacher,
  mentionDuRattachement,
  identiteFacture,
  nomCourtFacture,
  LIBELLE_STATUT_FACTURE,
} from './rattachementFacture'

const f1 = { id: 'f1', lot_id: 'lotA', statut: 'emise', numero: 'FA-001' }
const f2 = { id: 'f2', lot_id: 'lotA', statut: 'planifiee', numero: 'FA-002' }
const fAnnulee = { id: 'f9', lot_id: 'lotA', statut: 'annulee', numero: 'FA-009' }
const fAutreLot = { id: 'f3', lot_id: 'lotB', statut: 'emise', numero: 'FB-001' }
const fSansLot = { id: 'f4', lot_id: null, statut: 'emise', numero: 'FX-001' }

describe('facturesRattachables', () => {
  it('rend les factures du lot, sans les annulées', () => {
    expect(facturesRattachables([f1, f2, fAnnulee, fAutreLot], 'lotA')).toEqual([f1, f2])
  })

  it("rend les factures sans lot quand la ligne n'a pas de lot", () => {
    expect(facturesRattachables([f1, fSansLot], null)).toEqual([fSansLot])
  })

  it('rend une liste vide pour un lot sans facture', () => {
    expect(facturesRattachables([f1, f2], 'lotVide')).toEqual([])
  })

  it('ne casse pas sans factures', () => {
    expect(facturesRattachables(null, 'lotA')).toEqual([])
  })
})

describe('rattachementDeLaLigne', () => {
  it('rend le facture_id écrit, sans implicite', () => {
    expect(rattachementDeLaLigne({ facture_id: 'f1' }, [f1, f2])).toEqual({
      factureId: 'f1',
      implicite: false,
    })
  })

  it('rattache implicitement quand le lot n’a qu’une facture', () => {
    expect(rattachementDeLaLigne({ facture_id: null }, [f1])).toEqual({
      factureId: 'f1',
      implicite: true,
    })
  })

  it('ne rattache rien quand le lot en a deux', () => {
    expect(rattachementDeLaLigne({ facture_id: null }, [f1, f2])).toEqual({
      factureId: null,
      implicite: false,
    })
  })

  it('ne rattache rien quand le lot n’en a aucune', () => {
    expect(rattachementDeLaLigne({ facture_id: null }, [])).toEqual({
      factureId: null,
      implicite: false,
    })
  })

  it('cesse de rattacher implicitement dès qu’une seconde facture apparaît', () => {
    const saisie = { facture_id: null }
    expect(rattachementDeLaLigne(saisie, [f1]).implicite).toBe(true)
    expect(rattachementDeLaLigne(saisie, [f1, f2]).implicite).toBe(false)
  })

  it('ignore une facture annulée dans le compte de l’implicite', () => {
    // Vigilance nº1 : le lot a deux lignes de facture, mais une seule compte.
    expect(rattachementDeLaLigne({ facture_id: null }, [f1, fAnnulee])).toEqual({
      factureId: 'f1',
      implicite: true,
    })
  })

  it('garde le facture_id écrit même si la facture n’est plus dans la liste', () => {
    // Vigilance nº2 : la facture a été supprimée ou est devenue illisible.
    // L'écran doit dire « facture non visible », jamais retomber sur « Aucune ».
    expect(rattachementDeLaLigne({ facture_id: 'disparue' }, [f1])).toEqual({
      factureId: 'disparue',
      implicite: false,
    })
  })

  it('ne rattache rien sans saisie', () => {
    expect(rattachementDeLaLigne(null, [f1])).toEqual({ factureId: null, implicite: false })
  })
})

describe('lignesARattacher', () => {
  const ligneA = { id: 'lA' }
  const ligneB = { id: 'lB' }
  const ligneC = { id: 'lC' }

  it('ne compte que les lignes saisies', () => {
    const reel = { lA: { montant_ht: 100, facture_id: null } }
    const r = lignesARattacher([ligneA, ligneB], reel, [f1, f2])
    expect(r.map((x) => x.id)).toEqual(['lA'])
  })

  it('ne compte pas une ligne déjà rattachée explicitement', () => {
    const reel = {
      lA: { montant_ht: 100, facture_id: 'f1' },
      lB: { montant_ht: 50, facture_id: null },
    }
    const r = lignesARattacher([ligneA, ligneB], reel, [f1, f2])
    expect(r.map((x) => x.id)).toEqual(['lB'])
  })

  it('compte une ligne rattachée seulement implicitement', () => {
    // Un seul facture rattachable : la ligne est implicitement rattachée, mais
    // rien n'est écrit, donc le bouton groupé doit pouvoir l'écrire.
    const reel = { lC: { montant_ht: 80, facture_id: null } }
    const r = lignesARattacher([ligneC], reel, [f1])
    expect(r.map((x) => x.id)).toEqual(['lC'])
  })

  it('compte un additif, dont le coût est sur la ligne elle-même', () => {
    // Un additif n'a pas de saisie dans reelByLine : il EST sa propre saisie.
    const additif = { id: 'aA', isAdditif: true, montant_ht: 240, facture_id: null }
    const r = lignesARattacher([additif], {}, [f1, f2])
    expect(r.map((x) => x.id)).toEqual(['aA'])
  })

  it('ne compte pas un additif déjà rattaché', () => {
    const additif = { id: 'aB', isAdditif: true, montant_ht: 240, facture_id: 'f1' }
    expect(lignesARattacher([additif], {}, [f1, f2])).toEqual([])
  })

  it('ne compte pas un additif sans montant', () => {
    const additif = { id: 'aC', isAdditif: true, montant_ht: null, facture_id: null }
    expect(lignesARattacher([additif], {}, [f1, f2])).toEqual([])
  })

  it('rend une liste vide sans rien', () => {
    expect(lignesARattacher(null, null, null)).toEqual([])
  })
})

describe('mentionDuRattachement', () => {
  it('ne dit rien pour une facture normale du bon lot', () => {
    expect(mentionDuRattachement({ facture: f1, lotDeLaLigne: 'lotA' })).toBe(null)
  })

  it('dit « facture non visible » quand la facture est introuvable', () => {
    expect(mentionDuRattachement({ facture: null, factureId: 'perdue' })).toBe(
      'facture non visible',
    )
  })

  it('dit « facture annulée » pour une annulée encore rattachée', () => {
    // Le cas qui fait mentir l'ecran : la facture est annulee, la page
    // Factures ne la montre plus, donc ses couts disparaissent du total,
    // mais le budget reel affichait son numero comme si tout allait bien.
    expect(mentionDuRattachement({ facture: fAnnulee, lotDeLaLigne: 'lotA' })).toBe(
      'facture annulée',
    )
  })

  it("l'annulée l'emporte sur le hors lot", () => {
    expect(mentionDuRattachement({ facture: fAnnulee, lotDeLaLigne: 'lotB' })).toBe(
      'facture annulée',
    )
  })

  it('dit « hors lot » pour une facture d’un autre lot', () => {
    expect(mentionDuRattachement({ facture: fAutreLot, lotDeLaLigne: 'lotA' })).toBe('hors lot')
  })

  it('dit « seule facture du lot » pour un rattachement implicite', () => {
    expect(mentionDuRattachement({ facture: f1, lotDeLaLigne: 'lotA', implicite: true })).toBe(
      'seule facture du lot',
    )
  })

  it('ne parle pas de lot pour une ligne qui n’en a pas', () => {
    // Un additif orphelin : ses cibles sont les factures du projet sans lot,
    // donc « seule facture du lot » nommerait un lot qui n'existe pas.
    expect(mentionDuRattachement({ facture: fSansLot, lotDeLaLigne: null, implicite: true })).toBe(
      'seule facture hors lot',
    )
  })

  it("n'emploie pas de tiret cadratin", () => {
    const toutes = [
      mentionDuRattachement({ facture: null, factureId: 'x' }),
      mentionDuRattachement({ facture: fAnnulee, lotDeLaLigne: 'lotA' }),
      mentionDuRattachement({ facture: fAutreLot, lotDeLaLigne: 'lotA' }),
      mentionDuRattachement({ facture: f1, lotDeLaLigne: 'lotA', implicite: true }),
    ].join(' ')
    expect(toutes).not.toContain('\u2014')
  })
})

describe('identiteFacture', () => {
  // fmtEur pose une espace fine insécable avant l'euro, et c'est lui qui en
  // décide, pas ce test : on compare le contenu, pas l'espacement.
  const sansFines = (t) => t.replace(/[\u202f\u00a0]/g, ' ')

  it('nomme le type, et met le numéro et le montant en détail', () => {
    expect(
      identiteFacture({
        type: 'acompte_intermediaire',
        numero: 'F-2026-0042',
        montant_ht: 6000,
      }),
    ).toMatchObject({ titre: 'Acompte intermédiaire' })
    expect(
      sansFines(
        identiteFacture({
          type: 'acompte_intermediaire',
          numero: 'F-2026-0042',
          montant_ht: 6000,
        }).detail,
      ),
    ).toBe('F-2026-0042 · 6 000,00 €')
  })

  it('se passe du numéro quand la facture n’est pas encore émise', () => {
    // Le cas qui a motivé ce changement : sans numéro, le menu retombait sur
    // l'objet, qui est le nom du projet, donc le même sur toutes les factures.
    const r = identiteFacture({ type: 'acompte', numero: null, montant_ht: 12000 })
    expect(r.titre).toBe('Acompte')
    expect(sansFines(r.detail)).toBe('12 000,00 €')
  })

  it('nomme le solde et la globale avec le vocabulaire de la page Factures', () => {
    expect(identiteFacture({ type: 'solde', montant_ht: 8000 }).titre).toBe('Solde')
    expect(identiteFacture({ type: 'globale', montant_ht: 1600 }).titre).toBe('Facture globale')
  })

  it("n'affiche jamais l'objet, qui est le même pour tout le projet", () => {
    const r = identiteFacture({
      type: 'acompte',
      numero: null,
      objet: 'PROJET TEST-001 : Festival de test',
      montant_ht: 2000,
    })
    expect(r.titre).toBe('Acompte')
    expect(r.detail).not.toContain('Festival')
  })

  it('ne casse pas sans facture', () => {
    expect(identiteFacture(null)).toEqual({ titre: 'Facture', detail: '' })
  })
})

describe('nomCourtFacture', () => {
  it('rend le numéro quand il existe', () => {
    expect(nomCourtFacture({ type: 'solde', numero: 'F-2026-0031' })).toBe('F-2026-0031')
  })

  it('rend le type quand la facture n’a pas de numéro', () => {
    expect(nomCourtFacture({ type: 'acompte', numero: null })).toBe('Acompte')
  })

  it("ne rend jamais l'objet", () => {
    expect(nomCourtFacture({ type: 'acompte', objet: 'PROJET TEST-001 : Festival' })).toBe(
      'Acompte',
    )
  })
})

describe('LIBELLE_STATUT_FACTURE', () => {
  it('nomme les trois états rattachables', () => {
    expect(LIBELLE_STATUT_FACTURE).toEqual({
      planifiee: 'Prévue',
      emise: 'Émise',
      reglee: 'Réglée',
    })
  })

  it("n'emploie pas de tiret cadratin", () => {
    expect(Object.values(LIBELLE_STATUT_FACTURE).join(' ')).not.toContain('—')
  })
})
