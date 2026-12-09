// Ce qui compte ici, c'est l'arbitrage : une fiche reçue ne doit jamais
// écraser une valeur juste en silence, et ne doit pas crier au conflit pour
// un IBAN écrit avec des espaces.

import { describe, it, expect } from 'vitest'
import { afficherChamp, comparerFiche } from './embauchesFiches'

describe('afficherChamp', () => {
  it('traduit un booléen en réponse lisible', () => {
    expect(afficherChamp('abattement_forfaitaire', true)).toBe('Oui')
    expect(afficherChamp('abattement_forfaitaire', false)).toBe('Non')
  })

  it('distingue le non renseigné du refus', () => {
    expect(afficherChamp('abattement_forfaitaire', null)).toBeNull()
  })

  it('traduit le pays de déclaration', () => {
    expect(afficherChamp('impots_pays', 'france')).toBe('En France')
    expect(afficherChamp('impots_pays', 'etranger')).toBe('À l’étranger')
  })

  it('met les dates au format français', () => {
    expect(afficherChamp('date_naissance', '1990-03-07')).toBe('07/03/1990')
  })
})

describe('comparerFiche', () => {
  const fiche = {
    email: 'amaya@exemple.fr',
    telephone: '0612345678',
    numero_secu: '2 90 03 75 116 024 58',
    iban: 'FR76 3000 1000 0100 0000 0000 123',
    adresse: '12 rue des Lilas',
    code_postal: '75011',
    ville: 'Paris',
    pays: 'France',
  }

  it('ignore les champs vides de la fiche', () => {
    const r = comparerFiche({ email: 'a@b.fr' }, null)
    expect(r.map((c) => c.key)).toEqual(['email'])
  })

  it('marque « nouveau » ce qui remplit un trou', () => {
    const r = comparerFiche(fiche, { email: 'amaya@exemple.fr' })
    expect(r.find((c) => c.key === 'telephone').etat).toBe('nouveau')
  })

  it('marque « conflit » ce qui contredit, avec l’ancienne valeur', () => {
    const r = comparerFiche(fiche, { email: 'autre@exemple.fr' })
    const c = r.find((x) => x.key === 'email')
    expect(c.etat).toBe('conflit')
    expect(c.actuel).toBe('autre@exemple.fr')
    expect(c.propose).toBe('amaya@exemple.fr')
  })

  it('ne voit pas de conflit dans un IBAN écrit autrement', () => {
    const r = comparerFiche(fiche, { iban: 'fr7630001000010000000000123' })
    expect(r.find((c) => c.key === 'iban').etat).toBe('identique')
  })

  it('juge l’adresse d’un bloc', () => {
    const r = comparerFiche(fiche, {
      address: '12 rue des Lilas',
      code_postal: '75011',
      ville: 'Paris',
      pays: 'France',
    })
    expect(r.find((c) => c.key === 'adresse').etat).toBe('identique')
  })

  it('sans contact, tout ce qui est rempli est nouveau', () => {
    const r = comparerFiche(fiche, null)
    expect(r.every((c) => c.etat === 'nouveau')).toBe(true)
    expect(r.map((c) => c.key)).toContain('numero_secu')
  })

  it('compare un abattement refusé sans le confondre avec un vide', () => {
    const r = comparerFiche({ abattement_forfaitaire: false }, { abattement_forfaitaire: true })
    const c = r.find((x) => x.key === 'abattement_forfaitaire')
    expect(c.etat).toBe('conflit')
    expect(c.actuel).toBe('Oui')
    expect(c.propose).toBe('Non')
  })
})
