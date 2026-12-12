/**
 * FactureModal — emettre une facture, et modifier une facture qui existe.
 *
 * Les ecrans 2 et 3 de la refonte. Sorti de FacturesTab.jsx, ou il occupait
 * 530 des 1 940 lignes du fichier.
 *
 * Il ne recoit AUCUN contexte de projet : la page Comptabilite n'a pas de
 * `useProjet()`, et tout ce dont cet ecran a besoin arrive en props. Sans
 * ca, il ne pourrait pas servir une facture hors projet.
 */
import { useState, useEffect, useMemo, useRef } from 'react'
import { X, Package } from 'lucide-react'

import { fmtEur } from '../../lib/cotisations'
import LignesFacture from './LignesFacture'
import CopieQonto from './CopieQonto'
import ChampsFacture from './ChampsFacture'
import BlocQonto from './BlocQonto'
import MontantFacture from './MontantFacture'
import { chargerLignes } from './lignesFactureData'
import { montantFactureValide } from './clientNouveau'
import { ecrireBonCommandeProjet, messageBonCommande } from './bonCommandeProjet'
import { supabase } from '../../lib/supabase'
import { notify } from '../../lib/notify'
import {
  ecartLignes,
  baseEgalite,
  libelleBase,
  emissionBloquee,
  deriverLignes,
} from '../../lib/factureLignes'
import { TYPES, today, echeanceFacture,
  delaiPaiement,
} from '../../lib/factureStatuts'
import {
  pctDepuisMontant,
  pctDepart,
  objetFacture,
  objetSuitBonCommande,
  resteARepartir,
  blocageDepassement,
  montantSolde,
  montantDepuisPct,
} from '../../lib/planFacturation'
import { refDevisClient } from '../../lib/lots'

// ─── Modal création / édition ─────────────────────────────────────────────────
export default function FactureModal({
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
  devisLinesByDevis,
  devisCatsByDevis,
  // Vrai quand on emet une prevision : l'ecran est le meme, mais il ne
  // « modifie » pas, il fait partir la facture. Le dire change ce que
  // l'utilisateur croit etre en train de faire.
  emission = false,
}) {
  const [selectedLotId, setSelectedLotId] = useState(null)

  // Déduit le refDevis/refSynth du lot sélectionné
  const selectedLot = useMemo(
    () => lots.find((l) => l.id === selectedLotId) || null,
    [lots, selectedLotId],
  )
  const refDevis = selectedLotId ? refDevisByLot[selectedLotId] : null
  const refSynth = selectedLotId ? refSynthByLot[selectedLotId] : null
  const devisHT = refSynth?.totalHTFinal || 0
  const devisTTC = refSynth?.totalTTC || 0
  const acomptePctDevis = Number(refDevis?.acompte_pct) || 30
  const tvaDev = Number(refDevis?.tva_rate) || 20

  const emptyForm = {
    type: 'acompte',
    objet: '',
    numero: '',
    qonto_url: '',
    montant_ht: '',
    tva_pct: tvaDev,
    statut: 'emise',
    // La date d'emission n'est plus un champ : c'est le jour du clic.
    date_emission: today(),
    date_envoi: today(),
    delai_paiement: 30,
    date_echeance: '',
    date_reglement: '',
    bon_commande: '',
    notes: '',
  }

  const [form, setForm] = useState(emptyForm)
  const [lignes, setLignes] = useState([])
  const [saving, setSaving] = useState(false)
  const [lignesPretes, setLignesPretes] = useState(true)
  const [erreur, setErreur] = useState('')
  // Id de la facture creee par un enregistrement qui a ensuite echoue : un
  // second clic doit la mettre a jour, pas en creer une deuxieme.
  const idCree = useRef(null)
  // Rearme a chaque ouverture : une modale rouverte doit pouvoir rederiver.
  const derivationFaite = useRef(false)

  // Réinitialiser à l'ouverture
  useEffect(() => {
    if (!open) return
    derivationFaite.current = false
    // Détermination du lot par défaut :
    //  - édition : le lot de la facture (même archivé)
    //  - création : premier lot non archivé, sinon premier lot, sinon null
    let defaultLot = null
    if (facture?.lot_id) {
      defaultLot = facture.lot_id
    } else if (activeLots.length > 0) {
      defaultLot = activeLots[0].id
    } else if (lots.length > 0) {
      defaultLot = lots[0].id
    }
    setSelectedLotId(defaultLot)

    if (facture) {
      // Les null de la base deviennent des chaines vides : sans ça, un champ
      // controle recevait value={null}, que React refuse (« value prop on
      // input should not be null »), puis repassait non controle a la saisie.
      const sansNull = Object.fromEntries(
        Object.entries(facture).map(([k, v]) => [k, v === null ? '' : v]),
      )
      setForm({ ...emptyForm, ...sansNull })
      setLignes([])
      // Tant que les lignes ne sont pas revenues, `lignes` vaut [] : les
      // ecrire effacerait celles de la facture pour un enregistrement qui ne
      // voulait changer qu'une date. Le drapeau dit si elles sont connues.
      setLignesPretes(false)
      setErreur('')
      chargerLignes(facture.id)
        .then((l) => {
          setLignes(l)
          setLignesPretes(true)
        })
        .catch((e) => {
          console.error('[chargerLignes]', e)
          setErreur(
            "Les lignes de cette facture n'ont pas pu être lues. Enregistrer ne les touchera pas.",
          )
        })
    } else {
      // devisHT dérive de selectedLotId, que CE rendu n'a pas encore : au
      // premier passage il vaut 0 et le montant restait a zero. On repart du
      // lot qu'on vient de choisir.
      const dHT = defaultLot ? refSynthByLot[defaultLot]?.totalHTFinal || 0 : 0
      const acpt = Number(refDevisByLot[defaultLot]?.acompte_pct) || 30
      const initHT = dHT > 0 ? montantDepuisPct(pctDepart('acompte', acpt), dHT) : ''
      setForm({
        ...emptyForm,
        objet: objetFacture(project, project?.bon_commande),
        montant_ht: initHT,
        tva_pct: Number(refDevisByLot[defaultLot]?.tva_rate) || 20,
        bon_commande: project?.bon_commande || '',
      })
      setLignes([])
      setLignesPretes(true)
      setErreur('')
      idCree.current = null
    }
  }, [open, facture]) // eslint-disable-line react-hooks/exhaustive-deps

  // Changement de lot en cours d'édition → réinitialiser % / HT / TVA si création
  function handleLotChange(newLotId) {
    setSelectedLotId(newLotId)
    if (facture) return // édition : on ne touche pas aux montants
    const newRefDevis = refDevisByLot[newLotId]
    const newRefSynth = refSynthByLot[newLotId]
    const newHT = newRefSynth?.totalHTFinal || 0
    const newAcpt = Number(newRefDevis?.acompte_pct) || 30
    const newTva = Number(newRefDevis?.tva_rate) || 20
    setForm((f) => ({
      ...f,
      tva_pct: newTva,
      // Un solde se calcule en euros exacts sur le nouveau lot, jamais par
      // un pourcentage de depart : sur un lot deja solde, pctDepart
      // proposait 1 120 € la ou il reste 0 €.
      montant_ht: montantProposeLot(form.type, newHT, newAcpt, newLotId),
    }))
  }

  /**
   * Le montant a proposer sur un lot donne : le reste en euros pour un
   * solde, un pourcentage de depart pour le reste.
   */
  function montantProposeLot(type, totalLot, acompteLot, lotId) {
    if (!(totalLot > 0)) return ''
    if (type === 'solde') {
      const autres = (factures || []).filter(
        (f) => f.id !== facture?.id && (f.lot_id || null) === (lotId || null),
      )
      return montantSolde(autres, totalLot)
    }
    return montantDepuisPct(pctDepart(type, acompteLot), totalLot) ?? ''
  }

  function handleTypeChange(newType) {
    if (!(devisHT > 0)) {
      setForm((f) => ({ ...f, type: newType }))
      return
    }
    // Le solde propose ce qui reste du lot, en euros exacts. Les factures des
    // AUTRES lots ne s'en melent pas.
    const propose =
      newType === 'solde'
        ? montantSolde(autresDuLot, devisHT)
        : newType === 'globale'
          ? devisHT
          : montantDepuisPct(pctDepart(newType, acomptePctDevis), devisHT)
    setForm((f) => ({ ...f, type: newType, montant_ht: propose ?? '' }))
  }


  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const montantHT = Number(form.montant_ht) || 0
  const montantTTC = montantHT * (1 + Number(form.tva_pct) / 100)

  // Le reste a repartir compte les autres factures du lot PLUS celle qu'on
  // est en train d'ecrire : c'est le total que Hugo doit voir pendant qu'il
  // saisit, pas celui d'avant sa saisie.
  const autresDuLot = (factures || []).filter(
    (f) => f.lot_id === selectedLotId && f.id !== facture?.id,
  )
  const courante = { montant_ht: montantHT, statut: form.statut }
  const plan = resteARepartir([...autresDuLot, courante], devisHT)
  // Un lot deja au-dessus de 100 % sans cette facture garde ses modales
  // utilisables : on l'avertit, on ne lui ferme pas l'enregistrement.
  const bloque = blocageDepassement(autresDuLot, courante, devisHT)

  // Les lignes d'un devis, telles que ProjetLayout les a deja chargees : la
  // derivation part donc exactement des lignes qui ont produit la synthese.
  const devisData =
    refDevis && devisCatsByDevis?.[refDevis.id]
      ? {
          categories: devisCatsByDevis[refDevis.id],
          lines: devisLinesByDevis?.[refDevis.id] || [],
          devis: refDevis,
        }
      : null

  // Une globale se mesure au devis fige, un acompte au montant qu'il annonce.
  // Sans cette seconde mesure, changer le pourcentage apres avoir pose la
  // ligne laissait la facture et sa ligne sur deux montants differents, sans
  // rien a l'ecran.
  const base = baseEgalite({ type: form.type, montant_ht: montantHT }, refSynth)
  const ecart = base === null ? 0 : ecartLignes(lignes, base)
  // Bloquer la copie vers Qonto sans bloquer l'emission laissait le
  // garde-fou a mi-chemin : on pouvait marquer emise une facture dont les
  // lignes se contredisent.
  // Le statut qu'avait la facture a l'ouverture : une facture deja emise
  // n'est pas en train d'etre emise, donc son enregistrement ne se bloque pas.
  const emissionRefusee = emissionBloquee(form.statut, lignes, base, facture?.statut)

  /**
   * Derive les lignes du devis a l'ouverture, et SEULEMENT quand la facture
   * n'en a aucune. Jamais par-dessus des lignes existantes : c'est le seul
   * garde-fou contre la perte d'une correction faite a la main. Pour
   * re-deriver expres, le bouton « Reprendre le devis » est toujours la,
   * avec sa confirmation.
   *
   * Cet effet vit ici et non dans LignesFacture : les effets d'un enfant
   * s'executent AVANT ceux de son parent, donc le `setLignes([])` de
   * l'ouverture effaçait ce que l'enfant venait de poser.
   */
  useEffect(() => {
    if (!open || !lignesPretes || derivationFaite.current || lignes.length > 0) return
    const l = deriverLignes(
      { type: form.type, montant_ht: montantHT, tva_pct: Number(form.tva_pct) || 20 },
      devisData,
      refSynth,
      refDevis ? refDevisClient(selectedLot, refDevis, project) : '',
      // Pas de `?? 0` : sans base de calcul le pourcentage n'existe pas, et
      // le titre de la ligne doit l'omettre plutot qu'affirmer « 0 % ».
      pctDepuisMontant(form.montant_ht, devisHT),
    )
    if (!l) return
    derivationFaite.current = true
    setLignes(l)
    // Le ref garantit l'unicite : cette liste n'est la que pour qu'eslint
    // voie ce dont l'effet depend vraiment.
  }, [open, lignesPretes, lignes.length, form.type, form.montant_ht, devisData]) // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Saisir le bon de commande complete l'objet, qui est ce que le client
   * lit. `objetSuitBonCommande` ne touche pas a un objet ecrit a la main.
   */
  function handleBonCommande(e) {
    const bc = e.target.value
    setForm((f) => ({
      ...f,
      bon_commande: bc,
      objet: objetSuitBonCommande(f.objet, project, f.bon_commande, bc),
    }))
  }

  async function handleSave() {
    setSaving(true)
    setErreur('')
    try {
      // devis_id déduit du refDevis du lot sélectionné (null si aucun devis)
      const devisIdForLot = selectedLotId ? refDevisByLot[selectedLotId]?.id || null : null
      const payload = {
        project_id: projectId,
        lot_id: selectedLotId || null,
        devis_id: devisIdForLot,
        type: form.type,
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
      await onSave(
        payload,
        facture?.id || idCree.current,
        lignesPretes ? lignes : null,
        (nouvelId) => {
          idCree.current = nouvelId
        },
      )

      // La facture D'ABORD : c'est elle qu'on vient enregistrer. Si son
      // enregistrement echoue, on ne veut pas que le projet porte deja le
      // nouveau bon de commande d'une facture qui n'existe pas.
      //
      // Le projet ne bouge ensuite que si la base le permet, et on le dit
      // quand elle refuse : PostgREST rend zero ligne sans erreur dans ce cas.
      const message = messageBonCommande(
        await ecrireBonCommandeProjet(
          supabase,
          projectId,
          form.bon_commande,
          facture?.bon_commande,
          project?.bon_commande,
        ),
      )
      if (message) notify.warn(message)
    } catch (e) {
      // Sans ce catch, un echec laissait la modale ouverte et muette, et un
      // second clic sur une creation refaisait une facture : l'insert, lui,
      // avait reussi.
      console.error('[facture:enregistrer]', e)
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
        className="w-full max-w-3xl rounded-xl shadow-2xl flex flex-col max-h-[90vh]"
        style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid var(--brd)' }}
        >
          <div className="min-w-0">
            <h2 className="font-semibold text-sm" style={{ color: 'var(--txt)' }}>
              {emission
                ? 'Émettre la facture'
                : facture
                  ? 'Modifier la facture'
                  : 'Nouvelle facture'}
            </h2>
            {devisHT > 0 && (
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--txt-3)' }}>
                Devis de référence{selectedLot ? ` (${selectedLot.title})` : ''} :{' '}
                <span className="font-medium" style={{ color: 'var(--txt-2)' }}>
                  {fmtEur(devisHT)} HT
                </span>{' '}
                · <span style={{ color: 'var(--txt-2)' }}>{fmtEur(devisTTC)} TTC</span>
              </p>
            )}
            {!devisHT && selectedLot && (
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--amber)' }}>
                Aucun devis de référence pour « {selectedLot.title} », saisie libre
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0"
            style={{ color: 'var(--txt-3)' }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elev)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = '')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">
          {/* ── Sélecteur de LOT (toujours visible : permet « Hors lot ») ──── */}
          <label className="block">
            <span
              className="text-[11px] font-medium inline-flex items-center gap-1"
              style={{ color: 'var(--txt-3)' }}
            >
              <Package className="w-3 h-3" />
              Lot
            </span>
            <select
              value={selectedLotId || ''}
              onChange={(e) => handleLotChange(e.target.value || null)}
              className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
              style={{
                background: 'var(--bg-elev)',
                border: '1px solid var(--brd)',
                color: 'var(--txt)',
              }}
            >
              {/* Option « Hors lot » — facture sans contrat signé (acompte initial, à-valoir, ...) */}
              <option value="">Hors lot</option>
              {/* Lots actifs */}
              {activeLots.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
              {/* Lots archivés (seulement si édition d'une facture archivée) */}
              {facture?.lot_id &&
                lots
                  .filter((l) => l.archived && l.id === facture.lot_id)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title} (archivé)
                    </option>
                  ))}
            </select>
          </label>

          <ChampsFacture
            form={form}
            onChange={set}
            onBonCommande={handleBonCommande}
            montantTTC={montantTTC}
            champType={
              <label className="block">
                <span className="text-[11px] font-medium" style={{ color: 'var(--txt-3)' }}>
                  Type *
                </span>
                <select
                  value={form.type}
                  onChange={(e) => handleTypeChange(e.target.value)}
                  className="mt-1 w-full rounded-lg px-3 py-2 text-sm outline-none"
                  style={{
                    background: 'var(--bg-elev)',
                    border: '1px solid var(--brd)',
                    color: 'var(--txt)',
                  }}
                >
                  {TYPES.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            }
            blocMontant={
              <MontantFacture
                montantHT={form.montant_ht}
                devisHT={devisHT}
                factures={autresDuLot}
                acomptePct={acomptePctDevis}
                onChange={(v) => set('montant_ht', v)}
              />
            }
            blocQonto={facture ? <BlocQonto form={form} onChange={set} /> : null}
          >
            <LignesFacture
              lignes={lignes}
              onChange={setLignes}
              facture={{
                type: form.type,
                montant_ht: montantHT,
                tva_pct: Number(form.tva_pct) || 20,
              }}
              devisData={devisData}
              synthese={refSynth}
              // refDevisClient retombe toujours sur une reference calculee :
              // sans ce garde-fou, un acompte sur un lot sans devis annoncait
              // au client « Sur devis DE2612XXX-V01 », qui n'existe pas.
              refDevis={refDevis ? refDevisClient(selectedLot, refDevis, project) : ''}
              pct={pctDepuisMontant(form.montant_ht, devisHT) ?? 0}
              // Derive a l'ouverture quand la facture n'a aucune ligne, et
              // seulement alors. Tant que les lignes ne sont pas revenues de
              // la base, `lignesPretes` est faux : deriver la-dessus
              // effacerait celles d'une facture qu'on ouvre pour corriger une
              // date.
              replieParDefaut
            />

            <CopieQonto
              lignes={lignes}
              ecart={ecart}
              reference={
                libelleBase({ type: form.type }, refSynth) === 'au devis' ? 'le devis' : 'la facture'
              }
              entete={{
                objet: form.objet || '',
                bon_commande: form.bon_commande || '',
                delai_paiement: form.delai_paiement,
                // Meme calcul qu'a l'enregistrement : l'echeance saisie, sinon
                // celle qu'on deduit de la date d'envoi et du delai.
                date_echeance: echeanceFacture(form) || '',
              }}
            />
          </ChampsFacture>
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-4"
          style={{ borderTop: '1px solid var(--brd)' }}
        >
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm transition-colors"
            style={{ background: 'var(--bg-elev)', color: 'var(--txt-2)' }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--bg-elev)')}
          >
            Annuler
          </button>
          {erreur && (
            <p className="text-xs mr-auto" style={{ color: 'var(--red)' }}>
              {erreur}
            </p>
          )}
          {!erreur && emissionRefusee && (
            <p className="text-xs mr-auto" style={{ color: 'var(--red)' }}>
              Les lignes ne tombent pas juste : cette facture ne peut pas passer en «{' '}
              {form.statut === 'reglee' ? 'Réglée' : 'Émise'} ».
            </p>
          )}
          {!erreur && !emissionRefusee && plan.depasse && (
            <p className="text-xs mr-auto" style={{ color: 'var(--red)' }}>
              Les factures de ce lot totaliseraient {plan.pctTotal} % du devis.
              {!bloque && ' Celle-ci n\u2019y change rien.'}
            </p>
          )}
          <button
            onClick={handleSave}
            disabled={saving || !montantFactureValide(form.montant_ht) || bloque || emissionRefusee}
            className="px-4 py-2 rounded-lg text-sm font-medium text-white transition-opacity disabled:opacity-50"
            style={{ background: 'var(--blue-solid)' }}
          >
            {saving
              ? 'Enregistrement…'
              : emission
                ? 'Émettre la facture'
                : facture
                  ? 'Enregistrer'
                  : 'Créer la facture'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Mini-jauge "reste à facturer" par lot ──────────────────────────────────
