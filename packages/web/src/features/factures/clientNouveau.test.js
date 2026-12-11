import { describe, it, expect } from 'vitest'
import { payloadClient } from './clientNouveau'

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
