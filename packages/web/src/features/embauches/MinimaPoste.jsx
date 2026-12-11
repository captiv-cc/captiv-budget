// ════════════════════════════════════════════════════════════════════════════
// MinimaPoste — les minima publiés pour le poste, proposés d'un clic
// ════════════════════════════════════════════════════════════════════════════
//
// Movinmotion propose les minima du poste au moment où on le choisit ; la
// première version se contentait d'alerter après coup, et seulement si le
// type d'œuvre était déjà renseigné. On montre maintenant tout ce que la
// grille publie, et un clic renseigne le taux.
//
// Le type d'œuvre n'est plus un champ de la fiche (03/12) : le dire une fois
// pour voir le minimum correspondant, alors que les trois sont affichés côte
// à côte, était un clic pour rien. Du coup l'alerte ne compare plus à UN
// plancher mais aux trois : sous le plus bas elle est rouge, entre deux elle
// nomme ce qui n'est pas couvert.
//
// Deux grilles, deux formes :
//   · 2642 : `minimas_convention`, un montant par type d'œuvre (fiction,
//     flux, hors fiction et flux), par unité, avec variante « spécialisé ».
//   · 3252 : `minimas_etsce`, un seul taux horaire CDDU, ramené à l'unité
//     choisie (heures supplémentaires comprises au-delà du seuil).
//
// Sans grille pour la convention du dossier, on n'affiche rien : un plancher
// emprunté à l'autre convention serait un chiffre faux.
// ════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check } from 'lucide-react'
import {
  TYPES_OEUVRE,
  UNITES_TAUX,
  conventionKey,
  minimumPourUnite,
  round2,
} from '../../lib/embauches'
import { fetchMinimasPoste } from '../../lib/embauchesData'
import { fmtEur } from '../../lib/cotisations'

function Puce({ actif, titre, montant, sous, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="px-2.5 py-1.5 rounded-lg text-left"
      style={{
        background: actif ? 'var(--blue-bg)' : 'var(--bg-elev)',
        border: `1px solid ${actif ? 'var(--blue)' : 'var(--brd)'}`,
      }}
    >
      <span
        className="block text-[10px] leading-tight"
        style={{ color: actif ? 'var(--blue)' : 'var(--txt-3)' }}
      >
        {titre}
      </span>
      <span
        className="block text-xs font-semibold tabular-nums leading-tight"
        style={{ color: 'var(--txt)' }}
      >
        {fmtEur(montant)}
      </span>
      {sous && (
        <span className="block text-[10px] leading-tight" style={{ color: 'var(--txt-3)' }}>
          {sous}
        </span>
      )}
    </button>
  )
}

export default function MinimaPoste({ poste, convention, unite, taux, params, onPick }) {
  const cle = conventionKey(convention)
  const [grille, setGrille] = useState(null)
  const [chargement, setChargement] = useState(false)

  useEffect(() => {
    if (!poste) {
      setGrille(null)
      return undefined
    }
    let annule = false
    setChargement(true)
    fetchMinimasPoste(cle, poste).then((g) => {
      if (annule) return
      setGrille(g)
      setChargement(false)
    })
    return () => {
      annule = true
    }
  }, [cle, poste])

  const uniteLabel = UNITES_TAUX.find((u) => u.key === unite)?.label || unite

  // Une proposition par type d'œuvre et par variante, pour l'unité choisie.
  const propositions = useMemo(() => {
    if (!grille) return []

    if (cle === '3252') {
      const th = grille.tauxHoraire
      if (th == null) return []
      const montant = unite === 'heure' ? th : minimumPourUnite(th, unite, params)
      if (montant == null) return []
      return [
        {
          id: '3252',
          titre: uniteLabel,
          montant,
          sous: `taux horaire CDDU ${fmtEur(th)}`,
          typeOeuvre: null,
        },
      ]
    }

    // La 2642 ne publie pas de taux horaire : on le déduit du jour de 7 h,
    // comme le fait Hugo à la main. Diviser le jour de 8 h donnerait un
    // plancher plus bas que le plancher réel.
    const brutes = grille.lignes.filter((l) => l.unite === unite)
    const deduitHoraire = unite === 'heure' && brutes.length === 0
    const pourUnite = deduitHoraire
      ? grille.lignes
          .filter((l) => l.unite === 'jour_7h')
          .map((l) => ({ ...l, unite: 'heure', montant: round2(l.montant / 7) }))
      : brutes
    const ordre = TYPES_OEUVRE.map((t) => t.key)
    return pourUnite
      .slice()
      .sort(
        (a, b) =>
          ordre.indexOf(a.typeOeuvre) - ordre.indexOf(b.typeOeuvre) ||
          Number(a.specialise) - Number(b.specialise),
      )
      .map((l) => ({
        deduit: deduitHoraire,
        id: `${l.typeOeuvre}-${l.specialise}`,
        titre: TYPES_OEUVRE.find((t) => t.key === l.typeOeuvre)?.label || 'Autre',
        montant: l.montant,
        sous: l.specialise ? 'spécialisé' : null,
        typeOeuvre: l.typeOeuvre,
        specialise: l.specialise,
      }))
  }, [grille, cle, unite, params, uniteLabel])

  // On raisonne sur les minima non spécialisés : la variante « spécialisé »
  // ne s'impose qu'aux postes concernés, l'opposer à tout le monde ferait
  // une alerte fausse.
  const paliers = useMemo(() => {
    const sansVariante = propositions.filter((p) => !p.specialise)
    const pool = sansVariante.length ? sansVariante : propositions
    if (pool.length === 0) return null
    const trie = [...pool].sort((a, b) => a.montant - b.montant)
    return { plancher: trie[0], plafond: trie[trie.length - 1], tous: trie }
  }, [propositions])

  if (!poste || chargement) return null

  if (propositions.length === 0) {
    if (!grille) return null
    return (
      <p className="text-[11px] mt-1.5" style={{ color: 'var(--txt-3)' }}>
        La grille ne publie pas de montant pour ce poste en {uniteLabel.toLowerCase()}.
      </p>
    )
  }

  const saisi = Number(taux)
  // Ce que le taux saisi ne couvre pas. Vide = il tient toute la grille.
  const decouverts = saisi > 0 && paliers ? paliers.tous.filter((p) => saisi < p.montant) : []
  const sousTout = paliers && saisi > 0 && saisi < paliers.plancher.montant
  const alerte = sousTout ? 'var(--red)' : decouverts.length ? 'var(--amber)' : null

  return (
    <div className="mt-2">
      <p className="text-[10px] mb-1.5" style={{ color: 'var(--txt-3)' }}>
        Minima de la grille pour ce poste, en {uniteLabel.toLowerCase()}
        {propositions[0]?.deduit ? ', déduits du jour de 7 h' : ''}. Un clic
        renseigne le taux.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {propositions.map((p) => (
          <Puce
            key={p.id}
            // Surligne le montant retenu : sans type d'œuvre à comparer,
            // c'est le taux saisi qui dit quelle pastille a servi.
            actif={saisi > 0 && Math.abs(p.montant - saisi) < 0.005}
            titre={p.titre}
            montant={p.montant}
            sous={p.sous}
            onClick={() => onPick?.({ montant: p.montant })}
          />
        ))}
      </div>

      {saisi > 0 && paliers && (
        <p
          className="flex items-center gap-1.5 text-[11px] mt-1.5"
          style={{ color: alerte || 'var(--txt-3)' }}
        >
          {alerte ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--green)' }} />
          )}
          {sousTout
            ? `Le taux saisi est sous tous les minima de la grille, le plus bas étant ${fmtEur(paliers.plancher.montant)}.`
            : decouverts.length
              ? `Sous le minimum ${decouverts.map((p) => `${p.titre.toLowerCase()} (${fmtEur(p.montant)})`).join(', ')}.`
              : paliers.tous.length > 1
                ? 'Le taux saisi tient tous les minima de la grille.'
                : 'Le taux saisi tient le minimum conventionnel.'}
        </p>
      )}
    </div>
  )
}
