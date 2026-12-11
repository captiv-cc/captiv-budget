import { describe, it, expect } from 'vitest'
import { grouperParTiers } from './grouperParTiers'

const vide = { membreByLine: {}, fournisseurById: {}, contactById: {}, devisLineById: {} }

describe('grouperParTiers', () => {
  it('reunit sous un seul tiers des lignes de blocs differents', () => {
    // C'est le point de la vue : une societe facture cinq lignes en une fois,
    // meme si le devis les range dans cinq blocs.
    const g = grouperParTiers(
      [
        { id: '1', fournisseur_id: 'f1', montant_ht: 100, bloc_name: 'Image' },
        { id: '2', fournisseur_id: 'f1', montant_ht: 200, bloc_name: 'Son' },
      ],
      { ...vide, fournisseurById: { f1: { id: 'f1', nom: 'CINECOM' } } },
    )
    expect(g).toHaveLength(1)
    expect(g[0].nom).toBe('CINECOM')
    expect(g[0].total).toBe(300)
    expect(g[0].lignes).toHaveLength(2)
  })

  it('ne perd jamais une ligne sans tiers', () => {
    // Review Focus 2 : les 30 € de l'Optique G-MASTER. Le total de la vue
    // doit egaler la somme des montants, toujours.
    const lignes = [
      { id: '1', fournisseur_id: 'f1', montant_ht: 100 },
      { id: '2', montant_ht: 30 },
    ]
    const g = grouperParTiers(lignes, {
      ...vide,
      fournisseurById: { f1: { id: 'f1', nom: 'CINECOM' } },
    })
    const total = g.reduce((s, x) => s + x.total, 0)
    expect(total).toBe(130)
    expect(g.some((x) => x.nom === 'Sans tiers')).toBe(true)
  })

  it('ne melange pas deux tiers de meme nom mais d identifiants differents', () => {
    const g = grouperParTiers(
      [
        { id: '1', fournisseur_id: 'f1', montant_ht: 100 },
        { id: '2', fournisseur_id: 'f2', montant_ht: 50 },
      ],
      { ...vide, fournisseurById: { f1: { nom: 'CINECOM' }, f2: { nom: 'CINECOM' } } },
    )
    expect(g).toHaveLength(2)
  })

  it('separe un fournisseur et un contact de meme identifiant', () => {
    // Deux tables, deux espaces d'uuid : rien n'interdit la collision.
    const g = grouperParTiers(
      [
        { id: '1', fournisseur_id: 'x', montant_ht: 100 },
        { id: '2', contact_id: 'x', montant_ht: 50 },
      ],
      { ...vide, fournisseurById: { x: { nom: 'ACME' } }, contactById: { x: { nom: 'Martin' } } },
    )
    expect(g).toHaveLength(2)
  })

  it('compte le paye et le reste separement', () => {
    const g = grouperParTiers(
      [
        { id: '1', fournisseur_id: 'f1', montant_ht: 100, paye: true },
        { id: '2', fournisseur_id: 'f1', montant_ht: 200, paye: false },
      ],
      { ...vide, fournisseurById: { f1: { nom: 'CINECOM' } } },
    )
    expect(g[0].paye).toBe(100)
    expect(g[0].reste).toBe(200)
    expect(g[0].total).toBe(300)
  })

  it('trie les plus gros d abord, et laisse Sans tiers en dernier', () => {
    // Sans tiers n'est pas un tiers : il ferme la liste, quel que soit son
    // montant, pour ne pas occuper la premiere ligne de l'ecran.
    const g = grouperParTiers(
      [
        { id: '1', montant_ht: 5000 },
        { id: '2', fournisseur_id: 'f1', montant_ht: 100 },
        { id: '3', fournisseur_id: 'f2', montant_ht: 900 },
      ],
      { ...vide, fournisseurById: { f1: { nom: 'A' }, f2: { nom: 'B' } } },
    )
    expect(g.map((x) => x.nom)).toEqual(['B', 'A', 'Sans tiers'])
  })

  it('tient plus de mille lignes sans en perdre une', () => {
    // Review Focus 5 : PostgREST tronque a 1 000 lignes sans le dire. Le
    // groupement, lui, ne doit rien perdre de ce qu'on lui donne.
    const lignes = Array.from({ length: 2500 }, (_, i) => ({
      id: String(i),
      fournisseur_id: `f${i % 40}`,
      montant_ht: 10,
    }))
    const fournisseurById = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`f${i}`, { nom: `F${i}` }]),
    )
    const g = grouperParTiers(lignes, { ...vide, fournisseurById })
    expect(g).toHaveLength(40)
    expect(g.reduce((s, x) => s + x.lignes.length, 0)).toBe(2500)
    expect(g.reduce((s, x) => s + x.total, 0)).toBe(25000)
  })

  it('accepte une liste absente', () => {
    expect(grouperParTiers(undefined, vide)).toEqual([])
  })

  it('ignore un montant illisible plutot que de rendre NaN', () => {
    const g = grouperParTiers([{ id: '1', fournisseur_id: 'f1', montant_ht: 'cent' }], {
      ...vide,
      fournisseurById: { f1: { nom: 'A' } },
    })
    expect(g[0].total).toBe(0)
  })
})

describe('grouperParTiers, la nature du groupe', () => {
  it('ne prete pas une nature de tiers au groupe Sans tiers', () => {
    // Le groupe prenait la nature de sa PREMIERE ligne : « Sans tiers » se
    // voyait affuble du badge « Société » parce qu'une location de materiel
    // ouvrait la liste. Il n'y a personne en face, donc aucune nature.
    const g = grouperParTiers(
      [
        { id: '1', montant_ht: 10, regime: 'Location matériel' },
        { id: '2', montant_ht: 20, regime: 'Externe' },
      ],
      vide,
    )
    expect(g).toHaveLength(1)
    expect(g[0].nature).toBe('sans_tiers')
  })

  it('garde la nature du tiers sur un vrai groupe', () => {
    const g = grouperParTiers(
      [{ id: '1', fournisseur_id: 'f1', montant_ht: 10, regime: 'Technique' }],
      { ...vide, fournisseurById: { f1: { nom: 'A' } } },
    )
    expect(g[0].nature).toBe('societe')
  })
})

describe('grouperParTiers, ce qui est du et ce qui ne l est pas', () => {
  it('ne compte pas l interne dans le reste du', () => {
    // La spec : « le recap ne reclame plus a Hugo de se payer lui-meme ».
    const g = grouperParTiers(
      [
        { id: '1', montant_ht: 800, regime: 'Interne', paye: false },
        { id: '2', montant_ht: 2160.17, regime: 'Technique', paye: false },
      ],
      vide,
    )
    expect(g).toHaveLength(1)
    expect(g[0].total).toBeCloseTo(2960.17, 2)
    expect(g[0].reste).toBeCloseTo(2160.17, 2)
    expect(g[0].interne).toBe(800)
  })

  it('porte le prevu, le facture et leur ecart', () => {
    // Les colonnes que la spec nomme : Prevu, Facture, Ecart.
    const g = grouperParTiers(
      [
        { id: '1', fournisseur_id: 'f1', montant_ht: 90, prevu: 100, facture: 90 },
        { id: '2', fournisseur_id: 'f1', montant_ht: 220, prevu: 200, facture: 220 },
      ],
      { ...vide, fournisseurById: { f1: { nom: 'CINECOM' } } },
    )
    expect(g[0].prevu).toBe(300)
    expect(g[0].facture).toBe(310)
    expect(g[0].ecart).toBe(10)
  })

  it('ne compte pas une ligne estimee dans le facture', () => {
    // Une ligne sans saisie n'a rien de facture : la mettre dans la colonne
    // Facture melangerait du prevu et du reel sous un seul nombre.
    const g = grouperParTiers(
      [{ id: '1', fournisseur_id: 'f1', montant_ht: 100, prevu: 100, estime: true }],
      { ...vide, fournisseurById: { f1: { nom: 'A' } } },
    )
    expect(g[0].prevu).toBe(100)
    expect(g[0].facture).toBe(0)
    expect(g[0].ecart).toBe(-100)
  })

  it('rend le statut de facture le moins avance du groupe', () => {
    // Une facture attendue sur une ligne suffit a dire que le tiers n'a pas
    // tout envoye : annoncer « payee » parce que la majorite l'est cacherait
    // ce qui reste a reclamer.
    const g = grouperParTiers(
      [
        { id: '1', fournisseur_id: 'f1', montant_ht: 10, facture_fournisseur_statut: 'payee' },
        { id: '2', fournisseur_id: 'f1', montant_ht: 10, facture_fournisseur_statut: 'attendue' },
      ],
      { ...vide, fournisseurById: { f1: { nom: 'A' } } },
    )
    expect(g[0].statutFacture).toBe('attendue')
  })

  it('rend payee quand tout le groupe est paye', () => {
    const g = grouperParTiers(
      [
        { id: '1', fournisseur_id: 'f1', montant_ht: 10, facture_fournisseur_statut: 'payee' },
        { id: '2', fournisseur_id: 'f1', montant_ht: 10, facture_fournisseur_statut: 'payee' },
      ],
      { ...vide, fournisseurById: { f1: { nom: 'A' } } },
    )
    expect(g[0].statutFacture).toBe('payee')
  })
})

describe('grouperParTiers, le statut de facture ignore les estimations', () => {
  it('ne laisse pas une ligne estimee tirer le statut du groupe vers le bas', () => {
    // Une ligne sans saisie n'a aucune facture fournisseur a attendre. La
    // compter « attendue » rendait le bouton inutilisable : on cliquait, la
    // base enregistrait « recue », et l'affichage ne bougeait pas.
    const g = grouperParTiers(
      [
        { id: '1', fournisseur_id: 'f1', montant_ht: 10, facture_fournisseur_statut: 'recue' },
        {
          id: '2',
          fournisseur_id: 'f1',
          montant_ht: 10,
          estime: true,
          facture_fournisseur_statut: 'attendue',
        },
      ],
      { ...vide, fournisseurById: { f1: { nom: 'A' } } },
    )
    expect(g[0].statutFacture).toBe('recue')
  })

  it('rend attendue quand le groupe n a aucune ligne saisie', () => {
    const g = grouperParTiers(
      [{ id: '1', fournisseur_id: 'f1', montant_ht: 10, estime: true }],
      { ...vide, fournisseurById: { f1: { nom: 'A' } } },
    )
    expect(g[0].statutFacture).toBeNull()
  })
})

describe('grouperParTiers, le reste du est le meme nombre que l en-tete', () => {
  it('ne compte pas une estimation dans le reste du', () => {
    // L'en-tete ne compte que les lignes saisies. Si la vue y ajoutait les
    // estimations, le meme ecran affichait « Reste a regler 0,00 € » et
    // « Reste du 30 334,70 € ». Ce qu'on devra payer vit dans Prevu.
    const g = grouperParTiers(
      [
        { id: '1', fournisseur_id: 'f1', montant_ht: 100, prevu: 100, paye: false },
        { id: '2', fournisseur_id: 'f1', montant_ht: 900, prevu: 900, estime: true },
      ],
      { ...vide, fournisseurById: { f1: { nom: 'A' } } },
    )
    expect(g[0].prevu).toBe(1000)
    expect(g[0].reste).toBe(100)
  })
})
