/**
 * LignesFacture — l'editeur de lignes d'une facture.
 *
 * Composant controle : le parent detient les lignes et les enregistre. C'est
 * ce qui permet d'editer les lignes d'une facture qui n'existe pas encore en
 * base, a la creation, sans avoir d'identifiant a leur attacher.
 *
 * Deux formes de derivation, selon le type de la facture :
 *   - globale : le detail par bloc du devis fige, dont la somme tombe sur le
 *     total du devis, et un bandeau le signale quand ce n'est plus le cas.
 *   - acompte, acompte intermediaire, solde : une seule ligne, dont le
 *     montant est celui de la facture. Pas de bandeau : la somme des lignes
 *     n'a aucune raison d'egaler le devis.
 */
import { useState, useRef, useLayoutEffect } from 'react'
import { Plus, Trash2, Wand2, ChevronRight } from 'lucide-react'
import EtatVide from '../../components/ui/EtatVide'
import { fmtEur } from '../../lib/cotisations'
import {
  ecartLignes,
  exigeEgaliteDevis,
  baseEgalite,
  libelleBase,
  deriverLignes,
} from '../../lib/factureLignes'
import { titreTropLong, TITRE_MAX } from '../../lib/qontoFormat'

const CHAMP = {
  background: 'var(--bg-elev)',
  border: '1px solid var(--brd)',
  color: 'var(--txt)',
}

/**
 * Description qui epouse son contenu.
 *
 * `rows` compte les retours a la ligne, pas les lignes repliees par la
 * largeur : un bloc « Moyens techniques » de cinq postes aux libelles longs
 * tenait sur cinq rows mais en occupait dix a l'ecran, donc un ascenseur
 * dans une zone de deux lignes. On mesure le contenu rendu.
 */
function ChampDescription({ valeur, onChange, lectureSeule }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(220, el.scrollHeight)}px`
  }, [valeur])
  return (
    <textarea
      ref={ref}
      value={valeur || ''}
      onChange={onChange}
      disabled={lectureSeule}
      rows={1}
      className="w-full rounded-lg px-2 py-1.5 text-xs outline-none resize-y overflow-y-auto"
      style={CHAMP}
    />
  )
}

const LIGNE_VIDE = {
  titre: '',
  description: '',
  quantite: 1,
  unite: 'F',
  prix_ht: 0,
  tva_pct: 20,
}

function Entete({ children, className = '' }) {
  return (
    <th
      className={`text-left text-[10px] font-bold uppercase tracking-wider px-2 py-1 ${className}`}
      style={{ color: 'var(--txt-3)' }}
    >
      {children}
    </th>
  )
}

export default function LignesFacture({
  lignes = [],
  onChange,
  facture,
  devisData = null,
  synthese = null,
  refDevis = '',
  pct = 0,
  lectureSeule = false,
  replieParDefaut = false,
}) {
  const [confirmeRemplacement, setConfirmeRemplacement] = useState(false)
  const [replie, setReplie] = useState(replieParDefaut)

  const type = facture?.type || 'globale'
  const estGlobale = exigeEgaliteDevis(type)
  const peutDeriver = estGlobale ? Boolean(devisData && synthese) : Boolean(facture)

  // La quantite compte : c'est elle que Qonto multipliera par le prix.
  const totalLignes = lignes.reduce(
    (s, l) => s + (l.quantite === null || l.quantite === undefined ? 1 : Number(l.quantite) || 0) * (Number(l.prix_ht) || 0),
    0,
  )
  // Une globale se mesure au devis fige, un acompte au montant qu'il annonce.
  const base = baseEgalite(facture, synthese)
  const ecart = base === null ? 0 : ecartLignes(lignes, base)

  /**
   * Un ecart force le depliage : le remede est ici.
   *
   * Replie, le bloc masque « Reprendre le devis ». Si l'ecart bloque
   * l'emission, par exemple apres un changement de type qui laisse une
   * ligne d'acompte sur une facture devenue globale, l'ecran refusait
   * d'enregistrer sans offrir aucun bouton visible pour s'en sortir.
   * L'utilisateur garde la main : il peut replier ensuite.
   */
  const replieEffectif = replie && ecart === 0
  // Suit le devis reellement present, et non le seul type : une globale hors
  // projet n'a pas de devis a nommer.
  const reference = libelleBase(facture, synthese)

  function deriver() {
    const l = deriverLignes(facture, devisData, synthese, refDevis, pct)
    if (l) onChange(l)
    setConfirmeRemplacement(false)
  }

  function majLigne(i, champ, valeur) {
    onChange(lignes.map((l, j) => (j === i ? { ...l, [champ]: valeur } : l)))
  }

  const libelleDerivation = estGlobale ? 'Reprendre le devis' : "Poser la ligne d'acompte"


  return (
    <div
      className="rounded-xl"
      style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd-sub)' }}
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2 flex-wrap">
        <button
          type="button"
          onClick={() => setReplie((v) => !v)}
          className="flex items-center gap-2 text-left"
          style={{ minHeight: 44 }}
          title={replieEffectif ? 'Déplier les lignes pour les corriger' : 'Replier les lignes'}
        >
          <ChevronRight
            className="w-3.5 h-3.5 transition-transform"
            style={{ color: 'var(--txt-3)', transform: replieEffectif ? '' : 'rotate(90deg)' }}
          />
          <span
            className="text-[11px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--txt-3)' }}
          >
            Lignes de la facture
          </span>
          {replieEffectif && lignes.length > 0 ? (
            <span className="text-[11px] normal-case font-normal" style={{ color: 'var(--txt-2)' }}>
              {lignes.length} ligne{lignes.length > 1 ? 's' : ''}
              {estGlobale && reference === 'au devis' ? ' reprises du devis' : ''}
            </span>
          ) : null}
        </button>
        {!replieEffectif && !lectureSeule && peutDeriver && (
          <div className="flex items-center gap-2">
            {confirmeRemplacement ? (
              <>
                <span className="text-[11px]" style={{ color: 'var(--txt-2)' }}>
                  Remplacer {lignes.length} ligne{lignes.length > 1 ? 's' : ''} ?
                </span>
                <button
                  type="button"
                  onClick={deriver}
                  className="text-[11px] font-semibold rounded-lg px-3 min-h-[44px] sm:min-h-0 sm:py-1.5"
                  style={{ background: 'var(--red-bg)', color: 'var(--red)' }}
                >
                  Remplacer
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmeRemplacement(false)}
                  className="text-[11px] rounded-lg px-3 min-h-[44px] sm:min-h-0 sm:py-1.5"
                  style={{ color: 'var(--txt-3)' }}
                >
                  Annuler
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => (lignes.length ? setConfirmeRemplacement(true) : deriver())}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold rounded-lg px-3 min-h-[44px] sm:min-h-0 sm:py-1.5"
                style={{ background: 'var(--blue-bg)', color: 'var(--blue)' }}
              >
                <Wand2 className="w-3 h-3" />
                {libelleDerivation}
              </button>
            )}
          </div>
        )}
      </div>

      {ecart !== 0 && (
        <div
          className="mx-4 mb-2 rounded-lg px-3 py-2 text-xs"
          style={{ background: 'var(--red-bg)', color: 'var(--red)' }}
        >
          Les lignes totalisent {fmtEur(Math.abs(ecart))} de{' '}
          {ecart < 0 ? 'moins' : 'plus'} que {reference === 'au devis' ? 'le devis' : 'la facture'}
          .{' '}
          {"La copie vers Qonto reste bloquée tant que l'écart dure."}
        </div>
      )}

      {replieEffectif ? null : lignes.length === 0 ? (
        <EtatVide>
          {peutDeriver
            ? `Aucune ligne. « ${libelleDerivation} » les pose depuis le devis.`
            : 'Aucune ligne, et aucun devis de référence. Ajoutez-les à la main.'}
        </EtatVide>
      ) : (
        <div className="px-2 pb-1 overflow-x-auto">
          <table className="w-full" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <Entete>Titre</Entete>
                <Entete>Description</Entete>
                <Entete className="w-20">Qté</Entete>
                <Entete className="w-16">Unité</Entete>
                <Entete className="w-28">Prix HT</Entete>
                <Entete className="w-20">TVA</Entete>
                <Entete className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lignes.map((l, i) => {
                const trop = titreTropLong(l.titre)
                return (
                  <tr key={i}>
                    <td className="px-2 py-1 align-top">
                      <input
                        type="text"
                        value={l.titre || ''}
                        onChange={(e) => majLigne(i, 'titre', e.target.value)}
                        disabled={lectureSeule}
                        className="w-full rounded-lg px-2 text-xs outline-none min-h-[44px] sm:min-h-0 sm:py-1.5"
                        style={{
                          ...CHAMP,
                          borderColor: trop ? 'var(--red)' : 'var(--brd)',
                        }}
                      />
                      <span
                        className="text-[10px]"
                        style={{ color: trop ? 'var(--red)' : 'var(--txt-3)' }}
                      >
                        {[...String(l.titre || '')].length}/{TITRE_MAX}
                      </span>
                    </td>
                    <td className="px-2 py-1 align-top">
                      <ChampDescription
                        valeur={l.description}
                        onChange={(e) => majLigne(i, 'description', e.target.value)}
                        lectureSeule={lectureSeule}
                      />
                    </td>
                    <td className="px-2 py-1 align-top">
                      <input
                        type="number"
                        step="0.001"
                        value={l.quantite ?? 1}
                        onChange={(e) => majLigne(i, 'quantite', e.target.value)}
                        disabled={lectureSeule}
                        className="w-full rounded-lg px-2 text-xs outline-none min-h-[44px] sm:min-h-0 sm:py-1.5"
                        style={CHAMP}
                      />
                    </td>
                    <td className="px-2 py-1 align-top">
                      <input
                        type="text"
                        value={l.unite || ''}
                        onChange={(e) => majLigne(i, 'unite', e.target.value)}
                        disabled={lectureSeule}
                        className="w-full rounded-lg px-2 text-xs outline-none min-h-[44px] sm:min-h-0 sm:py-1.5"
                        style={CHAMP}
                      />
                    </td>
                    <td className="px-2 py-1 align-top">
                      <input
                        type="number"
                        step="0.01"
                        value={l.prix_ht ?? 0}
                        onChange={(e) => majLigne(i, 'prix_ht', e.target.value)}
                        disabled={lectureSeule}
                        className="w-full rounded-lg px-2 text-xs outline-none text-right min-h-[44px] sm:min-h-0 sm:py-1.5"
                        style={CHAMP}
                      />
                    </td>
                    <td className="px-2 py-1 align-top">
                      <input
                        type="number"
                        step="0.1"
                        value={l.tva_pct ?? 20}
                        onChange={(e) => majLigne(i, 'tva_pct', e.target.value)}
                        disabled={lectureSeule}
                        className="w-full rounded-lg px-2 text-xs outline-none text-right min-h-[44px] sm:min-h-0 sm:py-1.5"
                        style={CHAMP}
                      />
                    </td>
                    <td className="px-2 py-1 align-top">
                      {!lectureSeule && (
                        <button
                          type="button"
                          onClick={() => onChange(lignes.filter((_, j) => j !== i))}
                          aria-label="Supprimer la ligne"
                          className="rounded-lg p-2 min-h-[44px] sm:min-h-0"
                          style={{ color: 'var(--txt-3)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 px-4 py-2 flex-wrap">
        {!lectureSeule ? (
          <button
            type="button"
            onClick={() => onChange([...lignes, { ...LIGNE_VIDE }])}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold rounded-lg px-3 min-h-[44px] sm:min-h-0 sm:py-1.5"
            style={{ color: 'var(--txt-2)' }}
          >
            <Plus className="w-3 h-3" />
            Ajouter une ligne
          </button>
        ) : (
          <span />
        )}
        <p className="text-xs" style={{ color: 'var(--txt-2)' }}>
          Total des lignes <strong style={{ color: 'var(--txt)' }}>{fmtEur(totalLignes)}</strong>
          {base === null ? '' : ` sur ${fmtEur(base)} ${reference}`}
        </p>
      </div>
    </div>
  )
}
