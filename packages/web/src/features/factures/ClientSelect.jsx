/**
 * ClientSelect — choisir un client, ou en creer un sans quitter l'ecran.
 *
 * Une facture hors projet n'a pas de projet pour lui donner son client, donc
 * elle le porte elle-meme (factures.client_id). Et clients, jamais contacts :
 * c'est deja la cible de projects.client_id, et cette table porte
 * raison_sociale, siret, tva_number, address et email, ce que Qonto reclame.
 *
 * Composant controle : il ne detient que l'etat de son propre formulaire de
 * creation.
 */
import { useState, useEffect, useCallback } from 'react'
import { Plus, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { lireToutesLesPages } from '../../lib/pagination'
import { notify } from '../../lib/notify'
import { payloadClient } from './clientNouveau'

const CHAMP = {
  background: 'var(--bg-elev)',
  border: '1px solid var(--brd)',
  color: 'var(--txt)',
}

// 44 px : la hauteur tactile minimale sur telephone.
const HAUTEUR = { minHeight: 44 }

export default function ClientSelect({ value, onChange, lectureSeule = false }) {
  const { org } = useAuth()
  const [clients, setClients] = useState([])
  const [creation, setCreation] = useState(false)
  const [form, setForm] = useState({ nom_commercial: '', raison_sociale: '', email: '' })
  const [enCours, setEnCours] = useState(false)

  const charger = useCallback(async () => {
    if (!org?.id) return
    // Paginee, et triee sur id qui est unique : PostgREST tronque a 1 000
    // lignes sans le dire, et un tri sur nom_commercial, non unique, ferait
    // passer des lignes d'une page a l'autre. Le tri d'affichage est fait ici.
    try {
      const lignes = await lireToutesLesPages((de, a) =>
        supabase
          .from('clients')
          .select('id, nom_commercial')
          .eq('org_id', org.id)
          .order('id')
          .range(de, a),
      )
      setClients(
        [...lignes].sort((a, b) =>
          String(a.nom_commercial ?? '').localeCompare(String(b.nom_commercial ?? ''), 'fr'),
        ),
      )
    } catch {
      // lireToutesLesPages leve. Sans ce rattrapage, la liste n'affichait que
      // « Aucun client » sans dire que la lecture avait echoue.
      notify.error('Impossible de lire les clients')
    }
  }, [org?.id])

  useEffect(() => {
    charger()
  }, [charger])

  const creer = async () => {
    const payload = payloadClient(form, org?.id)
    if (!payload) {
      notify.error('Le nom commercial est obligatoire')
      return
    }
    setEnCours(true)
    const { data, error } = await supabase.from('clients').insert(payload).select('id').single()
    setEnCours(false)
    if (error) {
      notify.error('Impossible de créer le client')
      return
    }
    await charger()
    onChange?.(data.id)
    setForm({ nom_commercial: '', raison_sociale: '', email: '' })
    setCreation(false)
  }

  if (creation) {
    return (
      <div className="rounded-lg p-3 space-y-2" style={{ background: 'var(--bg-surf)', border: '1px solid var(--brd)' }}>
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold" style={{ color: 'var(--txt)' }}>
            Nouveau client
          </p>
          <button
            type="button"
            onClick={() => setCreation(false)}
            className="p-1 rounded"
            title="Revenir à la liste"
            style={{ color: 'var(--txt-3)' }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <input
          autoFocus
          value={form.nom_commercial}
          onChange={(e) => setForm((f) => ({ ...f, nom_commercial: e.target.value }))}
          placeholder="Nom commercial"
          className="w-full rounded-lg px-2 text-xs outline-none"
          style={{ ...CHAMP, ...HAUTEUR }}
        />
        <input
          value={form.raison_sociale}
          onChange={(e) => setForm((f) => ({ ...f, raison_sociale: e.target.value }))}
          placeholder="Raison sociale"
          className="w-full rounded-lg px-2 text-xs outline-none"
          style={{ ...CHAMP, ...HAUTEUR }}
        />
        <input
          type="email"
          value={form.email}
          onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
          placeholder="Email"
          className="w-full rounded-lg px-2 text-xs outline-none"
          style={{ ...CHAMP, ...HAUTEUR }}
        />
        <p className="text-[11px]" style={{ color: 'var(--txt-3)' }}>
          Le SIRET, la TVA et l&apos;adresse se complètent dans l&apos;écran Clients.
        </p>
        <button
          type="button"
          onClick={creer}
          disabled={enCours || !form.nom_commercial.trim()}
          className="w-full rounded-lg text-xs font-medium"
          style={{
            ...HAUTEUR,
            background: form.nom_commercial.trim() ? 'var(--blue-solid)' : 'var(--bg-elev)',
            color: form.nom_commercial.trim() ? 'white' : 'var(--txt-3)',
            opacity: enCours ? 0.6 : 1,
          }}
        >
          {enCours ? 'Création…' : 'Créer et choisir'}
        </button>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2">
      <select
        value={value || ''}
        onChange={(e) => onChange?.(e.target.value || null)}
        disabled={lectureSeule}
        className="flex-1 rounded-lg px-2 text-xs outline-none"
        style={{ ...CHAMP, ...HAUTEUR }}
      >
        <option value="">Aucun client</option>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nom_commercial}
          </option>
        ))}
      </select>
      {!lectureSeule && (
        <button
          type="button"
          onClick={() => setCreation(true)}
          className="flex items-center gap-1 px-2 rounded-lg text-xs shrink-0"
          title="Créer un client"
          style={{ ...CHAMP, ...HAUTEUR, color: 'var(--txt-2)' }}
        >
          <Plus className="w-3.5 h-3.5" />
          Nouveau
        </button>
      )}
    </div>
  )
}
