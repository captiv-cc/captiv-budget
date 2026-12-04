// ════════════════════════════════════════════════════════════════════════════
// embauchesPdfExport — PDF « Récapitulatif des embauches », pour le client
// ════════════════════════════════════════════════════════════════════════════
//
// Le document qui accompagne la facture de portage : qui a travaillé, quels
// jours, à quel taux, avec quels frais, et ce qui est facturé. Il justifie la
// facture ligne à ligne.
//
// Ce qu'il ne montre JAMAIS : le coût réel employeur et la marge. Ce sont nos
// chiffres, pas ceux du client. Ils ne sont même pas lus ici : la fonction ne
// reçoit que ce qu'elle imprime.
//
// Paysage, parce que dix colonnes et une grille de présence au jour ne
// tiennent pas en portrait.
//
// Chargé en lazy import depuis le dossier. Gabarit (polices, en-tête, pied,
// finishDoc) repris de logistiquePdfExport pour que tous les PDF du Desk se
// ressemblent.
// ════════════════════════════════════════════════════════════════════════════

import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { loadImageAsJpeg, computeLogoBox } from '../../lib/pdfImageLoader'
import { pickOrgLogo } from '../../lib/branding'
import {
  TYPES_FRAIS,
  UNITES_TAUX,
  coefVente,
  computeEmbauche,
  conventionLabel,
  estAPourvoir,
  feriesSet,
  nomEmbauche,
  totauxEmbauches,
} from '../../lib/embauches'

const C = {
  black: [0, 0, 0],
  header: [67, 67, 67],
  white: [255, 255, 255],
  gray: [120, 120, 120],
  lgray: [210, 210, 210],
  zebra: [247, 247, 247],
  repos: [238, 238, 238],
  teal: [13, 148, 136],
}

const M = 14
const LETTRES_JOUR = ['L', 'M', 'M', 'J', 'V', 'S', 'D']

// ─── Format ─────────────────────────────────────────────────────────────────

function eur(v) {
  if (v == null || Number.isNaN(Number(v))) return '—'
  const [ent, dec] = Number(v).toFixed(2).split('.')
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec} €`
}

/** Heures en clair : « 8 », « 7,5 », rien quand c'est zéro. */
function nombre(v) {
  const n = Number(v)
  if (!n) return ''
  return String(Math.round(n * 100) / 100).replace('.', ',')
}

/** 0.8 -> « 80 % ». */
function pourcent(v) {
  return `${String(Math.round(Number(v) * 1000) / 10).replace('.', ',')} %`
}

// La nature des majorations, pas seulement leur somme : « 16,90 € » tout
// seul, le client demande de quoi (retour du 04/12). Les heures le disent
// mieux qu'un montant : c'est ce qu'il peut recouper avec son planning.
const NATURES_MAJ = [
  ['dimanche', 'dimanche'],
  ['ferie', 'férié'],
  ['nuit', 'nuit'],
  ['sup', 'sup'],
  ['autres', 'majorées'],
]

function detailMajorations(maj) {
  const h = maj?.heures || {}
  return NATURES_MAJ.filter(([k]) => Math.abs(h[k] || 0) >= 0.005)
    .map(([k, label]) => `${nombre(h[k])} h ${label}`)
    // Une nature par ligne : deux sur la même débordaient de la colonne.
    .join('\n')
}

const jj = (iso) => (iso ? iso.slice(8, 10) : '')
const jjmm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '')

function jourSuivant(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(y, m - 1, d + 1)
  const p = (n) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`
}

/**
 * Dates travaillées en clair : les jours qui se suivent deviennent une
 * plage. Lister trente dates une par une serait illisible dans une cellule.
 */
export function compacterDates(datesISO = []) {
  const tri = [...new Set(datesISO)].sort()
  if (tri.length === 0) return ''
  const blocs = []
  let debut = tri[0]
  let prec = tri[0]
  for (const d of tri.slice(1)) {
    if (jourSuivant(prec) === d) {
      prec = d
      continue
    }
    blocs.push([debut, prec])
    debut = d
    prec = d
  }
  blocs.push([debut, prec])
  return blocs
    .map(([a, b]) => {
      if (a === b) return jjmm(a)
      // Même mois : on ne répète pas le mois de part et d'autre de la flèche.
      return a.slice(0, 7) === b.slice(0, 7) ? `${jj(a)}-${jjmm(b)}` : `${jjmm(a)}-${jjmm(b)}`
    })
    .join(', ')
}

function toutesLesDates(debutISO, finISO) {
  const out = []
  let curseur = debutISO
  for (let garde = 0; garde < 400 && curseur <= finISO; garde++) {
    out.push(curseur)
    curseur = jourSuivant(curseur)
  }
  return out
}

// ─── Polices et gabarit (répliqués de logistiquePdfExport) ──────────────────

async function loadFontBase64(url) {
  const res = await fetch(url)
  const buf = await res.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 8192)
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(i + 8192, bytes.length)))
  return btoa(bin)
}

let _fontsCache = null
async function loadFonts() {
  if (_fontsCache) return _fontsCache
  const [wsReg, wsBold, wsMed] = await Promise.all([
    loadFontBase64('/font/WorkSans-Regular.ttf'),
    loadFontBase64('/font/WorkSans-Bold.ttf'),
    loadFontBase64('/font/WorkSans-Medium.ttf'),
  ])
  _fontsCache = { wsReg, wsBold, wsMed }
  return _fontsCache
}

async function loadAssets(org) {
  const fonts = await loadFonts()
  const bannerImage = await loadImageAsJpeg(pickOrgLogo(org, 'banner')).catch(() => null)
  return { ...fonts, bannerImage }
}

function makeDoc(assets) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  doc.addFileToVFS('WorkSans-Regular.ttf', assets.wsReg)
  doc.addFont('WorkSans-Regular.ttf', 'WS', 'normal')
  doc.addFileToVFS('WorkSans-Bold.ttf', assets.wsBold)
  doc.addFont('WorkSans-Bold.ttf', 'WS', 'bold')
  doc.addFileToVFS('WorkSans-Medium.ttf', assets.wsMed)
  doc.addFont('WorkSans-Medium.ttf', 'WS', 'medium')
  doc.setFont('WS', 'normal')
  return doc
}

function finishDoc(doc, filename) {
  const blob = doc.output('blob')
  const url = URL.createObjectURL(blob)
  return {
    blob,
    url,
    filename,
    download() {
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    },
    revoke() {
      URL.revokeObjectURL(url)
    },
  }
}

function drawHeader(doc, { dossier, bannerImage }) {
  const PW = doc.internal.pageSize.getWidth()
  if (bannerImage) {
    try {
      const { width, height } = computeLogoBox(bannerImage.width, bannerImage.height, 50, 14)
      doc.addImage(bannerImage.dataUrl, 'JPEG', M, 10 + (14 - height) / 2, width, height)
    } catch {
      /* sans logo */
    }
  }
  doc.setFont('WS', 'bold')
  doc.setFontSize(16)
  doc.setTextColor(...C.black)
  doc.text('RÉCAP EMBAUCHES', PW - M, 13, { align: 'right' })
  doc.setFont('WS', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...C.gray)
  doc.text('Personnel intermittent', PW - M, 18, { align: 'right' })

  doc.setFontSize(7)
  doc.text(
    [dossier?.nom, dossier?.client?.nom].filter(Boolean).join(' · '),
    M,
    25,
  )
  doc.text(`Édité le ${new Date().toLocaleDateString('fr-FR')}`, PW - M, 25, { align: 'right' })
  doc.setDrawColor(...C.lgray)
  doc.setLineWidth(0.25)
  doc.line(M, 28, PW - M, 28)
}

function drawFooter(doc, { org }) {
  const PW = doc.internal.pageSize.getWidth()
  const PH = doc.internal.pageSize.getHeight()
  const total = doc.internal.getNumberOfPages()
  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    doc.setDrawColor(...C.lgray)
    doc.setLineWidth(0.25)
    doc.line(M, PH - 12, PW - M, PH - 12)
    doc.setFont('WS', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...C.gray)
    doc.text(org?.legal_name || org?.display_name || '', M, PH - 7)
    doc.text(`Page ${i}/${total}`, PW - M, PH - 7, { align: 'right' })
  }
}

function sectionTitle(doc, y, label) {
  doc.setFont('WS', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(...C.teal)
  doc.text(label.toUpperCase(), M, y)
  return y + 3
}

/** Bandeau d'informations : quatre colonnes de libellé + valeur. */
function drawInfos(doc, y, infos) {
  const PW = doc.internal.pageSize.getWidth()
  const colonnes = 4
  const largeur = (PW - 2 * M) / colonnes
  infos.forEach((it, i) => {
    const x = M + (i % colonnes) * largeur
    const ligne = y + Math.floor(i / colonnes) * 11
    doc.setFont('WS', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...C.gray)
    doc.text(it.label.toUpperCase(), x, ligne)
    doc.setFont('WS', 'medium')
    doc.setFontSize(8.5)
    doc.setTextColor(...C.black)
    const texte = String(it.value ?? '—')
    const [premiere, ...reste] = doc.splitTextToSize(texte, largeur - 4)
    doc.text(reste.length ? `${premiere.trimEnd()}…` : premiere, x, ligne + 4.5)
  })
  return y + Math.ceil(infos.length / colonnes) * 11
}

const TABLE_BASE = {
  theme: 'grid',
  // Une ligne coupée en deux par le saut de page laissait « réalisateur.rice »
  // tout seul en haut de la page suivante.
  rowPageBreak: 'avoid',
  // Sans ça, autoTable répète la ligne de total en bas de CHAQUE page : la
  // première paraissait complète alors qu'une ligne était passée à la
  // suivante.
  showFoot: 'lastPage',
  styles: {
    font: 'WS',
    fontSize: 8,
    cellPadding: { top: 2, right: 2.5, bottom: 2, left: 2.5 },
    lineColor: C.lgray,
    lineWidth: 0.15,
    textColor: C.black,
    overflow: 'linebreak',
  },
  headStyles: {
    fillColor: C.header,
    textColor: C.white,
    fontStyle: 'bold',
    fontSize: 7.5,
    halign: 'center',
  },
  alternateRowStyles: { fillColor: C.zebra },
  margin: { left: M, right: M, top: 32, bottom: 16 },
}

// ─── Le document ────────────────────────────────────────────────────────────

/**
 * @param {Object} args
 * @param {Object} args.dossier    - embauche_dossiers (+ client, project)
 * @param {Array}  args.embauches  - lignes servies par listEmbauches
 * @param {Object} args.params     - embauche_params de la convention
 * @param {Object} args.org        - organisation (logo, raison sociale)
 */
export async function exportEmbauchesRecapPDF({ dossier, embauches = [], params, org }) {
  const assets = await loadAssets(org)
  const doc = makeDoc(assets)
  // L'en-tête se posait deux fois sur chaque page : une fois à la main après
  // le saut, une fois par le didDrawPage d'autoTable. Même position, donc
  // invisible, mais le texte sortait doublé.
  const pagesCoiffees = new Set()
  const redraw = () => {
    const n = doc.internal.getCurrentPageInfo().pageNumber
    if (pagesCoiffees.has(n)) return
    pagesCoiffees.add(n)
    drawHeader(doc, { dossier, bannerImage: assets.bannerImage })
  }
  redraw()

  // En portage, `cout: null` : le coût réel et la marge ne sont même pas
  // calculés, donc pas imprimables par accident. En frais réels le montant
  // refacturé EST le coût, il faut donc le servir pour que la colonne
  // existe — c'est le contrat, pas une fuite.
  const modeFraisReels = dossier?.mode === 'frais_reels'
  const lignes = embauches.map((e) => ({
    embauche: e,
    calc: computeEmbauche({
      embauche: e,
      jours: e.jours,
      majorations: e.majorations,
      frais: e.frais,
      dossier,
      params,
      cout: modeFraisReels ? e.cout : null,
    }),
    dates: (e.jours || []).map((j) => j.date_jour).sort(),
    heuresParJour: new Map((e.jours || []).map((j) => [j.date_jour, Number(j.heures) || 0])),
  }))
  const totaux = totauxEmbauches(lignes.map((l) => l.calc))
  const fraisDossier = (calc) =>
    modeFraisReels ? (calc.cout?.fraisDossier ?? 0) : calc.fraisDossierFacture
  const totalFraisDossier =
    Math.round(lignes.reduce((s2, l) => s2 + (fraisDossier(l.calc) || 0), 0) * 100) / 100

  const toutesDates = lignes.flatMap((l) => l.dates).sort()
  const periode = toutesDates.length
    ? { debut: toutesDates[0], fin: toutesDates[toutesDates.length - 1] }
    : null

  // ── Informations du dossier ───────────────────────────────────────────────
  const infos = [
    { label: 'Dossier', value: dossier?.nom },
    { label: 'Client', value: dossier?.client?.nom || 'Suivi interne' },
    { label: 'Projet', value: dossier?.project?.nom || '—' },
    {
      // Bon de commande et numéro d'objet désignent la même chose selon le
      // client : une seule ligne, celle qui est renseignée.
      label: 'Référence',
      value: [dossier?.bon_commande, dossier?.numero_objet].filter(Boolean).join(' · ') || '—',
    },
    {
      label: 'Période',
      value: periode ? `${jjmm(periode.debut)} - ${jjmm(periode.fin)}` : '—',
    },
    { label: 'Convention', value: conventionLabel(dossier?.convention) || '—' },
  ]
  let y = drawInfos(doc, 36, infos) + 4

  // ── Tableau principal ─────────────────────────────────────────────────────
  y = sectionTitle(doc, y, 'Embauches')
  autoTable(doc, {
    ...TABLE_BASE,
    startY: y,
    head: [
      [
        'Intermittent',
        'Poste',
        'Taux',
        'Jours',
        'Heures',
        'Dates travaillées',
        'Brut',
        'Majorations',
        { content: 'Frais\nprofessionnels', styles: { fontSize: 6.5 } },
        { content: 'Frais de\ndossier', styles: { fontSize: 6.5 } },
        modeFraisReels ? 'Refacturé' : 'Facturé',
      ],
    ],
    body: lignes.map(({ embauche: e, calc, dates }) => {
      const unite = UNITES_TAUX.find((u) => u.key === e.unite_taux)?.label || ''
      const ouvert = estAPourvoir(e)
      return [
        {
          content: nomEmbauche(e),
          styles: {
            fontStyle: ouvert ? 'normal' : 'medium',
            textColor: ouvert ? C.gray : C.black,
          },
        },
        e.libelle_poste || e.poste_france_travail || '—',
        { content: `${eur(e.taux)}\n${unite}`, styles: { halign: 'right', fontSize: 7 } },
        { content: calc.totalJours || '—', styles: { halign: 'center' } },
        { content: nombre(calc.totalHeures) || '—', styles: { halign: 'right' } },
        { content: compacterDates(dates) || '—', styles: { fontSize: 7 } },
        { content: eur(calc.brut), styles: { halign: 'right' } },
        {
          content: calc.majorations.total
            ? [eur(calc.majorations.total), detailMajorations(calc.majorations)]
                .filter(Boolean)
                .join('\n')
            : '—',
          styles: { halign: 'right', fontSize: 7 },
        },
        {
          content:
            calc.fraisNonSoumis + calc.fraisSoumis
              ? eur(calc.fraisNonSoumis + calc.fraisSoumis)
              : '—',
          styles: { halign: 'right' },
        },
        {
          content: fraisDossier(calc) ? eur(fraisDossier(calc)) : '—',
          styles: { halign: 'right' },
        },
        {
          content: calc.facture == null ? '—' : eur(calc.facture),
          styles: { halign: 'right', fontStyle: 'bold' },
        },
      ]
    }),
    foot: [
      [
        { content: `Total · ${lignes.length} embauche${lignes.length > 1 ? 's' : ''}`, colSpan: 3 },
        { content: totaux.totalJours, styles: { halign: 'center' } },
        { content: nombre(totaux.totalHeures), styles: { halign: 'right' } },
        '',
        { content: eur(totaux.brut), styles: { halign: 'right' } },
        { content: eur(totaux.majorations), styles: { halign: 'right' } },
        { content: eur(totaux.frais), styles: { halign: 'right' } },
        { content: eur(totalFraisDossier), styles: { halign: 'right' } },
        {
          content: totaux.facture == null ? '—' : eur(totaux.facture),
          styles: { halign: 'right' },
        },
      ],
    ],
    footStyles: {
      fillColor: C.header,
      textColor: C.white,
      fontStyle: 'bold',
      fontSize: 8,
    },
    columnStyles: {
      0: { cellWidth: 38 },
      1: { cellWidth: 38 },
      2: { cellWidth: 18 },
      3: { cellWidth: 15 },
      4: { cellWidth: 14 },
      5: { cellWidth: 30 },
      6: { cellWidth: 22 },
      7: { cellWidth: 22 },
      8: { cellWidth: 26 },
      9: { cellWidth: 20 },
      10: { cellWidth: 26 },
    },
    didDrawPage: redraw,
  })
  y = (doc.lastAutoTable?.finalY || y) + 4

  // Dire comment le montant facturé se construit : le bandeau ne porte plus
  // le coefficient, la note le porte (demande du 04/12). Le coefficient peut
  // être forcé ligne à ligne ; s'ils diffèrent, on ne peut pas en citer un.
  const coefs = [...new Set(lignes.map(({ embauche: e }) => coefVente(e, dossier)))]
  const note = modeFraisReels
    ? 'Montants refacturés au coût réel employeur, frais professionnels et frais de dossier compris.'
    : `Facturé = (brut + majorations + frais soumis à cotisations) + ${
        coefs.length === 1 ? pourcent(coefs[0]) : 'le coefficient de portage'
      }, plus les frais non soumis et les frais de dossier.`
  doc.setFont('WS', 'normal')
  doc.setFontSize(6.5)
  doc.setTextColor(...C.gray)
  doc.text(note, M, y)
  y += 8

  // ── Présence par jour ─────────────────────────────────────────────────────
  // Au-delà d'un mois la grille devient illisible : la colonne « Dates
  // travaillées » du tableau ci-dessus dit déjà tout.
  const jours = periode ? toutesLesDates(periode.debut, periode.fin) : []
  if (jours.length > 0 && jours.length <= 31) {
    const feries = feriesSet(jours, params?.feries_extra)
    const PH = doc.internal.pageSize.getHeight()
    // La grille ne se coupe pas : soit elle tient entière, soit elle passe
    // page suivante. Mesuré sur un tirage : 17 mm de titre, de période et
    // d'en-tête, puis 5,3 mm par ligne, total compris.
    const hautGrille = 17 + 5.3 * (lignes.length + 1)
    if (y + hautGrille > PH - 16) {
      doc.addPage()
      redraw()
      y = 36
    }
    y = sectionTitle(doc, y, 'Présence par jour')
    doc.setFont('WS', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...C.gray)
    // Les en-têtes ne portent que le quantième : la période lève le doute
    // quand elle traverse deux mois.
    doc.text(`Du ${jjmm(periode.debut)} au ${jjmm(periode.fin)}`, M, y + 1)
    y += 4

    const LARGEUR_NOM = 60
    const largeurJour = Math.min(
      16,
      (doc.internal.pageSize.getWidth() - 2 * M - LARGEUR_NOM) / jours.length,
    )
    const stylesJours = {}
    jours.forEach((j, i) => {
      const d = new Date(`${j}T00:00:00`)
      const repos = d.getDay() === 0 || feries.has(j)
      stylesJours[i + 1] = {
        cellWidth: largeurJour,
        halign: 'center',
        fillColor: repos ? C.repos : null,
      }
    })

    autoTable(doc, {
      ...TABLE_BASE,
      startY: y,
      // La trame alternée brouillerait les colonnes de dimanche.
      alternateRowStyles: {},
      styles: { ...TABLE_BASE.styles, fontSize: 7, cellPadding: 1.2 },
      head: [['', ...jours.map((j) => `${jj(j)}\n${LETTRES_JOUR[(new Date(`${j}T00:00:00`).getDay() + 6) % 7]}`)]],
      body: lignes.map(({ embauche: e, heuresParJour }) => [
        {
          content: nomEmbauche(e),
          styles: { halign: 'left', fontSize: 7, cellWidth: LARGEUR_NOM },
        },
        // Les heures plutôt qu'une pastille : c'est ce que le client vérifie,
        // et une journée de 4 h ne se devine pas d'un point.
        ...jours.map((j) => nombre(heuresParJour.get(j))),
      ]),
      foot: [
        [
          { content: 'Total heures', styles: { halign: 'left' } },
          ...jours.map((j) =>
            nombre(
              lignes.reduce((s2, l) => s2 + (l.heuresParJour.get(j) || 0), 0),
            ),
          ),
        ],
      ],
      footStyles: {
        fillColor: C.header,
        textColor: C.white,
        fontStyle: 'bold',
        fontSize: 7,
        halign: 'center',
      },
      columnStyles: { 0: { cellWidth: LARGEUR_NOM }, ...stylesJours },
      didDrawPage: redraw,
    })
    y = (doc.lastAutoTable?.finalY || y) + 8
  }

  // ── Frais professionnels ──────────────────────────────────────────────────
  const fraisLignes = lignes.flatMap(({ embauche: e }) =>
    (e.frais || []).map((f) => ({ embauche: e, frais: f })),
  )
  if (fraisLignes.length > 0) {
    const PH = doc.internal.pageSize.getHeight()
    if (y + 18 + 7 * (fraisLignes.length + 1) > PH - 16) {
      doc.addPage()
      redraw()
      y = 36
    }
    y = sectionTitle(doc, y, 'Frais professionnels')
    // Une colonne de tirets sur toute la largeur ne dit rien : elle saute.
    const avecDetail = fraisLignes.some(({ frais: f }) => Boolean(f.libelle))
    const totalFrais = fraisLignes.reduce(
      (s, { frais: f }) => s + Number(f.montant || 0) * Number(f.nombre ?? 1),
      0,
    )
    autoTable(doc, {
      ...TABLE_BASE,
      startY: y,
      head: [
        [
          'Intermittent',
          'Nature',
          ...(avecDetail ? ['Détail'] : []),
          'Nombre',
          'Montant unitaire',
          'Total',
        ],
      ],
      body: fraisLignes.map(({ embauche: e, frais: f }) => [
        nomEmbauche(e),
        TYPES_FRAIS.find((t) => t.key === f.type)?.label || f.type,
        ...(avecDetail ? [f.libelle || '—'] : []),
        { content: Number(f.nombre ?? 1), styles: { halign: 'center' } },
        { content: eur(f.montant), styles: { halign: 'right' } },
        {
          content: eur(Number(f.montant || 0) * Number(f.nombre ?? 1)),
          styles: { halign: 'right', fontStyle: 'medium' },
        },
      ]),
      foot: [
        [
          { content: 'Total', colSpan: avecDetail ? 5 : 4 },
          { content: eur(totalFrais), styles: { halign: 'right' } },
        ],
      ],
      footStyles: { fillColor: C.header, textColor: C.white, fontStyle: 'bold', fontSize: 8 },
      columnStyles: avecDetail
        ? {
            0: { cellWidth: 55 },
            1: { cellWidth: 40 },
            3: { cellWidth: 18 },
            4: { cellWidth: 28 },
            5: { cellWidth: 26 },
          }
        : {
            0: { cellWidth: 80 },
            1: { cellWidth: 60 },
            2: { cellWidth: 25 },
            3: { cellWidth: 40 },
            4: { cellWidth: 36 },
          },
      didDrawPage: redraw,
    })
  }

  drawFooter(doc, { org })

  const slug = (dossier?.nom || 'dossier')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
  return finishDoc(doc, `recap-embauches-${slug}.pdf`)
}
