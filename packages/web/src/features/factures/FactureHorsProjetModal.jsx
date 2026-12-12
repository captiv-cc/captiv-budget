/**
 * FactureHorsProjetModal — facturer sans projet ni devis.
 *
 * Hugo facture parfois un cadreur sur une journee. Il n'y a alors ni lot ni
 * devis de reference, donc ni pourcentage, ni derivation des lignes, ni
 * reste a repartir : tout ce qui fait la complexite de la modale d'un projet
 * disparait. Ce qui reste, les champs communs, vient de ChampsFacture.
 *
 * Le type est force a « globale » et son selecteur n'apparait pas : acompte,
 * acompte intermediaire et solde se definissent par un pourcentage du devis,
 * et il n'y en a pas.
 *
 * Reservee aux admins (peutCreerHorsProjet), comme la RLS.
 */
import { useState, useEffect, useCallback, useRef } from 'react'
import { X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { notify } from '../../lib/notify'
import { today,
  echeanceFacture,
  delaiPaiement,
} from '../../lib/factureStatuts'
import { montantFactureValide } from './clientNouveau'
import { ecartLignes, baseEgalite, emissionBloquee } from '../../lib/factureLignes'
import { chargerLignes, remplacerLignes } from './lignesFactureData'
import ChampsFacture from './ChampsFacture'
import BlocQonto from './BlocQonto'
import MontantFacture from './MontantFacture'
import ClientSelect from './ClientSelect'
import LignesFacture from './LignesFacture'
import CopieQonto from './CopieQonto'

const VIDE = {
  objet: '',
  numero: '',
  bon_commande: '',
  qonto_url: '',
  montant_ht: '',
  tva_pct: 20,
  // Present des le premier rendu, sinon le champ naitrait non controle et
  // React avertirait au premier changement.
  delai_paiement: 30,
  statut: 'emise',
  date_emission: today(),
  date_envoi: '',
  date_echeance: '',
  date_reglement: '',
  notes: '',
  client_id: null,
}

export default function FactureHorsProjetModal({ open, facture, onClose, onSave }) {
  const { org } = useAuth()
  const [form, setForm] = useState(VIDE)
  const [lignes, setLignes] = useState([])
  // Tant que les lignes ne sont pas lues, enregistrer ne doit pas les
  // remplacer par un tableau vide : null veut dire « pas lues ».
  const [lignesPretes, setLignesPretes] = useState(false)
  const [enCours, setEnCours] = useState(false)
  // L'id de la facture que CETTE ouverture a creee. Sans lui, un second clic
  // apres l'echec de l'ecriture des lignes refaisait un insert, puisque
  // l'insert, lui, avait reussi : deux factures pour une prestation.
  const idCree = useRef(null)

  const set = useCallback((champ, valeur) => {
    setForm((f) => ({ ...f, [champ]: valeur }))
  }, [])

  useEffect(() => {
    if (!open) return
    setLignesPretes(false)
    idCree.current = null
    if (facture) {
      setForm({
        ...VIDE,
        ...facture,
        delai_paiement: facture.delai_paiement ?? 30,
        montant_ht: facture.montant_ht ?? '',
        tva_pct: facture.tva_pct ?? 20,
        date_emission: facture.date_emission || '',
        date_envoi: facture.date_envoi || '',
        date_echeance: facture.date_echeance || '',
        date_reglement: facture.date_reglement || '',
        objet: facture.objet || '',
        numero: facture.numero || '',
        bon_commande: facture.bon_commande || '',
        qonto_url: facture.qonto_url || '',
        notes: facture.notes || '',
      })
      chargerLignes(facture.id).then((l) => {
        setLignes(l)
        setLignesPretes(true)
      })
    } else {
      setForm(VIDE)
      setLignes([])
      setLignesPretes(true)
    }
  }, [open, facture])

  const montantHT = Number(form.montant_ht) || 0
  const montantTTC = montantHT * (1 + Number(form.tva_pct) / 100)
  // Pas de devis, donc pas de synthese : les lignes se mesurent au montant
  // de la facture.
  const base = baseEgalite({ type: 'globale', montant_ht: montantHT }, null)
  const ecart = ecartLignes(lignes, base)
  const emissionRefusee = emissionBloquee(form.statut, lignes, base, facture?.statut)

  const enregistrer = async () => {
    if (!org?.id) {
      notify.error('Organisation introuvable')
      return
    }
    if (!montantFactureValide(form.montant_ht)) {
      notify.error('Le montant HT est obligatoire')
      return
    }
    setEnCours(true)
    const payload = {
      org_id: org.id,
      project_id: null,
      lot_id: null,
      devis_id: null,
      client_id: form.client_id || null,
      type: 'globale',
      objet: form.objet || null,
      numero: form.numero || null,
      qonto_url: form.qonto_url || null,
      montant_ht: montantHT,
      tva_pct: Number(form.tva_pct) || 20,
      statut: form.statut,
      date_emission: form.date_emission || null,
      date_envoi: form.date_envoi || null,
      delai_paiement: delaiPaiement(form.delai_paiement),
      // Depuis la refonte, l'echeance part de la date d'emission : plus
      // aucun ecran ne saisit date_envoi, donc la calculer dessus rendait
      // null et eteignait le suivi des retards.
      date_echeance: echeanceFacture({ ...form, delai_paiement: delaiPaiement(form.delai_paiement) }) || null,
      date_reglement: form.date_reglement || null,
      bon_commande: form.bon_commande || null,
      notes: form.notes || null,
    }

    try {
      let id = facture?.id || idCree.current
      if (id) {
        const { error } = await supabase.from('factures').update(payload).eq('id', id)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from('factures')
          .insert(payload)
          .select('id')
          .single()
        if (error) throw error
        id = data.id
        idCree.current = id
      }
      // Les lignes seulement si elles ont ete lues : sinon on effacerait
      // celles d'une facture dont le chargement n'a pas abouti.
      if (id && lignesPretes) await remplacerLignes(id, lignes)
      setEnCours(false)
      onSave?.()
    } catch (e) {
      setEnCours(false)
      notify.error(e?.message || 'Enregistrement impossible')
    }
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,.6)' }}
    >
      <div
        className="w-full max-w-3xl rounded-xl shadow-2xl flex flex-col max-h-[90vh]"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
      >
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid var(--brd)' }}
        >
          <div className="min-w-0">
            <h2 className="font-semibold text-sm" style={{ color: 'var(--txt)' }}>
              {facture ? 'Modifier la facture hors projet' : 'Nouvelle facture hors projet'}
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
              Sans projet ni devis. Visible des seuls administrateurs.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg"
            title="Fermer"
            style={{ color: 'var(--txt-3)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          <ChampsFacture
            form={form}
            onChange={set}
            montantTTC={montantTTC}
            champType={
              <label className="block">
                <span className="text-[11px] font-medium" style={{ color: 'var(--txt-3)' }}>
                  Client
                </span>
                <div className="mt-1">
                  <ClientSelect
                    value={form.client_id}
                    onChange={(id) => set('client_id', id)}
                  />
                </div>
              </label>
            }
            blocMontant={
              // Hors projet, pas de devis : le montant se saisit en euros, et
              // le pourcentage comme le reste a repartir n'ont rien a
              // mesurer. MontantFacture les retire de lui-meme.
              <MontantFacture
                montantHT={form.montant_ht}
                devisHT={0}
                factures={[]}
                onChange={(v) => set('montant_ht', v)}
              />
            }
            blocQonto={<BlocQonto form={form} onChange={set} />}
          >
            <LignesFacture
              lignes={lignes}
              onChange={setLignes}
              facture={{
                type: 'globale',
                montant_ht: montantHT,
                tva_pct: Number(form.tva_pct) || 20,
              }}
              devisData={null}
              synthese={null}
              refDevis=""
              pct={0}
            />
            <CopieQonto
              lignes={lignes}
              ecart={ecart}
              reference="la facture"
              entete={{
                objet: form.objet || '',
                bon_commande: form.bon_commande || '',
                delai_paiement: form.delai_paiement,
                date_echeance: echeanceFacture(form) || '',
              }}
            />
          </ChampsFacture>
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-4"
          style={{ borderTop: '1px solid var(--brd)' }}
        >
          {emissionRefusee && (
            <p className="text-[11px] mr-auto" style={{ color: 'var(--red)' }}>
              Les lignes ne tombent pas juste : cette facture ne peut pas passer en «&nbsp;
              {form.statut === 'reglee' ? 'Réglée' : 'Émise'}&nbsp;».
            </p>
          )}
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm"
            style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
          >
            Annuler
          </button>
          <button
            onClick={enregistrer}
            disabled={enCours || emissionRefusee || !montantFactureValide(form.montant_ht)}
            className="px-4 py-2 rounded-lg text-sm font-medium"
            style={{
              background: emissionRefusee || montantHT <= 0 ? 'var(--bg-elev)' : 'var(--blue-solid)',
              color: emissionRefusee || montantHT <= 0 ? 'var(--txt-3)' : 'white',
              opacity: enCours ? 0.6 : 1,
            }}
          >
            {enCours ? 'Enregistrement…' : facture ? 'Enregistrer' : 'Créer la facture'}
          </button>
        </div>
      </div>
    </div>
  )
}
