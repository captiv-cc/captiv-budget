/**
 * KpiBar — bandeau récapitulatif principal du Budget Réel.
 * Affiche : Vente HT, Coût prévu→réel, Marge prévue→réelle, ligne avancement
 * (budget engagé, reste à engager/régler) et TVA repliée derrière un bouton.
 *
 * Extrait de BudgetReelTab.jsx — chantier refacto.
 */

import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { fmtEur } from '../../../lib/cotisations'

export default function KpiBar({ global: g, refDevis }) {
  const [tvaOuverte, setTvaOuverte] = useState(false)
  const ecartColor =
    g.ecartCout > 0.01 ? 'var(--red)' : g.ecartCout < -0.01 ? 'var(--green)' : 'var(--txt-3)'
  const margeColor =
    g.margeBrute < 0 ? 'var(--red)' : g.deltaMarge < -0.01 ? 'var(--amber)' : 'var(--green)'
  const pctBrute = (g.pctMargeBrute || 0) * 100
  const ecartPct = g.coutPrevu ? (g.ecartCout / g.coutPrevu) * 100 : 0

  const Block = ({ label, children, flex = 1 }) => (
    <div style={{ flex, minWidth: 0, padding: '0 14px' }}>
      <p
        className="text-[10px] font-semibold uppercase tracking-widest mb-0.5"
        style={{ color: 'var(--txt-3)' }}
      >
        {label}
      </p>
      {children}
    </div>
  )
  const Sep = () => <div style={{ width: 1, alignSelf: 'stretch', background: 'var(--brd)' }} />

  return (
    <div
      className="rounded-xl"
      style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}
    >
      {/* Ligne principale : Vente · Coût · Marge */}
      <div className="flex items-stretch py-3">
        <Block label="Vente HT">
          <p className="font-bold tabular-nums text-base" style={{ color: 'var(--blue)' }}>
            {fmtEur(g.venteHT)}
          </p>
          <p className="text-[10px]" style={{ color: 'var(--txt-3)' }}>
            Devis V{refDevis.version_number}
            {refDevis.status === 'accepte' ? ' · accepté' : ''}
          </p>
        </Block>

        <Sep />

        <Block label="Coût  prévu → réel" flex={1.4}>
          <div className="flex items-baseline gap-1.5">
            <span className="font-semibold tabular-nums text-sm" style={{ color: 'var(--amber)' }}>
              {fmtEur(g.coutPrevu)}
            </span>
            <span style={{ color: 'var(--txt-3)', fontSize: 11 }}>→</span>
            <span
              className="font-bold tabular-nums text-base"
              style={{ color: g.ecartCout > 0.01 ? 'var(--red)' : 'var(--green)' }}
            >
              {fmtEur(g.coutReelProjete)}
            </span>
          </div>
          <p className="text-[10px]" style={{ color: ecartColor }}>
            {g.ecartCout > 0 ? '+' : ''}
            {fmtEur(g.ecartCout)} ({g.ecartCout > 0 ? '+' : ''}
            {ecartPct.toFixed(1)} %){' '}
            {g.ecartCout > 0.01 ? '· dépassement' : g.ecartCout < -0.01 ? '· économie' : '· =prévu'}
          </p>
        </Block>

        <Sep />

        {/* La marge brute, et ses DEUX parts, toujours ensemble.
            L'interne n'est pas un cout : c'est du benefice. L'additionner aux
            couts externes faisait disparaitre 800 € de travail de Hugo dans une
            ligne de depense, et affichait « marge 0 % » sur un bloc qui ne
            porte que son travail. */}
        <Block label="Marge brute  prévue → réelle" flex={1.8}>
          <div className="flex items-baseline gap-1.5">
            <span className="font-semibold tabular-nums text-sm" style={{ color: 'var(--purple)' }}>
              {fmtEur(g.margePrevue)}
            </span>
            <span style={{ color: 'var(--txt-3)', fontSize: 11 }}>→</span>
            <span className="font-bold tabular-nums text-base" style={{ color: margeColor }}>
              {fmtEur(g.margeBrute)}
            </span>
          </div>
          <p className="text-[10px]" style={{ color: 'var(--txt-3)' }}>
            {/* null, et non 0 ou 100. Deux causes, deux phrases : pas de
                vente posee, ou une vente sans aucun cout, qui affichait
                « 100 % » la ou c'est une donnee manquante deguisee en
                victoire. Un lot entierement interne, lui, garde ses 100 %. */}
            <span style={{ color: margeColor }}>
              {g.pctMargeBrute !== null
                ? `${pctBrute.toFixed(1)} % du CA`
                : g.venteHT > 0
                  ? 'aucun coût posé'
                  : 'pas de vente posée'}
            </span>
            {' · dont '}
            <span style={{ color: 'var(--txt-2)' }}>{fmtEur(g.interne)} interne</span>
            {' et '}
            <span style={{ color: 'var(--txt-2)' }}>{fmtEur(g.resteMarge)} structure</span>
          </p>
        </Block>
      </div>

      {/* Ligne secondaire : avancement · cashflow */}
      <div
        className="flex items-center px-4 py-1.5 gap-4 text-[10px]"
        style={{ borderTop: '1px solid var(--brd)', color: 'var(--txt-3)' }}
      >
        <div className="flex items-center gap-2 flex-1">
          <span
            className="uppercase tracking-wide font-semibold"
            style={{ color: 'var(--txt-3)', fontSize: 10 }}
          >
            Budget engagé
          </span>
          <div
            style={{
              flex: 1,
              height: 4,
              borderRadius: 2,
              background: 'var(--bg-elev)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${Math.min(100, g.avancement)}%`,
                height: '100%',
                background:
                  g.avancement > 100.5
                    ? 'var(--red)'
                    : g.avancement >= 99
                      ? 'var(--green)'
                      : g.avancement >= 50
                        ? 'var(--blue-solid)'
                        : 'var(--amber)',
              }}
            />
          </div>
          <span
            className="tabular-nums"
            style={{
              color: g.avancement > 100.5 ? 'var(--red)' : 'var(--txt)',
              fontWeight: 600,
            }}
          >
            {g.avancement.toFixed(0)} %
          </span>
          <span style={{ opacity: 0.7 }}>
            · {g.nbLignesSaisies}/{g.nbLignes} lignes confirmées
          </span>
        </div>
        {/* Le nombre porte le mot qui lui va. « Reste a engager 277,83 € »
            s'affichait sur un lot dont les 16 lignes sur 16 etaient
            confirmees : il ne restait rien a engager, c'etait une economie. */}
        {g.ecartEngage?.type !== 'rien' && (
          <>
            <span>·</span>
            <span>
              {g.ecartEngage?.type === 'economie'
                ? 'Économie '
                : g.ecartEngage?.type === 'depassement'
                  ? 'Dépassement '
                  : 'Reste à engager '}
              <span
                className="tabular-nums font-semibold"
                style={{
                  color:
                    g.ecartEngage?.type === 'depassement'
                      ? 'var(--red)'
                      : g.ecartEngage?.type === 'economie'
                        ? 'var(--green)'
                        : 'var(--amber)',
                }}
              >
                {fmtEur(g.ecartEngage?.montant ?? 0)}
              </span>
            </span>
          </>
        )}
        <span>·</span>
        <span>
          Reste à régler{' '}
          <span
            className="tabular-nums font-semibold"
            style={{ color: g.resteRegler > 0 ? 'var(--amber)' : 'var(--green)' }}
          >
            {fmtEur(g.resteRegler)}
          </span>
        </span>
        {/* Des couts non rattaches sur un projet en cours sont un etat sain,
            pas une alerte : en neutre, jamais en ambre. Masque a zero, pour
            ne pas occuper une place a dire qu'il n'y a rien a dire. */}
        {g.nonRattache > 0 && (
          <>
            <span>·</span>
            <span>
              Non rattaché{' '}
              <span className="tabular-nums font-semibold" style={{ color: 'var(--txt-3)' }}>
                {fmtEur(g.nonRattache)}
              </span>
            </span>
          </>
        )}
      </div>

      {/* La TVA se replie derriere un bouton : la spec compte dix-sept
          nombres avant la premiere ligne et en veut trois. Trois nombres de
          TVA qui n'interessent qu'au moment de la declaration n'ont pas a
          occuper l'en-tete le reste du temps. */}
      <button
        onClick={() => setTvaOuverte((v) => !v)}
        className="flex items-center gap-1 px-4 w-full text-left"
        style={{
          borderTop: '1px solid var(--brd)',
          color: 'var(--txt-3)',
          fontSize: 10,
          background: 'none',
          border: 'none',
          borderTopWidth: 1,
          borderTopStyle: 'solid',
          borderTopColor: 'var(--brd)',
          cursor: 'pointer',
          minHeight: 44,
        }}
      >
        <ChevronRight
          className="w-3 h-3"
          style={{
            transform: tvaOuverte ? 'rotate(90deg)' : 'none',
            transition: 'transform .12s',
          }}
        />
        TVA
      </button>

      {tvaOuverte && (
      <div
        className="flex items-center px-4 py-1.5 gap-4 text-[10px]"
        style={{ borderTop: '1px solid var(--brd)', color: 'var(--txt-3)' }}
      >
        <span
          className="uppercase tracking-wide font-semibold"
          style={{ color: 'var(--txt-3)', fontSize: 10 }}
        >
          TVA
        </span>
        <span>
          Collectée{' '}
          <span className="tabular-nums font-semibold" style={{ color: 'var(--blue)' }}>
            {fmtEur(g.tvaCollectee)}
          </span>
        </span>
        <span>·</span>
        <span>
          Récupérable{' '}
          <span className="tabular-nums font-semibold" style={{ color: 'var(--green)' }}>
            {fmtEur(g.tvaRecuperable)}
          </span>
        </span>
        <span>·</span>
        <span className="ml-auto">
          À reverser{' '}
          <span
            className="tabular-nums font-bold"
            style={{
              color: g.tvaAReverser > 0 ? 'var(--amber)' : 'var(--txt-3)',
              fontSize: 11,
            }}
          >
            {fmtEur(g.tvaAReverser)}
          </span>
        </span>
      </div>
      )}
    </div>
  )
}
