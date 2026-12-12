import { describe, it, expect } from 'vitest'
import {
  isLate,
  fmtDate,
  sortKey,
  statutMeta,
  typeMeta,
  dateEcheance,
  TYPES,
  echeanceFacture,
  delaiPaiement,
} from './factureStatuts'

describe('isLate', () => {
  it('ignore une facture réglée ou annulée', () => {
    expect(isLate({ statut: 'reglee', date_echeance: '2020-01-01' })).toBe(false)
    expect(isLate({ statut: 'annulee', date_echeance: '2020-01-01' })).toBe(false)
  })

  it('déduit l échéance du délai quand elle n est pas posée', () => {
    expect(isLate({ statut: 'emise', date_envoi: '2020-01-01', delai_paiement: 30 })).toBe(true)
  })

  it('ne juge pas une facture sans échéance calculable', () => {
    expect(isLate({ statut: 'emise' })).toBe(false)
  })
})

describe('fmtDate', () => {
  it('rend DD/MM/YYYY', () => {
    expect(fmtDate('2026-12-31')).toBe('31/12/2026')
  })

  it('rend une chaîne vide sans date, jamais un tiret cadratin', () => {
    expect(fmtDate(null)).toBe('')
  })
})

describe('dateEcheance', () => {
  it('ajoute le délai à la date d envoi', () => {
    expect(dateEcheance('2026-12-01', 30)).toBe('2026-12-31')
  })

  it('ne devine rien sans date d envoi ou sans délai', () => {
    expect(dateEcheance(null, 30)).toBe(null)
    expect(dateEcheance('2026-12-01', null)).toBe(null)
  })
})

describe('sortKey', () => {
  it('classe retard, urgent, émise, planifiée, puis réglée', () => {
    // 0 retard, 1 urgent (<7 j), 2 émise normale, 3 planifiée, 9 réglée
    expect(sortKey({ statut: 'reglee' })).toBe(9)
    expect(sortKey({ statut: 'emise', date_echeance: '2020-01-01' })).toBe(0)
    expect(sortKey({ statut: 'planifiee' })).toBe(3)
  })
})

describe('statutMeta', () => {
  it('retombe sur planifiee pour une clé inconnue', () => {
    // « en_attente » est l'ancien vocabulaire de Compta, que la base ignore.
    expect(statutMeta('en_attente').key).toBe('planifiee')
  })
})

describe('typeMeta', () => {
  it('retombe sur acompte pour une clé inconnue', () => {
    expect(typeMeta('inconnu').key).toBe('acompte')
  })
})

describe('isLate ne parle que de ce que le client doit', () => {
  it('tient une emise echue pour en retard', () => {
    expect(isLate({ statut: 'emise', date_echeance: '2020-01-01' })).toBe(true)
  })

  it('ne tient PAS une planifiee echue pour en retard', () => {
    // Une planifiee n'est pas partie chez le client : il ne peut pas etre en
    // retard de la payer. C'est nous qui sommes en retard de l'envoyer, ce qui
    // n'est pas la meme chose et ne se compte pas dans « En retard ».
    expect(isLate({ statut: 'planifiee', date_echeance: '2020-01-01' })).toBe(false)
  })

  it('ne tient ni une reglee ni une annulee pour en retard', () => {
    expect(isLate({ statut: 'reglee', date_echeance: '2020-01-01' })).toBe(false)
    expect(isLate({ statut: 'annulee', date_echeance: '2020-01-01' })).toBe(false)
  })

  it('laisse tranquille une emise a venir ou sans echeance', () => {
    expect(isLate({ statut: 'emise', date_echeance: '2099-01-01' })).toBe(false)
    expect(isLate({ statut: 'emise' })).toBe(false)
  })
})

describe('dateEcheance', () => {
  it('un delai de zero donne une echeance au jour meme', () => {
    expect(dateEcheance('2027-01-15', 0)).toBe('2027-01-15')
  })

  it('un delai absent ne donne pas d echeance', () => {
    expect(dateEcheance('2027-01-15', null)).toBeNull()
    expect(dateEcheance('2027-01-15', '')).toBeNull()
  })
})

describe('les libelles des types', () => {
  it('sont raccourcis', () => {
    expect(TYPES.find((t) => t.key === 'acompte').label).toBe('Acompte')
    expect(TYPES.find((t) => t.key === 'solde').label).toBe('Solde')
  })
})

describe('echeanceFacture', () => {
  it('part de la date d emission', () => {
    expect(
      echeanceFacture({ date_emission: '2026-12-12', delai_paiement: 30 }),
    ).toBe('2027-01-11')
  })

  it('retombe sur date_envoi pour les anciennes lignes', () => {
    // date_envoi n'est plus saisi nulle part, mais la production en porte.
    expect(echeanceFacture({ date_envoi: '2026-12-12', delai_paiement: 30 })).toBe('2027-01-11')
  })

  it('respecte une echeance posee a la main', () => {
    expect(
      echeanceFacture({ date_emission: '2026-12-12', delai_paiement: 30, date_echeance: '2027-03-01' }),
    ).toBe('2027-03-01')
  })

  it('rend null quand il n y a pas de point de depart', () => {
    expect(echeanceFacture({ delai_paiement: 30 })).toBeNull()
    expect(echeanceFacture(null)).toBeNull()
  })

  it('traite un delai de zero comme le jour meme', () => {
    expect(echeanceFacture({ date_emission: '2026-12-12', delai_paiement: 0 })).toBe('2026-12-12')
  })
})

describe('delaiPaiement', () => {
  it('garde un zero saisi', () => {
    // Un paiement comptant est un delai de zero, pas un champ vide. Le
    // reecrire a 30 change un delai negocie sans le dire.
    expect(delaiPaiement(0)).toBe(0)
    expect(delaiPaiement('0')).toBe(0)
  })

  it('retombe sur 30 quand rien n est saisi', () => {
    expect(delaiPaiement('')).toBe(30)
    expect(delaiPaiement(null)).toBe(30)
    expect(delaiPaiement(undefined)).toBe(30)
    expect(delaiPaiement('abc')).toBe(30)
  })

  it('garde les valeurs ordinaires', () => {
    expect(delaiPaiement(45)).toBe(45)
    expect(delaiPaiement('45')).toBe(45)
  })
})

describe('isLate avec les nouvelles factures', () => {
  it('voit le retard d une facture qui n a que sa date d emission', () => {
    // Le defaut trouve en relecture : une facture emise depuis l'ecran 2 ou
    // une prevision passee en emise n'a ni date_envoi ni date_echeance. Elle
    // ne serait jamais comptee en retard.
    expect(
      isLate({ statut: 'emise', date_emission: '2020-01-01', delai_paiement: 30 }),
    ).toBe(true)
  })
})
