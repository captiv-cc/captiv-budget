/**
 * Le payload d'un client cree depuis une facture.
 *
 * Trois champs, et pas six : siret, tva_number et l'adresse se completent
 * dans l'ecran Clients, qui existe deja. Rendre null plutot qu'une chaine
 * vide, qui se lirait en base comme une valeur saisie.
 */
export function payloadClient(form, orgId) {
  const nom = String(form?.nom_commercial ?? '').trim()
  if (!nom || !orgId) return null
  const ouNull = (v) => {
    const t = String(v ?? '').trim()
    return t || null
  }
  return {
    org_id: orgId,
    nom_commercial: nom,
    raison_sociale: ouNull(form?.raison_sociale),
    email: ouNull(form?.email),
  }
}

/**
 * Un montant de facture tient-il debout ?
 *
 * Negatif accepte : c'est un avoir. Zero refuse : une facture a 0 € ne
 * facture rien. Les deux modales divergeaient, l'une refusant le negatif
 * (donc tout avoir hors projet), l'autre acceptant « 0 ».
 */
export function montantFactureValide(montant) {
  if (montant === null || montant === undefined || String(montant).trim() === '') return false
  const n = Number(montant)
  return Number.isFinite(n) && n !== 0
}
