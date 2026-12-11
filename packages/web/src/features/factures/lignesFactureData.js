/**
 * lignesFactureData — lecture et ecriture des lignes d'une facture.
 *
 * Les lignes sont remplacees en bloc et non modifiees une par une : l'ecran
 * les edite dans un tableau local, et l'enregistrement est un geste unique.
 * C'est aussi ce qui permet au bouton « Reprendre le devis » de reposer une
 * derivation entiere sans reconciliation ligne a ligne.
 */
import { supabase } from '../../lib/supabase'
import { lireToutesLesPages } from '../../lib/pagination'

/**
 * Les lignes pretes a inserer : facture attachee, sort_order renumerote dans
 * l'ordre du tableau, defauts de la table appliques.
 *
 * Seules les colonnes que porte facture_lignes sont recopiees. Une ligne
 * derivee arrive avec un `id` ou un champ de travail, et PostgREST refuserait
 * l'insert entier pour une colonne inconnue.
 */
export function preparerInsert(factureId, lignes) {
  return (lignes || []).map((l, i) => ({
    facture_id: factureId,
    titre: String(l.titre ?? ''),
    description: l.description ? String(l.description) : null,
    quantite: Number(l.quantite ?? 1),
    unite: l.unite ?? null,
    prix_ht: Number(l.prix_ht ?? 0),
    tva_pct: Number(l.tva_pct ?? 20),
    sort_order: i,
  }))
}

/** Les lignes d'une facture, dans leur ordre d'affichage. */
export async function chargerLignes(factureId) {
  if (!factureId) return []
  return lireToutesLesPages(() =>
    supabase
      .from('facture_lignes')
      .select('*')
      .eq('facture_id', factureId)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true }),
  )
}

/**
 * Remplace toutes les lignes d'une facture.
 *
 * L'insert est construit en memoire AVANT le delete : une ligne mal formee
 * fait echouer `preparerInsert` ou l'insert lui-meme, et on ne veut pas
 * qu'une facture se retrouve sans lignes parce que la nouvelle liste etait
 * invalide. Postgres n'offre pas de transaction depuis PostgREST, donc
 * l'ordre est la seule garantie disponible.
 */
export async function remplacerLignes(factureId, lignes) {
  const aInserer = preparerInsert(factureId, lignes)
  const { error: eDelete } = await supabase
    .from('facture_lignes')
    .delete()
    .eq('facture_id', factureId)
  if (eDelete) throw eDelete
  if (!aInserer.length) return
  const { error: eInsert } = await supabase.from('facture_lignes').insert(aInserer)
  if (eInsert) throw eInsert
}
