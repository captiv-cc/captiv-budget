/**
 * PrevisionModal — poser une prevision de facture, en cinq champs.
 *
 * L'ecran que la modale d'avant n'avait pas. Elle demandait a la creation ce
 * qui n'existe qu'apres : un numero que Qonto attribue, un lien vers une
 * facture qui n'est pas encore partie, une date d'envoi. Poser une prevision
 * n'a besoin de rien de tout ca.
 *
 * Cinq champs, et pas un sixieme : le lot, le type, le montant, la date
 * prevue, le bon de commande.
 *
 * Deux choses s'ecrivent sans se montrer, parce que deux autres ecrans
 * mentiraient sinon :
 *
 *   - `objet`, parce que le tableau de bord du projet affiche `objet || type`
 *     et imprimerait la cle brute « acompte_intermediaire » ;
 *   - `tva_pct`, repris du devis, parce que `factures.montant_ttc` est une
 *     colonne GENEREE depuis ce taux, dont le defaut est 20 : la prevision de
 *     tresorerie TTC est fausse des qu'un devis est a 10 ou a 0 %.
 *
 * Le depassement de 100 % s'affiche ici sans bloquer. C'est l'emission qui
 * refuse : poser 110 % est une faute de frappe qu'on corrige, pas la peine
 * d'aboyer avant que rien ne soit parti.
 */
import { useEffect, useMemo, useState } from 'react'
import { Package, X } from 'lucide-react'
import MontantFacture from './MontantFacture'
import { TYPES, today } from '../../lib/factureStatuts'
import {
  montantSolde,
  objetFacture,
  pctDepart,
  resteARepartir,
  montantDepuisPct,
} from '../../lib/planFacturation'
import { montantFactureValide } from './clientNouveau'
import { payloadPrevision } from './previsionPayload'
import { ecrireBonCommandeProjet, messageBonCommande } from './bonCommandeProjet'
import { supabase } from '../../lib/supabase'
import { notify } from '../../lib/notify'

const fmtEur = (n) =>
  `${Number(n || 0).toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`

const champStyle = {
  minHeight: 44,
  background: 'var(--bg-elev)',
  border: '1px solid var(--brd)',
  color: 'var(--txt)',
}

export default function PrevisionModal({
  open,
  onClose,
  onSave,
  facture,
  project,
  projectId,
  factures,
  lots,
  activeLots,
  refDevisByLot,
  refSynthByLot,
}) {
  const [lotId, setLotId] = useState(null)
  const [type, setType] = useState('acompte')
  const [montantHT, setMontantHT] = useState('')
  const [prevueLe, setPrevueLe] = useState('')
  const [bonCommande, setBonCommande] = useState('')
  const [saving, setSaving] = useState(false)
  const [erreur, setErreur] = useState('')

  const refDevis = lotId ? refDevisByLot[lotId] : null
  const refSynth = lotId ? refSynthByLot[lotId] : null
  const devisHT = refSynth?.totalHTFinal || 0
  const acomptePct = Number(refDevis?.acompte_pct) || 30
  const lot = useMemo(() => lots.find((l) => l.id === lotId) || null, [lots, lotId])

  useEffect(() => {
    if (!open) return
    setErreur('')
    setSaving(false)
    const lotDepart =
      facture?.lot_id ?? (activeLots.length > 0 ? activeLots[0].id : lots[0]?.id || null)
    setLotId(lotDepart)

    if (facture) {
      setType(facture.type || 'acompte')
      setMontantHT(facture.montant_ht ?? '')
      setPrevueLe(facture.date_emission || '')
      setBonCommande(facture.bon_commande || '')
      return
    }

    const dHT = lotDepart ? refSynthByLot[lotDepart]?.totalHTFinal || 0 : 0
    const pctAcompte = Number(refDevisByLot[lotDepart]?.acompte_pct) || 30
    setType('acompte')
    setMontantHT(dHT > 0 ? montantDepuisPct(pctDepart('acompte', pctAcompte), dHT) : '')
    setPrevueLe(today())
    // Le bon de commande du projet, qu'on peut corriger pour cette facture.
    setBonCommande(project?.bon_commande || '')
  }, [open, facture]) // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Les factures d'un lot, celle qu'on edite exclue. Un solde se calcule sur
   * SON lot : compter celles des autres lots faisait proposer 9 816,77 € la
   * ou il restait 13 416,77 € sur le lot, pendant que le reste affiche juste
   * a cote annonçait le bon nombre. Deux chiffres qui se contredisent sur le
   * meme ecran, ce que cette refonte s'interdit.
   *
   * Une facture hors lot a `lot_id` nul, et `lotId` vaut null aussi : la
   * comparaison les reunit, ce qui est bien ce qu'on veut.
   */
  function facturesDuLot(lot) {
    return (factures || []).filter((f) => f.id !== facture?.id && (f.lot_id || null) === lot)
  }

  /**
   * Choisir « Solde » met ce qui reste du devis, acomptes deduits. C'est la
   * regle du moindre clic : le Desk connait le nombre, il ne doit pas le
   * faire calculer. En euros exacts, jamais par le pourcentage arrondi.
   */
  function changerType(nouveau) {
    setType(nouveau)
    if (!(devisHT > 0)) return
    if (nouveau === 'solde') {
      setMontantHT(montantSolde(facturesDuLot(lotId), devisHT))
    } else if (nouveau === 'globale') {
      setMontantHT(devisHT)
    } else {
      setMontantHT(montantDepuisPct(pctDepart(nouveau, acomptePct), devisHT))
    }
  }

  function changerLot(nouveau) {
    setLotId(nouveau)
    if (facture) return
    const dHT = nouveau ? refSynthByLot[nouveau]?.totalHTFinal || 0 : 0
    if (!(dHT > 0)) {
      setMontantHT('')
      return
    }
    const pctAcompte = Number(refDevisByLot[nouveau]?.acompte_pct) || 30
    setMontantHT(
      type === 'solde'
        ? montantSolde(facturesDuLot(nouveau), dHT)
        : type === 'globale'
          ? dHT
          : montantDepuisPct(pctDepart(type, pctAcompte), dHT),
    )
  }

  // Le depassement s'affiche, il ne bloque pas.
  const autres = facturesDuLot(lotId)
  const plan = devisHT > 0 ? resteARepartir([...autres, { montant_ht: montantHT }], devisHT) : null

  async function enregistrer() {
    setSaving(true)
    setErreur('')
    try {
      await onSave(
        payloadPrevision(
          {
            projectId,
            lotId,
            devisId: refDevisByLot[lotId]?.id,
            type,
            montantHT,
            prevueLe,
            bonCommande,
          },
          { objet: objetFacture(project, bonCommande), tvaPct: refDevis?.tva_rate },
          facture,
        ),
        facture?.id || null,
      )

      // La facture D'ABORD : si son enregistrement echoue, le projet ne doit
      // pas porter le bon de commande d'une facture qui n'existe pas.
      //
      // Le refus passe par une notification et non par le pied de la modale :
      // elle se ferme sur un enregistrement reussi, et le message n'aurait
      // pas le temps d'etre lu.
      const message = messageBonCommande(
        await ecrireBonCommandeProjet(
          supabase,
          projectId,
          bonCommande,
          facture?.bon_commande,
          project?.bon_commande,
        ),
      )
      if (message) notify.warn(message)
    } catch (e) {
      console.error('[prevision:enregistrer]', e)
      setErreur(e?.message || "L'enregistrement a échoué. Rien n'a été modifié.")
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,.6)' }}
    >
      <div
        className="w-full max-w-lg rounded-xl shadow-2xl flex flex-col max-h-[90vh]"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
      >
        <div
          className="flex items-start justify-between px-5 py-4"
          style={{ borderBottom: '1px solid var(--brd)' }}
        >
          <div className="min-w-0">
            <h2 className="font-semibold text-sm" style={{ color: 'var(--txt)' }}>
              {facture ? 'Modifier la prévision' : 'Poser une prévision'}
            </h2>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--txt-3)' }}>
              {devisHT > 0
                ? `Devis de référence${lot ? ` (${lot.title})` : ''} : ${fmtEur(devisHT)} HT`
                : 'Pas de devis de référence, saisie libre'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg flex items-center justify-center transition-colors shrink-0"
            style={{ width: 44, height: 44, color: 'var(--txt-3)' }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elev)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = '')}
            title="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-3.5">
          {/* Le lot reste toujours visible : c'est la seule facon de poser une
              facture hors lot, cas que la base autorise et que l'onglet range
              dans un groupe a part. */}
          <label className="block">
            <span
              className="text-[11px] font-medium inline-flex items-center gap-1"
              style={{ color: 'var(--txt-3)' }}
            >
              <Package className="w-3 h-3" />
              Lot
            </span>
            <select
              value={lotId || ''}
              onChange={(e) => changerLot(e.target.value || null)}
              disabled={Boolean(facture)}
              className="mt-1 w-full rounded-lg px-3 text-sm outline-none disabled:opacity-60"
              style={champStyle}
            >
              <option value="">Hors lot</option>
              {/* devis_lots porte `archived`, pas `archived_at` : la
                  condition etait toujours fausse et un lot archive se
                  proposait comme un lot normal, sans marqueur. */}
              {lots.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                  {l.archived ? ' (archivé)' : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-[11px] font-medium" style={{ color: 'var(--txt-3)' }}>
              Type *
            </span>
            <select
              value={type}
              onChange={(e) => changerType(e.target.value)}
              className="mt-1 w-full rounded-lg px-3 text-sm outline-none"
              style={champStyle}
            >
              {TYPES.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <MontantFacture
            montantHT={montantHT}
            devisHT={devisHT}
            factures={autres}
            acomptePct={acomptePct}
            onChange={setMontantHT}
          />

          <label className="block">
            <span className="text-[11px] font-medium" style={{ color: 'var(--txt-3)' }}>
              Prévue le
            </span>
            <input
              type="date"
              value={prevueLe}
              onChange={(e) => setPrevueLe(e.target.value)}
              className="mt-1 w-full rounded-lg px-3 text-sm outline-none"
              style={champStyle}
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-medium" style={{ color: 'var(--txt-3)' }}>
              Bon de commande
            </span>
            <input
              type="text"
              value={bonCommande}
              onChange={(e) => setBonCommande(e.target.value)}
              placeholder="Référence du client"
              className="mt-1 w-full rounded-lg px-3 text-sm outline-none"
              style={champStyle}
            />
          </label>
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-4"
          style={{ borderTop: '1px solid var(--brd)' }}
        >
          {erreur ? (
            <p className="text-[11px] mr-auto" style={{ color: 'var(--red)' }}>
              {erreur}
            </p>
          ) : plan?.depasse ? (
            <p className="text-[11px] mr-auto" style={{ color: 'var(--amber)' }}>
              Ce lot totaliserait {plan.pctTotal} % du devis. L&apos;émission le refusera.
            </p>
          ) : null}
          <button
            onClick={onClose}
            className="px-4 rounded-lg text-sm transition-colors"
            style={{ minHeight: 44, background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
          >
            Annuler
          </button>
          <button
            onClick={enregistrer}
            disabled={saving || !montantFactureValide(montantHT)}
            className="px-4 rounded-lg text-sm font-medium text-white transition-opacity disabled:opacity-50"
            style={{ minHeight: 44, background: 'var(--blue-solid)' }}
          >
            {saving ? 'Enregistrement…' : facture ? 'Enregistrer' : 'Poser la prévision'}
          </button>
        </div>
      </div>
    </div>
  )
}
