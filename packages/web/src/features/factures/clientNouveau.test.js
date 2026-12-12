import { describe, it, expect } from 'vitest'
import { payloadClient, montantFactureValide } from './clientNouveau'

describe('payloadClient', () => {
  it('exige un nom commercial', () => {
    expect(payloadClient({ nom_commercial: '   ' }, 'org-1')).toBe(null)
    expect(payloadClient({}, 'org-1')).toBe(null)
  })

  it('exige une organisation', () => {
    expect(payloadClient({ nom_commercial: 'ACME' }, null)).toBe(null)
  })

  it('rogne les trois champs et pose l organisation', () => {
    expect(
      payloadClient(
        { nom_commercial: '  ACME  ', raison_sociale: ' ACME SAS ', email: ' a@b.c ' },
        'org-1',
      ),
    ).toEqual({
      org_id: 'org-1',
      nom_commercial: 'ACME',
      raison_sociale: 'ACME SAS',
      email: 'a@b.c',
    })
  })

  it('n envoie pas de chaîne vide pour un champ laissé de côté', () => {
    // Une chaîne vide en base se lit comme une valeur saisie. NULL dit « non renseigné ».
    expect(payloadClient({ nom_commercial: 'ACME', raison_sociale: '', email: '  ' }, 'org-1')).toEqual(
      { org_id: 'org-1', nom_commercial: 'ACME', raison_sociale: null, email: null },
    )
  })
})

describe('montantFactureValide', () => {
  it('accepte un montant positif', () => {
    expect(montantFactureValide('450')).toBe(true)
    expect(montantFactureValide(450)).toBe(true)
  })

  it('accepte un montant negatif, qui est un avoir', () => {
    // Les deux modales refusaient l'une le negatif, l'autre rien du tout :
    // aucun avoir n'etait possible hors projet, et un 0 € passait dans le
    // projet. Un avoir est une facture a montant negatif, pas un cas tordu.
    expect(montantFactureValide('-450')).toBe(true)
    expect(montantFactureValide(-450)).toBe(true)
  })

  it('refuse zero, qui ne facture rien', () => {
    expect(montantFactureValide('0')).toBe(false)
    expect(montantFactureValide(0)).toBe(false)
  })

  it('refuse un montant absent ou illisible', () => {
    expect(montantFactureValide('')).toBe(false)
    expect(montantFactureValide(null)).toBe(false)
    expect(montantFactureValide(undefined)).toBe(false)
    expect(montantFactureValide('quarante')).toBe(false)
  })
})
