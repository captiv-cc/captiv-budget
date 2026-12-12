import { describe, it, expect } from 'vitest'
import {
  cleLigne,
  cibleValider,
  ciblePayer,
  cibleFacturer,
  cibleTiers,
  lignesCochablesDuBloc,
  lotsDeLaSelection,
  totalAValider,
  phraseResultat,
} from './selectionGroupee'

const L = (id, extra = {}) => ({ id, ...extra })
const A = (id, extra = {}) => ({ id, isAdditif: true, ...extra })

describe('cleLigne', () => {
  it('distingue une ligne de devis d’un additif de même identifiant', () => {
    expect(cleLigne(L('x'))).not.toBe(cleLigne(A('x')))
  })
})

describe('cibleValider', () => {
  it('ne retient que les lignes estimées', () => {
    const reel = { a: { montant_ht: 100 }, b: {} }
    const r = cibleValider([L('a'), L('b'), L('c')], reel)
    expect(r.cibles.map((l) => l.id)).toEqual(['b', 'c'])
    expect(r.ignorees).toEqual([{ raison: 'déjà validée', nombre: 1 }])
  })

  it('écarte les additifs, qui n’ont pas de prévu à confirmer', () => {
    const r = cibleValider([A('x'), L('a')], {})
    expect(r.cibles.map((l) => l.id)).toEqual(['a'])
    expect(r.ignorees).toEqual([{ raison: 'additif', nombre: 1 }])
  })
})

describe('ciblePayer', () => {
  it('écarte les lignes sans saisie, qu’un marquage créerait à 0 €', () => {
    const reel = { a: { montant_ht: 100, paye: false } }
    const r = ciblePayer([L('a'), L('b')], reel)
    expect(r.cibles.map((l) => l.id)).toEqual(['a'])
    expect(r.ignorees).toEqual([{ raison: 'non saisie', nombre: 1 }])
  })

  it('écarte les lignes déjà payées', () => {
    const reel = { a: { montant_ht: 100, paye: true } }
    expect(ciblePayer([L('a')], reel).ignorees).toEqual([
      { raison: 'déjà payée', nombre: 1 },
    ])
  })

  it('retient un additif saisi', () => {
    const r = ciblePayer([A('x', { montant_ht: 50, paye: false })], {})
    expect(r.cibles).toHaveLength(1)
  })
})

describe('cibleFacturer', () => {
  it('écarte les lignes sans montant, comme lignesARattacher', () => {
    const reel = { a: { montant_ht: 100 }, b: { montant_ht: null } }
    const r = cibleFacturer([L('a'), L('b')], reel)
    expect(r.cibles.map((l) => l.id)).toEqual(['a'])
    expect(r.ignorees).toEqual([{ raison: 'non saisie', nombre: 1 }])
  })

  it('garde les lignes deja rattachees : on a coche pour changer', () => {
    // lignesARattacher les ecarte, parce qu'elle sert un bouton « rattacher ce
    // qui traine ». Une selection explicite dit le contraire : ces lignes-la.
    const reel = { a: { montant_ht: 100, facture_id: 'F1' } }
    const r = cibleFacturer([L('a')], reel)
    expect(r.cibles.map((l) => l.id)).toEqual(['a'])
    expect(r.ignorees).toEqual([])
  })

  it('garde un additif deja rattache', () => {
    const r = cibleFacturer([A('x', { montant_ht: 50, facture_id: 'F1' })], {})
    expect(r.cibles).toHaveLength(1)
  })
})

describe('cibleTiers', () => {
  it('écarte les lignes sans saisie quand le choix est un contact', () => {
    const reel = { a: { montant_ht: 100 } }
    const r = cibleTiers([L('a'), L('b')], reel, { type: 'contact' })
    expect(r.cibles.map((l) => l.id)).toEqual(['a'])
    expect(r.ignorees).toEqual([{ raison: 'sans saisie', nombre: 1 }])
  })

  it('retient les lignes sans saisie quand le choix est un fournisseur', () => {
    const r = cibleTiers([L('a'), L('b')], {}, { type: 'fournisseur' })
    expect(r.cibles).toHaveLength(2)
    expect(r.ignorees).toEqual([])
  })

  it('ecarte les additifs : selectTiers ne sait pas les ecrire', () => {
    // selectTiers passe par devis_lines, ou l'additif n'existe pas : l'UPDATE
    // ne touche aucune ligne, sans erreur. Compte comme pose, il faisait dire
    // « 5 tiers poses » pour quatre ecritures.
    const r = cibleTiers([L('a'), A('x')], { a: { montant_ht: 10 } }, { type: 'fournisseur' })
    expect(r.cibles.map((l) => l.id)).toEqual(['a'])
    expect(r.ignorees).toEqual([{ raison: 'additif', nombre: 1 }])
  })

  it('ecarte les additifs aussi pour un contact', () => {
    const r = cibleTiers([A('x', { montant_ht: 10 })], {}, { type: 'contact' })
    expect(r.cibles).toEqual([])
    expect(r.ignorees).toEqual([{ raison: 'additif', nombre: 1 }])
  })
})

describe('lignesCochablesDuBloc', () => {
  it('ne rend rien quand le bloc est replie', () => {
    // La case d'en-tete reste cliquable sur un bloc replie : sans cette
    // regle, un clic cochait 29 lignes dont aucune n'etait a l'ecran.
    expect(lignesCochablesDuBloc([L('a')], [A('x')], true)).toEqual([])
  })

  it('ne rend que les lignes affichees, pas celles repliees a zero euro', () => {
    const visibles = [L('a'), L('b')]
    expect(lignesCochablesDuBloc(visibles, [A('x')], false).map((l) => l.id)).toEqual([
      'a',
      'b',
      'x',
    ])
  })

  it('marque les additifs', () => {
    const r = lignesCochablesDuBloc([], [A('x')], false)
    expect(r[0].isAdditif).toBe(true)
  })
})

describe('lotsDeLaSelection', () => {
  it('rend les lots distincts, le lot absent compris', () => {
    const reel = { a: { lot_id: 'L1' }, b: { lot_id: 'L1' }, c: {} }
    expect(lotsDeLaSelection([L('a'), L('b'), L('c')], reel)).toEqual(['L1', null])
  })

  it('lit le lot d’un additif sur l’additif lui-même', () => {
    expect(lotsDeLaSelection([A('x', { lot_id: 'L2' })], {})).toEqual(['L2'])
  })
})

describe('totalAValider', () => {
  it('somme les coûts prévus des cibles', () => {
    expect(totalAValider([L('a'), L('b')], (l) => (l.id === 'a' ? 100 : 250))).toBe(350)
  })
})

describe('phraseResultat', () => {
  it('se tait sur les écartées quand il n’y en a pas', () => {
    expect(phraseResultat('7 lignes validées', [], 'valider')).toBe('7 lignes validées.')
  })

  it('nomme chaque raison, entre parenthèses', () => {
    expect(
      phraseResultat(
        '5 lignes validées',
        [
          { raison: 'déjà validées', nombre: 3 },
          { raison: 'additifs', nombre: 2 },
        ],
        'valider',
      ),
    ).toBe('5 lignes validées, 5 écartées (3 déjà validées, 2 additifs).')
  })

  it('dit que rien n’a été fait plutôt que d’annoncer zéro', () => {
    expect(
      phraseResultat('', [{ raison: 'additifs', nombre: 3 }], 'valider'),
    ).toBe('Rien à valider (3 additifs).')
  })

  it('accorde au singulier', () => {
    // Vu a l'ecran : « Rien a valider : 1 additifs ecartes. »
    expect(
      phraseResultat('', [{ raison: 'additif', nombre: 1 }], 'valider'),
    ).toBe('Rien à valider (1 additif).')
    expect(
      phraseResultat('1 ligne validée', [{ raison: 'additif', nombre: 1 }], 'valider'),
    ).toBe('1 ligne validée, 1 écartée (1 additif).')
  })

  it('n’emploie pas de tiret cadratin', () => {
    const toutes = [
      phraseResultat('7 lignes validées', [], 'valider'),
      phraseResultat('5 lignes validées', [{ raison: 'additifs', nombre: 2 }], 'valider'),
      phraseResultat('', [{ raison: 'additifs', nombre: 3 }], 'valider'),
    ]
    for (const t of toutes) expect(t).not.toContain('—')
  })
})
