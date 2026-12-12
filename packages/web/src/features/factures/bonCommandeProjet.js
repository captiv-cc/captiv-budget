/**
 * Ecrire le bon de commande sur le projet, et dire ce qui s'est passe.
 *
 * Hugo veut que le bon de commande saisi sur une facture mette a jour celui
 * du projet. La base ne laisse pas tout le monde le faire : `projets_scoped_update`
 * n'ouvre l'update qu'aux administrateurs, aux charges de production membres
 * et a qui a les infos du projet en ecriture. L'onglet Factures, lui, est
 * ouvert plus largement.
 *
 * Et le refus ne se voit pas : PostgREST rend ZERO LIGNE sans erreur quand la
 * policy ne passe pas. Tester `error` seul laisserait croire que c'est passe.
 * On compte donc les lignes rendues.
 *
 * Rend un verdict, jamais une exception : la facture, elle, est deja
 * enregistree, et un echec ici ne doit pas defaire ce qui a reussi.
 *
 *   'inchange' le projet portait deja cette reference, ou il n'y a rien a ecrire
 *   'ecrit'    le projet a ete mis a jour
 *   'refuse'   la base a refuse, en silence ou non
 */
export async function ecrireBonCommandeProjet(
  client,
  projectId,
  bonCommande,
  bcFactureInitial,
  bcProjet,
) {
  const valeur = bonCommande || null
  if (!projectId) return 'inchange'

  // L'utilisateur n'a pas touche au champ : rien a propager. Sans ce garde,
  // ouvrir une facture juste pour coller son numero Qonto repoussait au
  // projet le BC que cette facture portait depuis la reprise de migration,
  // ecrasant en silence celui que le projet avait depuis.
  if ((bcFactureInitial || null) === valeur) return 'inchange'

  // Le projet porte deja la valeur : l'ecrire ne changerait rien, et un
  // refus de la base ferait apparaitre un message pour une non-action.
  if ((bcProjet || null) === valeur) return 'inchange'

  const { data, error } = await client
    .from('projects')
    .update({ bon_commande: valeur })
    .eq('id', projectId)
    .select('id')

  if (error) return 'refuse'
  // Zero ligne rendue : la policy a refuse, sans erreur. C'est le cas qui se
  // tait, et celui qu'il faut dire.
  return data?.length ? 'ecrit' : 'refuse'
}

/**
 * Ce qu'on affiche apres. Rien quand il n'y a rien a dire : une phrase qui
 * confirme ce que l'utilisateur vient de faire est du bruit.
 */
export function messageBonCommande(verdict) {
  if (verdict !== 'refuse') return ''
  return "Le bon de commande est enregistré sur la facture. Le projet garde le sien : le modifier demande le droit d'écriture sur les infos du projet."
}
