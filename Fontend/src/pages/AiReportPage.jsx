import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { Breadcrumbs } from '../components/layout/Breadcrumbs'
import { Toast } from '../components/ui/Toast'
import { apiFetch } from '@/lib/api'
import { PrescriptionEditor, cleanLines } from '../components/PrescriptionEditor'

// Rapport de pré-consultation rédigé par le sous-agent IA (Gemini) après la réservation :
// résumé, questions posées par MediAssist et réponses du patient, diagnostics prédits par le modèle.
// Après avoir vu le patient, le médecin confirme la prédiction ou la modifie, rédige l'ordonnance
// et met à jour le dossier médical.

const parseMaybeJson = (v, fallback) => {
  if (v == null || v === '') return fallback
  if (typeof v !== 'string') return v
  try {
    return JSON.parse(v)
  } catch {
    return fallback === undefined ? v : fallback
  }
}

const fmtDate = (iso) => {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
}

const ageFrom = (birth) => {
  if (!birth) return null
  const b = new Date(`${String(birth).slice(0, 10)}T00:00:00`)
  if (Number.isNaN(b.getTime())) return null
  const now = new Date()
  let a = now.getFullYear() - b.getFullYear()
  if (now < new Date(now.getFullYear(), b.getMonth(), b.getDate())) a -= 1
  return a
}

const nomMaladie = (m) => (typeof m === 'string' ? m : m?.nom ?? m?.maladie ?? '')
const DOSSIER_FIELDS = [
  ['groupeSanguin', 'Groupe sanguin', 'ex. O+', false],
  ['allergies', 'Allergies', 'Une par ligne', true],
  ['antecedents', 'Antécédents', 'Médicaux, chirurgicaux… une ligne chacun', true],
  ['maladiesChroniques', 'Maladies chroniques', 'ex. Diabète type 2', true],
]
const EMPTY_DOSSIER = { groupeSanguin: '', allergies: '', antecedents: '', maladiesChroniques: '' }

const LANGUES = { fr: 'Français', en: 'Anglais', ar: 'Arabe', 'ar-tn': 'Derja tunisienne', tn: 'Derja tunisienne', derja: 'Derja tunisienne' }
const CANAUX = { TEXTE: 'Chat écrit', VOIX: 'Appel vocal', VOCAL: 'Appel vocal' }
const URGENCE = {
  ELEVEE: ['Élevée', 'bg-error-container text-on-error-container'],
  MOYENNE: ['Moyenne', 'bg-tertiary-fixed text-on-tertiary-fixed-variant'],
  MODEREE: ['Modérée', 'bg-tertiary-fixed text-on-tertiary-fixed-variant'],
  FAIBLE: ['Faible', 'bg-secondary-container text-on-secondary-container'],
}

function normalizeRapport(r) {
  const p = r.patient || {}
  const symptomes = parseMaybeJson(r.symptomes, [])
  const maladies = parseMaybeJson(r.maladiesProbables, [])
  // p.nom est déjà le nom complet (prénom + nom de famille) côté serveur.
  const nom = r.patientNom ?? (p.nom || [p.prenom, p.nomFamille].filter(Boolean).join(' ') || 'Patient')
  const statut = String(r.statut || (r.valide || r.dateValidation ? 'VALIDE' : 'BROUILLON_IA')).toUpperCase()
  return {
    id: r.id,
    rendezVousId: r.rendezVousId,
    statut,
    valide: statut.startsWith('VALID'),
    patientId: r.patientId ?? p.id,
    patientNom: nom,
    patientCin: r.patientCin ?? p.cin,
    patientAge: r.patientAge ?? p.age ?? ageFrom(r.patientDateNaissance ?? p.dateNaissance),
    patientSexe: r.patientSexe ?? p.sexe,
    patientTelephone: r.patientTelephone ?? p.telephone,
    rdvDate: r.rendezVousDate ?? r.dateRendezVous ?? r.date ?? r.rendezVous?.date,
    rdvHeure: r.rendezVousHeure ?? r.heureDebut ?? r.rendezVous?.heureDebut,
    motif: r.motif ?? r.rendezVous?.motif,
    resume: r.resume ?? r.resumeIa ?? '',
    symptomes: Array.isArray(symptomes) ? symptomes : [],
    maladies: Array.isArray(maladies) ? maladies : [],
    sourceDiagnostic: r.sourceDiagnostic,
    urgence: r.urgence,
    specialite: r.specialite,
    langue: r.langue,
    canal: r.canal,
    transcription: parseMaybeJson(r.transcription, r.transcription ?? ''),
    dateGeneration: r.dateGeneration ?? r.createdAt,
    dateValidation: r.dateValidation ?? r.valideLe,
    questionsReponses: (() => {
      const qr = parseMaybeJson(r.questionsReponses, [])
      return Array.isArray(qr) ? qr.filter((x) => x && x.question) : []
    })(),
    decisionMedecin: r.decisionMedecin,
    prescription: (() => {
      const pr = parseMaybeJson(r.prescription, [])
      return Array.isArray(pr) ? pr : []
    })(),
    maladieConfirmee: r.maladieConfirmee ?? '',
    resumeMedecin: r.resumeMedecin ?? '',
    notesMedecin: r.notesMedecin ?? '',
  }
}

function normalizeHistorique(list) {
  const arr = Array.isArray(list) ? list : list?.items || list?.content || []
  return arr.map((h, i) => ({
    key: h.id ?? h.rapportId ?? i,
    date: h.date ?? h.dateConsultation ?? h.dateRendezVous ?? h.dateValidation ?? h.dateGeneration,
    maladie: h.maladieConfirmee ?? h.maladie,
    medecin: h.medecinNom ?? h.doctorNom,
    specialite: h.specialite,
    resume: h.resumeMedecin ?? h.resume,
    rendezVousId: h.rendezVousId,
  }))
}

function Rich({ text }) {
  // Markdown minimal : **gras** et lignes « - ».
  return String(text || '')
    .split('\n')
    .map((line, i) => {
      const bullet = /^\s*[-*]\s+/.test(line)
      const content = line.replace(/^\s*[-*]\s+/, '').replace(/^#+\s*/, '')
      const parts = content.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
        p.startsWith('**') && p.endsWith('**') ? <strong key={j}>{p.slice(2, -2)}</strong> : <React.Fragment key={j}>{p}</React.Fragment>,
      )
      if (!content.trim()) return <div key={i} className="h-2" />
      return (
        <p key={i} className={bullet ? 'pl-4 relative before:content-["•"] before:absolute before:left-1' : ''}>
          {parts}
        </p>
      )
    })
}

function Card({ icon, title, right, children, className = '' }) {
  return (
    <section className={`p-space-lg rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60 flex flex-col gap-space-sm ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name={icon} size={22} className="text-primary" />
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">{title}</h2>
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

function StatutBadge({ valide }) {
  return valide ? (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-label-md font-semibold">
      <Icon name="verified" size={16} /> Validé
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed-variant font-label-md text-label-md font-semibold">
      <Icon name="auto_awesome" size={16} /> Brouillon IA
    </span>
  )
}

function Transcription({ value }) {
  if (Array.isArray(value)) {
    return (
      <div className="flex flex-col gap-2">
        {value.map((m, i) => {
          const user = (m.role || m.auteur) === 'user' || m.role === 'patient'
          const text = m.content ?? m.text ?? m.texte ?? ''
          return (
            <div key={i} className={`flex ${user ? 'justify-end' : 'justify-start'}`}>
              <p dir="auto" className={`max-w-[85%] p-2.5 rounded-xl font-body-md text-body-md whitespace-pre-line ${user ? 'bg-primary text-on-primary rounded-tr-none' : 'bg-surface-container-low text-on-surface rounded-tl-none border border-card-border/30'}`}>
                {text}
              </p>
            </div>
          )
        })}
      </div>
    )
  }
  return <pre dir="auto" className="whitespace-pre-wrap font-body-md text-body-md text-on-surface-variant font-sans">{String(value || 'Aucune transcription.')}</pre>
}

export function AiReportPage({ onNavigate }) {
  const rdvId = useMemo(() => new URLSearchParams(window.location.search).get('rdv'), [])
  const [rapport, setRapport] = useState(null)
  const [loading, setLoading] = useState(Boolean(rdvId))
  const [loadError, setLoadError] = useState('')
  const [historique, setHistorique] = useState(null)
  const [form, setForm] = useState({ decision: 'CONFIRME_IA', maladieConfirmee: '', resumeMedecin: '', notesMedecin: '' })
  const [prescription, setPrescription] = useState([])
  const [dossier, setDossier] = useState(EMPTY_DOSSIER)
  const [dossierInitial, setDossierInitial] = useState(EMPTY_DOSSIER)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [showTranscript, setShowTranscript] = useState(false)
  const [toastVisible, setToastVisible] = useState(false)

  const url = rdvId ? `/api/medecins/me/rendez-vous/${encodeURIComponent(rdvId)}/rapport` : null

  const applyRapport = useCallback((data) => {
    const r = normalizeRapport(data || {})
    setRapport(r)
    const predites = r.maladies.map(nomMaladie).filter(Boolean)
    const decision = r.decisionMedecin || (r.valide ? 'MODIFIE' : predites.length ? 'CONFIRME_IA' : 'MODIFIE')
    // En mode « confirmer », la valeur doit être exactement une des options de la liste.
    const match = predites.find((n) => n.toLowerCase() === String(r.maladieConfirmee || '').trim().toLowerCase())
    setForm({
      decision,
      maladieConfirmee: decision === 'CONFIRME_IA' ? match || predites[0] || '' : r.maladieConfirmee || '',
      resumeMedecin: r.resumeMedecin || '',
      notesMedecin: r.notesMedecin || '',
    })
    setPrescription(r.prescription.map((l) => ({ medicament: '', dosage: '', posologie: '', duree: '', ...l })))
    return r
  }, [])

  const loadDossier = useCallback(async (patientId) => {
    if (!patientId) return
    try {
      const d = await apiFetch(`/api/medecins/patients/${encodeURIComponent(patientId)}/dossier`)
      const v = Object.fromEntries(Object.keys(EMPTY_DOSSIER).map((k) => [k, d?.[k] || '']))
      setDossier(v)
      setDossierInitial(v)
    } catch {
      /* dossier facultatif : la validation reste possible */
    }
  }, [])

  const loadHistorique = useCallback(async (patientId) => {
    if (!patientId) return setHistorique([])
    try {
      setHistorique(normalizeHistorique(await apiFetch(`/api/medecins/patients/${encodeURIComponent(patientId)}/historique`)))
    } catch {
      setHistorique([])
    }
  }, [])

  useEffect(() => {
    if (!url) return
    let alive = true
    setLoading(true)
    apiFetch(url)
      .then((data) => {
        if (!alive) return
        const r = applyRapport(data)
        loadHistorique(r.patientId)
        loadDossier(r.patientId)
      })
      .catch((e) => {
        if (!alive) return
        setLoadError(
          e.status === 404
            ? 'Aucun rapport IA pour ce rendez-vous (il est peut-être encore en cours de rédaction).'
            : e.status === 403
              ? "Ce rendez-vous n'appartient pas à votre agenda."
              : e.message || 'Impossible de charger le rapport.',
        )
      })
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [url, applyRapport, loadHistorique, loadDossier])

  async function submit(e) {
    e.preventDefault()
    if (!form.maladieConfirmee.trim()) {
      setSaveError(form.decision === 'CONFIRME_IA' ? 'Choisissez le diagnostic du modèle que vous confirmez.' : 'Indiquez le diagnostic retenu.')
      return
    }
    // Seuls les champs du dossier modifiés sont envoyés (null = inchangé côté serveur).
    const dossierChanges = Object.fromEntries(
      Object.keys(EMPTY_DOSSIER)
        .filter((k) => dossier[k] !== dossierInitial[k])
        .map((k) => [k, dossier[k].trim()]),
    )
    setSaving(true)
    setSaveError('')
    try {
      const data = await apiFetch(url, {
        method: 'PUT',
        body: JSON.stringify({
          decision: form.decision,
          maladieConfirmee: form.maladieConfirmee.trim(),
          resumeMedecin: form.resumeMedecin.trim(),
          notesMedecin: form.notesMedecin.trim(),
          prescription: cleanLines(prescription),
          dossier: Object.keys(dossierChanges).length ? dossierChanges : null,
        }),
      })
      setDossierInitial(dossier)
      const r = data && typeof data === 'object' ? applyRapport(data) : applyRapport({ ...rapport, ...form, statut: 'VALIDE' })
      setToastVisible(true)
      loadHistorique(r.patientId ?? rapport?.patientId)
    } catch (err) {
      setSaveError(
        err.status === 409
          ? 'Consultation pas encore passée : le rapport pourra être validé après le rendez-vous.'
          : err.message || 'Enregistrement impossible.',
      )
    } finally {
      setSaving(false)
    }
  }

  const breadcrumbs = [
    { label: 'Agenda', onClick: () => onNavigate('/agenda') },
    { label: 'Rapport IA' },
    ...(rapport ? [{ label: rapport.patientNom }] : []),
  ]

  if (!rdvId) {
    return (
      <div className="flex flex-col gap-space-md">
        <Breadcrumbs items={breadcrumbs} />
        <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60 flex flex-col items-center gap-space-sm text-center">
          <Icon name="description" size={36} className="text-outline" />
          <p className="font-headline-sm text-headline-sm text-on-surface font-semibold">Aucun rapport sélectionné</p>
          <p className="font-body-md text-body-md text-on-surface-variant">Ouvrez un rapport IA depuis un rendez-vous de votre agenda.</p>
          <button type="button" onClick={() => onNavigate('/agenda')} className="mt-1 px-4 py-2 rounded-lg bg-primary text-on-primary font-body-md-medium cursor-pointer">
            Aller à l'agenda
          </button>
        </div>
      </div>
    )
  }

  if (loading || (!rapport && !loadError)) {
    return (
      <div className="flex items-center gap-2 p-space-lg text-on-surface-variant">
        <span className="h-5 w-5 rounded-full border-2 border-primary border-t-transparent animate-spin" /> Chargement du rapport…
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="flex flex-col gap-space-md">
        <Breadcrumbs items={breadcrumbs} />
        <p role="alert" className="p-space-md rounded-xl bg-error-container text-on-error-container font-body-md">{loadError}</p>
      </div>
    )
  }

  const r = rapport
  const provisoire = r.sourceDiagnostic === 'llm_provisoire'
  const [urgLabel, urgCls] = URGENCE[String(r.urgence || '').toUpperCase()] || [r.urgence || '—', 'bg-surface-container text-on-surface-variant']
  const initials = r.patientNom.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  const infos = [
    r.patientAge != null && `${r.patientAge} ans`,
    r.patientSexe,
    r.patientCin && `CIN ${r.patientCin}`,
  ].filter(Boolean)
  const others = (historique || []).filter((h) => !h.rendezVousId || String(h.rendezVousId) !== String(r.rendezVousId))

  return (
    <div className="flex flex-col w-full gap-space-lg pb-space-lg">
      <div className="flex flex-col gap-space-sm">
        <Breadcrumbs items={breadcrumbs} />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md p-space-md rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60">
          <div className="flex items-center gap-space-sm min-w-0">
            <div className="w-12 h-12 rounded-full bg-primary-fixed flex items-center justify-center text-on-primary-fixed font-bold flex-shrink-0">{initials}</div>
            <div className="flex flex-col min-w-0">
              <span className="font-headline-sm text-headline-sm text-on-surface font-semibold truncate">{r.patientNom}</span>
              <span className="font-label-md text-label-md text-outline">{infos.join(' • ') || 'Informations patient non renseignées'}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-space-sm">
            {r.rdvDate && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-surface-container text-on-surface font-label-md text-label-md">
                <Icon name="event" size={16} /> {fmtDate(r.rdvDate)}
                {r.rdvHeure ? ` · ${String(r.rdvHeure).slice(0, 5)}` : ''}
              </span>
            )}
            <StatutBadge valide={r.valide} />
            {r.patientId && (
              <button type="button" onClick={() => onNavigate(`/patient?id=${encodeURIComponent(r.patientId)}`)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-label-md cursor-pointer border border-card-border/50">
                <Icon name="folder_shared" size={18} /> Dossier
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-space-lg">
        {/* Colonne IA (lecture seule) */}
        <div className="xl:col-span-7 flex flex-col gap-space-md">
          <Card
            icon="auto_awesome"
            title="Synthèse IA de pré-consultation"
            right={<span className="font-label-sm text-label-sm text-outline">{r.dateGeneration ? `Générée le ${fmtDate(r.dateGeneration)}` : 'Lecture seule'}</span>}
          >
            <div className="flex flex-wrap gap-2">
              <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-label-md text-label-md font-semibold ${urgCls}`}>
                <Icon name="priority_high" size={14} /> Urgence : {urgLabel}
              </span>
              {r.specialite && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary-fixed text-on-primary-fixed font-label-md text-label-md font-semibold">
                  <Icon name="stethoscope" size={14} /> {r.specialite}
                </span>
              )}
              {(r.langue || r.canal) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container text-on-surface-variant font-label-md text-label-md">
                  <Icon name={String(r.canal).toUpperCase().startsWith('VO') ? 'call' : 'chat'} size={14} />
                  {[CANAUX[String(r.canal || '').toUpperCase()] || r.canal, LANGUES[String(r.langue || '').toLowerCase()] || r.langue].filter(Boolean).join(' · ')}
                </span>
              )}
            </div>
            <div className="p-space-md rounded-lg bg-surface-container-low border border-card-border/40 font-body-md text-body-md text-on-surface leading-relaxed flex flex-col gap-0.5">
              {r.resume ? <Rich text={r.resume} /> : <p className="text-on-surface-variant">Résumé indisponible.</p>}
            </div>
          </Card>

          <Card
            icon="model_training"
            title="Diagnostics probables"
            right={
              provisoire ? (
                <span className="px-2.5 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed-variant font-label-sm text-label-sm font-bold uppercase tracking-wide" title="Estimation du LLM : le modèle de diagnostic était indisponible">
                  Provisoire
                </span>
              ) : (
                r.sourceDiagnostic && <span className="font-label-sm text-label-sm text-outline">Modèle de diagnostic</span>
              )
            }
          >
            {r.maladies.length === 0 && <p className="font-body-md text-body-md text-on-surface-variant">Aucune hypothèse.</p>}
            <ul className="flex flex-col gap-2.5">
              {r.maladies.map((m, i) => {
                const nom = typeof m === 'string' ? m : m.nom ?? m.maladie
                const p = typeof m === 'object' && m.probabilite != null ? Number(m.probabilite) : null
                const pct = p == null ? null : p > 1 ? p : p * 100
                return (
                  <li key={i} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-body-md-medium text-body-md-medium text-on-surface font-semibold">{nom}</span>
                      {pct != null && <span className="font-mono text-label-md text-on-surface-variant">{pct.toFixed(0)} %</span>}
                    </div>
                    {pct != null && (
                      <div className="h-2 rounded-full bg-surface-container overflow-hidden">
                        <div className={`h-full rounded-full ${provisoire ? 'bg-tertiary' : 'bg-primary'}`} style={{ width: `${Math.min(100, Math.max(2, pct))}%` }} />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            {provisoire && (
              <p className="font-label-sm text-label-sm text-on-surface-variant">
                Hypothèses estimées par le LLM (modèle de diagnostic indisponible) — à interpréter avec prudence.
              </p>
            )}
            {r.valide && r.maladieConfirmee && (
              <p
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg font-body-md text-body-md ${
                  r.decisionMedecin === 'CONFIRME_IA' ? 'bg-secondary-container text-on-secondary-container' : 'bg-tertiary-fixed text-on-tertiary-fixed-variant'
                }`}
              >
                <Icon name={r.decisionMedecin === 'CONFIRME_IA' ? 'verified' : 'edit'} size={18} />
                {r.decisionMedecin === 'CONFIRME_IA' ? 'Prédiction confirmée par le médecin : ' : 'Diagnostic modifié par le médecin : '}
                <strong>{r.maladieConfirmee}</strong>
              </p>
            )}
          </Card>

          <Card icon="clinical_notes" title="Symptômes rapportés">
            {r.symptomes.length === 0 ? (
              <p className="font-body-md text-body-md text-on-surface-variant">Aucun symptôme extrait.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-card-border/40">
                <table className="w-full text-left font-body-md text-body-md">
                  <thead>
                    <tr className="bg-surface-container-low text-outline font-label-md text-label-md uppercase">
                      <th className="py-2 px-3">Symptôme</th>
                      <th className="py-2 px-3">Localisation</th>
                      <th className="py-2 px-3">Durée</th>
                      <th className="py-2 px-3">Intensité</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-card-border/40">
                    {r.symptomes.map((s, i) => {
                      const o = typeof s === 'string' ? { libelle: s } : s
                      return (
                        <tr key={i}>
                          <td className="py-2.5 px-3 text-on-surface font-semibold">{o.libelle ?? o.nom}</td>
                          <td className="py-2.5 px-3 text-on-surface-variant">{o.localisation || '—'}</td>
                          <td className="py-2.5 px-3 text-on-surface-variant">{o.duree || '—'}</td>
                          <td className="py-2.5 px-3 text-on-surface-variant">{o.intensite || '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card
            icon="quiz"
            title="Questions de MediAssist et réponses du patient"
            right={<span className="font-label-sm text-label-sm text-outline">{r.questionsReponses.length} question(s)</span>}
          >
            {r.questionsReponses.length === 0 ? (
              <p className="font-body-md text-body-md text-on-surface-variant">Aucune question enregistrée pour cet échange.</p>
            ) : (
              <ol className="flex flex-col gap-2.5">
                {r.questionsReponses.map((qr, i) => (
                  <li key={i} className="p-3 rounded-lg bg-surface-container-low border border-card-border/40 flex flex-col gap-1">
                    <p dir="auto" className="font-body-md-medium text-body-md-medium text-on-surface font-semibold flex gap-2">
                      <span className="text-primary">Q{i + 1}.</span>
                      <span>{qr.question}</span>
                    </p>
                    <p dir="auto" className="font-body-md text-body-md text-on-surface-variant pl-7">
                      <span className="sr-only">Réponse : </span>
                      {qr.reponse || '—'}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          <Card
            icon="forum"
            title="Transcription de l'échange"
            right={
              <button type="button" onClick={() => setShowTranscript((v) => !v)} className="flex items-center gap-1 font-label-md text-label-md text-primary font-semibold cursor-pointer" aria-expanded={showTranscript}>
                {showTranscript ? 'Masquer' : 'Afficher'}
                <Icon name={showTranscript ? 'expand_less' : 'expand_more'} size={18} />
              </button>
            }
          >
            {showTranscript && (
              <div className="max-h-96 overflow-y-auto pr-1">
                <Transcription value={r.transcription} />
              </div>
            )}
          </Card>
        </div>

        {/* Colonne médecin */}
        <div className="xl:col-span-5 flex flex-col gap-space-md">
          <form onSubmit={submit} className="p-space-lg rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60 flex flex-col gap-space-sm xl:sticky xl:top-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Icon name="edit_note" size={22} className="text-primary" />
                <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">Valider / Modifier</h2>
              </div>
              {r.valide && r.dateValidation && <span className="font-label-sm text-label-sm text-outline">Validé le {fmtDate(r.dateValidation)}</span>}
            </div>
            <p className="font-label-sm text-label-sm text-on-surface-variant">
              À remplir après avoir vu le patient. Confirmez ou corrigez la prédiction du modèle : les éléments IA restent inchangés, votre décision est enregistrée dans le dossier.
            </p>

            <fieldset className="flex flex-col gap-2">
              <legend className="font-label-md text-label-md text-outline font-semibold uppercase tracking-wide mb-1">Diagnostic du modèle *</legend>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['CONFIRME_IA', 'verified', 'Je confirme'],
                  ['MODIFIE', 'edit', 'Je modifie'],
                ].map(([value, icon, label]) => {
                  const active = form.decision === value
                  const disabled = value === 'CONFIRME_IA' && r.maladies.length === 0
                  return (
                    <label
                      key={value}
                      className={`flex items-center justify-center gap-1.5 h-11 rounded-lg border font-body-md-medium cursor-pointer ${
                        active ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container-low text-on-surface border-card-border/60 hover:bg-surface-container'
                      } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <input
                        type="radio"
                        name="decision"
                        value={value}
                        checked={active}
                        disabled={disabled}
                        onChange={() =>
                          setForm((f) => ({
                            ...f,
                            decision: value,
                            maladieConfirmee: value === 'CONFIRME_IA' ? nomMaladie(r.maladies[0]) : '',
                          }))
                        }
                        className="sr-only"
                      />
                      <Icon name={icon} size={18} /> {label}
                    </label>
                  )
                })}
              </div>

              {form.decision === 'CONFIRME_IA' ? (
                <label className="flex flex-col gap-1">
                  <span className="font-label-sm text-label-sm text-on-surface-variant">Diagnostic prédit retenu</span>
                  <select
                    value={form.maladieConfirmee}
                    onChange={(e) => setForm((f) => ({ ...f, maladieConfirmee: e.target.value }))}
                    className="h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md border border-card-border/60 focus:ring-2 focus:ring-primary/20 outline-none"
                  >
                    {r.maladies.map((m, i) => (
                      <option key={i} value={nomMaladie(m)}>
                        {nomMaladie(m)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="flex flex-col gap-1">
                  <span className="font-label-sm text-label-sm text-on-surface-variant">Diagnostic retenu après examen</span>
                  <input
                    value={form.maladieConfirmee}
                    onChange={(e) => setForm((f) => ({ ...f, maladieConfirmee: e.target.value }))}
                    required
                    placeholder="ex. Angine bactérienne"
                    className="h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md border border-card-border/60 focus:ring-2 focus:ring-primary/20 outline-none"
                  />
                </label>
              )}
            </fieldset>

            <label className="flex flex-col gap-1">
              <span className="font-label-md text-label-md text-outline font-semibold uppercase tracking-wide">Résumé du médecin</span>
              <textarea
                value={form.resumeMedecin}
                onChange={(e) => setForm((f) => ({ ...f, resumeMedecin: e.target.value }))}
                rows={5}
                placeholder="Synthèse clinique corrigée / complétée"
                className="px-3 py-2 rounded-lg bg-surface-container-low text-on-surface font-body-md border border-card-border/60 focus:ring-2 focus:ring-primary/20 outline-none resize-y"
              />
              {r.resume && !form.resumeMedecin && (
                <button type="button" onClick={() => setForm((f) => ({ ...f, resumeMedecin: r.resume.replace(/\*\*/g, '') }))} className="self-start font-label-sm text-label-sm text-primary font-semibold cursor-pointer hover:underline">
                  Partir du résumé IA
                </button>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label-md text-label-md text-outline font-semibold uppercase tracking-wide">Notes</span>
              <textarea
                value={form.notesMedecin}
                onChange={(e) => setForm((f) => ({ ...f, notesMedecin: e.target.value }))}
                rows={3}
                placeholder="Examens demandés, suivi… (non visibles par le patient)"
                className="px-3 py-2 rounded-lg bg-surface-container-low text-on-surface font-body-md border border-card-border/60 focus:ring-2 focus:ring-primary/20 outline-none resize-y"
              />
            </label>

            <div className="flex flex-col gap-1.5 pt-1">
              <span className="font-label-md text-label-md text-outline font-semibold uppercase tracking-wide flex items-center gap-1">
                <Icon name="medication" size={16} /> Ordonnance
              </span>
              <p className="font-label-sm text-label-sm text-on-surface-variant">Les médicaments prescrits sont ajoutés aux traitements en cours du dossier.</p>
              <PrescriptionEditor lines={prescription} onChange={setPrescription} />
            </div>

            <details className="group rounded-lg border border-card-border/50 bg-surface-container-low/50" open={Boolean(dossierInitial.allergies || dossierInitial.groupeSanguin)}>
              <summary className="flex items-center gap-1.5 px-3 py-2.5 cursor-pointer font-label-md text-label-md text-on-surface font-semibold list-none">
                <Icon name="folder_shared" size={18} className="text-primary" /> Mettre à jour le dossier médical
                <Icon name="expand_more" size={18} className="ml-auto group-open:rotate-180 transition-transform" />
              </summary>
              <div className="flex flex-col gap-2 px-3 pb-3">
                {DOSSIER_FIELDS.map(([key, label, ph, multi]) => (
                  <label key={key} className="flex flex-col gap-1">
                    <span className="font-label-sm text-label-sm text-outline font-semibold">{label}</span>
                    {multi ? (
                      <textarea
                        rows={2}
                        value={dossier[key]}
                        onChange={(e) => setDossier((d) => ({ ...d, [key]: e.target.value }))}
                        placeholder={ph}
                        className="px-3 py-2 rounded-lg bg-surface-container-lowest text-on-surface font-body-md border border-card-border/60 focus:ring-2 focus:ring-primary/20 outline-none resize-y"
                      />
                    ) : (
                      <input
                        value={dossier[key]}
                        onChange={(e) => setDossier((d) => ({ ...d, [key]: e.target.value }))}
                        placeholder={ph}
                        className="h-10 px-3 rounded-lg bg-surface-container-lowest text-on-surface font-body-md border border-card-border/60 focus:ring-2 focus:ring-primary/20 outline-none"
                      />
                    )}
                  </label>
                ))}
              </div>
            </details>

            {saveError && (
              <p role="alert" className="px-3 py-2 rounded-lg bg-error-container text-on-error-container font-body-md text-body-md">
                {saveError}
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="h-11 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-body-md-medium flex items-center justify-center gap-2 shadow-md disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <span className="h-4 w-4 rounded-full border-2 border-on-primary border-t-transparent animate-spin" />
              ) : (
                <Icon name={r.valide ? 'save' : 'check_circle'} size={20} />
              )}
              {r.valide ? 'Enregistrer les modifications' : 'Valider le rapport'}
            </button>
          </form>
        </div>
      </div>

      <Card icon="history" title="Historique du patient" right={historique && <span className="font-label-sm text-label-sm text-outline">{others.length} consultation(s) validée(s)</span>}>
        {historique === null ? (
          <p className="font-body-md text-body-md text-on-surface-variant">Chargement…</p>
        ) : others.length === 0 ? (
          <p className="font-body-md text-body-md text-on-surface-variant">Aucun antécédent confirmé.</p>
        ) : (
          <ol className="relative border-l-2 border-card-border/60 ml-2 flex flex-col gap-space-md">
            {others.map((h) => (
              <li key={h.key} className="pl-4 relative">
                <span className="absolute -left-[7px] top-1.5 w-3 h-3 rounded-full bg-primary" />
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-body-md-medium text-body-md-medium text-on-surface font-semibold">{h.maladie || 'Diagnostic non précisé'}</span>
                  <span className="font-label-sm text-label-sm text-outline">
                    {[fmtDate(h.date), h.medecin && `Dr ${h.medecin}`, h.specialite].filter(Boolean).join(' · ')}
                  </span>
                </div>
                {h.resume && <p className="font-body-md text-body-md text-on-surface-variant whitespace-pre-line line-clamp-4">{h.resume}</p>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Toast visible={toastVisible} onClose={() => setToastVisible(false)} title="Rapport validé" message="Diagnostic, ordonnance et dossier médical du patient mis à jour." />
    </div>
  )
}

export default AiReportPage
