/**
 * CopieQonto — les champs d'une facture, prets a coller dans Qonto.
 *
 * Le Desk n'emet pas la facture et n'appelle pas Qonto : la liaison est un
 * chantier separe. Ici, un bouton par champ, ranges dans l'ordre ou Qonto
 * les demande, pour que Hugo ne retape rien et ne convertisse ni virgule ni
 * pourcentage.
 *
 * Champ par champ et non en bloc, parce que Qonto saisit une facture ligne a
 * ligne dans son interface : un bloc colle n'aurait nulle part ou aller.
 *
 * Un ecart entre les lignes et ce qu'elles doivent egaler (le devis fige
 * pour une globale, le montant annonce pour un acompte) bloque la copie des
 * LIGNES. Un titre trop long ne bloque que son propre champ : le reste de la
 * ligne est juste, et Qonto refuserait le titre seul.
 *
 * L'objet, lui, n'est jamais bloque : il ne depend pas des montants, et le
 * saisir dans Qonto est le premier geste, avant meme d'ouvrir les lignes.
 */
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { fmtEur } from '../../lib/cotisations'
import { champsQonto, champsEnteteQonto, titreTropLong, TITRE_MAX } from '../../lib/qontoFormat'

// Dans l'ordre de l'ecran Qonto.
const CHAMPS = [
  { cle: 'titre', label: 'Titre' },
  { cle: 'description', label: 'Description' },
  { cle: 'quantite', label: 'Quantité' },
  { cle: 'prix_ht', label: 'Prix HT' },
  { cle: 'tva', label: 'TVA' },
]

// Une ligne « etiquette, valeur, bouton », partagee par l'en-tete de facture
// et par chaque ligne. Hors du composant : definie a l'interieur, React la
// remonterait a chaque rendu.
function Champ({ label, valeur, contexte = '', inerte = false, copiee = false, onCopier }) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-[11px] w-24 shrink-0 pt-1" style={{ color: 'var(--txt-3)' }}>
        {label}
      </span>
      <span
        className="text-xs flex-1 whitespace-pre-wrap break-words pt-1"
        style={{ color: 'var(--txt)' }}
      >
        {valeur || ' '}
      </span>
      <button
        type="button"
        onClick={onCopier}
        disabled={inerte}
        aria-label={contexte ? `Copier ${label} ${contexte}` : `Copier ${label}`}
        className="rounded-lg p-2 min-h-[44px] sm:min-h-0 shrink-0"
        style={{ color: copiee ? 'var(--green)' : 'var(--txt-3)', opacity: inerte ? 0.4 : 1 }}
      >
        {copiee ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </div>
  )
}

// L'en-tete, dans l'ordre ou Qonto le demande.
const ENTETE = [
  { cle: 'objet', label: 'Objet' },
  { cle: 'bonCommande', label: 'Bon de commande' },
  { cle: 'delai', label: 'Délai (j)' },
  { cle: 'echeance', label: 'Échéance' },
]

export default function CopieQonto({ lignes = [], ecart = 0, reference = 'le devis', entete = null }) {
  const [copie, setCopie] = useState('')
  const bloque = ecart !== 0

  async function copier(id, valeur) {
    try {
      await navigator.clipboard.writeText(valeur)
      setCopie(id)
      setTimeout(() => setCopie((c) => (c === id ? '' : c)), 1200)
    } catch {
      // Presse-papiers refuse (page non securisee, permission) : on ne masque
      // pas l'echec derriere une coche verte.
      setCopie('')
    }
  }

  if (!lignes.length) return null

  const champsEntete = entete ? champsEnteteQonto(entete) : null


  return (
    <div
      className="rounded-xl"
      style={{ background: 'var(--bg-elev)', border: '1px solid var(--brd-sub)' }}
    >
      <div className="px-4 pt-3 pb-2">
        <p
          className="text-[11px] font-bold uppercase tracking-wider"
          style={{ color: 'var(--txt-3)' }}
        >
          À recopier dans Qonto
        </p>
        {bloque && (
          <p className="text-xs mt-1" style={{ color: 'var(--red)' }}>
            Copie bloquée : les lignes totalisent {fmtEur(Math.abs(ecart))} de{' '}
            {ecart < 0 ? 'moins' : 'plus'} que {reference}.
          </p>
        )}
      </div>

      <div className="px-4 pb-3 space-y-3">
        {champsEntete && ENTETE.some(({ cle }) => champsEntete[cle]) && (
          <div className="rounded-lg p-2 space-y-1" style={{ border: '1px solid var(--brd-sub)' }}>
            <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--txt-3)' }}>
              En-tête de la facture
            </p>
            {ENTETE.filter(({ cle }) => champsEntete[cle]).map(({ cle, label }) => (
              <Champ
                key={cle}
                label={label}
                valeur={champsEntete[cle]}
                copiee={copie === `entete-${cle}`}
                onCopier={() => copier(`entete-${cle}`, champsEntete[cle])}
              />
            ))}
          </div>
        )}
        {lignes.map((ligne, i) => {
          const q = champsQonto(ligne)
          const titreLong = titreTropLong(ligne.titre)
          return (
            <div
              key={i}
              className="rounded-lg p-2 space-y-1"
              style={{ border: '1px solid var(--brd-sub)' }}
            >
              <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--txt-3)' }}>
                Ligne {i + 1}
              </p>
              {CHAMPS.map(({ cle, label }) => {
                const id = `${i}-${cle}`
                return (
                  <Champ
                    key={cle}
                    label={label}
                    contexte={`de la ligne ${i + 1}`}
                    valeur={q[cle]}
                    inerte={bloque || (cle === 'titre' && titreLong)}
                    copiee={copie === id}
                    onCopier={() => copier(id, q[cle])}
                  />
                )
              })}
              {titreLong && (
                <p className="text-[11px]" style={{ color: 'var(--red)' }}>
                  Titre à {[...String(ligne.titre || '')].length} caractères, Qonto en accepte{' '}
                  {TITRE_MAX}. Raccourcissez-le pour pouvoir le copier.
                </p>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
