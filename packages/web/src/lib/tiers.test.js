import { describe, it, expect } from 'vitest'
import { NATURES, natureParDefaut, resolveTiers } from './tiers'

const contexteVide = {
  membreByLine: {},
  fournisseurById: {},
  contactById: {},
  devisLineById: {},
}

describe('natureParDefaut', () => {
  it('couvre les treize regimes du CHECK', () => {
    expect(natureParDefaut('Location matériel')).toBe('societe')
    expect(natureParDefaut('Technique')).toBe('societe')
    expect(natureParDefaut('Prestation')).toBe('societe')
    expect(natureParDefaut('Prestation facturée')).toBe('societe')
    expect(natureParDefaut('Frais')).toBe('societe')
    expect(natureParDefaut('Frais divers')).toBe('societe')
    expect(natureParDefaut('Externe')).toBe('personne')
    expect(natureParDefaut('Ext. Intermittent')).toBe('personne')
    expect(natureParDefaut('Intermittent Technicien')).toBe('intermittent')
    expect(natureParDefaut('Intermittent Artiste')).toBe('intermittent')
    expect(natureParDefaut('Intermittent')).toBe('intermittent')
    expect(natureParDefaut('Salarié CDD')).toBe('intermittent')
    expect(natureParDefaut('Interne')).toBe('sans_tiers')
  })

  it('ne rend jamais undefined sur un regime absent ou inconnu', () => {
    // Review Focus 1 : budget_reel.regime est nullable sans defaut, et des
    // lignes de production en portent. Une nature absente ferait disparaitre
    // la ligne de la vue par tiers.
    for (const r of [null, undefined, '', 'Regime invente', 0, false]) {
      expect(NATURES).toContain(natureParDefaut(r))
    }
  })

  it('rend la meme chose que le trigger SQL sur un regime absent', () => {
    expect(natureParDefaut(null)).toBe('sans_tiers')
  })
})

describe('resolveTiers', () => {
  it('prend le tiers explicite de la ligne avant tout', () => {
    const t = resolveTiers(
      { id: 'l1', fournisseur_id: 'f1', devis_line_id: 'd1', regime: 'Technique' },
      {
        ...contexteVide,
        membreByLine: { l1: { contact_id: 'c9', nom: 'Dupont', prenom: 'Jean' } },
        fournisseurById: { f1: { id: 'f1', nom: 'CINECOM' } },
        devisLineById: { d1: { fournisseur_id: 'f9' } },
      },
    )
    expect(t.type).toBe('fournisseur')
    expect(t.id).toBe('f1')
    expect(t.nom).toBe('CINECOM')
  })

  it('prend le contact explicite de la ligne avant le membre', () => {
    const t = resolveTiers(
      { id: 'l1', contact_id: 'c1' },
      { ...contexteVide, contactById: { c1: { id: 'c1', nom: 'Martin', prenom: 'Claire' } } },
    )
    expect(t.type).toBe('contact')
    expect(t.id).toBe('c1')
    expect(t.nom).toContain('Martin')
  })

  it('prend le membre d equipe quand la ligne ne porte pas de tiers', () => {
    // membreByLine est indexe par devis_line_id, comme projet_membres en
    // base. Ce test l'indexait par l'id de la ligne, ce que seul un appelant
    // qui fabrique des objets dont `id` EST l'id de devis rendait vrai.
    const t = resolveTiers(
      { id: 'l1', devis_line_id: 'd1' },
      {
        ...contexteVide,
        membreByLine: { d1: { contact_id: 'c2', nom: 'Dupont', prenom: 'Jean' } },
        devisLineById: { d1: { fournisseur_id: 'f9' } },
      },
    )
    expect(t.type).toBe('contact')
    expect(t.id).toBe('c2')
  })

  it('trouve le membre sur une vraie ligne de budget reel, dont l id est le sien', () => {
    // Le cas qui cassait en silence : une ligne lue telle quelle dans
    // budget_reel porte son propre uuid. Chercher le membre sur `id` seul
    // faisait basculer tout l'argent des intermittents sous « Sans tiers ».
    const t = resolveTiers(
      { id: 'uuid-de-la-saisie', devis_line_id: 'd1' },
      { ...contexteVide, membreByLine: { d1: { contact_id: 'c2', nom: 'Dupont' } } },
    )
    expect(t.type).toBe('contact')
    expect(t.id).toBe('c2')
  })

  it('prend devis_lines.fournisseur_id en troisieme', () => {
    const t = resolveTiers(
      { id: 'l1', devis_line_id: 'd1' },
      {
        ...contexteVide,
        fournisseurById: { f9: { id: 'f9', nom: 'VINCI' } },
        devisLineById: { d1: { fournisseur_id: 'f9' } },
      },
    )
    expect(t.type).toBe('fournisseur')
    expect(t.id).toBe('f9')
    expect(t.nom).toBe('VINCI')
  })

  it('rend sans_tiers pour une ligne qui n a rien, et ne la perd pas', () => {
    // Review Focus 2 : c'est la ligne Optique G-MASTER a 30,00 €, que
    // RecapPaiements sautait par `if (!fId) continue`. Les 30 € manquaient
    // entre l'en-tete (2 990,17 €) et le recap (2 960,17 €).
    const t = resolveTiers({ id: 'l1', montant_ht: 30 }, contexteVide)
    expect(t.type).toBe('sans_tiers')
    expect(t.id).toBeNull()
    expect(t.nom).toBe('Sans tiers')
  })

  it('ne rend jamais un nom vide quand le tiers lie a disparu', () => {
    // fournisseur_id en ON DELETE SET NULL : la ligne survit. Mais un
    // identifiant qui pointe vers un tiers absent du contexte, parce que la
    // lecture a ete tronquee, ne doit pas rendre un nom vide.
    const t = resolveTiers({ id: 'l1', fournisseur_id: 'disparu' }, contexteVide)
    expect(t.nom).toBeTruthy()
    expect(t.nom.trim()).not.toBe('')
  })

  it('rend une nature tiree du regime quand la ligne n en porte pas', () => {
    const t = resolveTiers({ id: 'l1', regime: 'Technique' }, contexteVide)
    expect(t.nature).toBe('societe')
  })

  it('prefere la nature posee sur la ligne a celle du regime', () => {
    // La colonne est modifiable : un frais peut venir d'une personne.
    const t = resolveTiers({ id: 'l1', regime: 'Frais', tiers_nature: 'personne' }, contexteVide)
    expect(t.nature).toBe('personne')
  })

  it('accepte une ligne absente sans lever', () => {
    const t = resolveTiers(null, contexteVide)
    expect(t.type).toBe('sans_tiers')
    expect(t.nom).toBe('Sans tiers')
  })
})
