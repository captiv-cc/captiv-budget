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
