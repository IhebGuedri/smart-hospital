import React, { useCallback, useEffect, useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { Breadcrumbs } from '../components/layout/Breadcrumbs'
import { Toast } from '../components/ui/Toast'
import { PrescriptionEditor, TreatmentList, cleanLines } from '../components/PrescriptionEditor'
import { apiFetch } from '@/lib/api'

// Dossier médical.
//  - Médecin  : /patient           -> liste de ses patients
//               /patient?id=<uuid> -> dossier complet, modifiable (notes privées visibles)
//  - Patient  : /mon-dossier       -> son propre dossier, en lecture seule (sans notes privées)

const fmtDate = (iso) => {
  if (!iso) return ''
  const d = new Date(String(iso).length === 10 ? `${iso}T00:00:00` : iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })
}

const lines = (text) =>
  String(text || '')
    .split(/\n|;/)
    .map((s) => s.trim())
    .filter(Boolean)

const asArray = (v) => (Array.isArray(v) ? v : [])
const nomMaladie = (m) => (typeof m === 'string' ? m : m?.nom ?? m?.maladie ?? '')

const SPECIALITES = {
  CARDIOLOGY: 'Cardiologie', DERMATOLOGY: 'Dermatologie', NEUROLOGY: 'Neurologie', PEDIATRICS: 'Pédiatrie',
  GENERAL_MEDICINE: 'Médecine générale', ORTHOPEDICS: 'Orthopédie', GASTROENTEROLOGY: 'Gastro-entérologie',
  PULMONOLOGY: 'Pneumologie', ENT: 'ORL', OPHTHALMOLOGY: 'Ophtalmologie', GYNECOLOGY: 'Gynécologie',
  PSYCHIATRY: 'Psychiatrie', UROLOGY: 'Urologie', ENDOCRINOLOGY: 'Endocrinologie', ONCOLOGY: 'Oncologie',
  RADIOLOGY: 'Radiologie', SURGERY: 'Chirurgie', EMERGENCY: 'Urgences',
}
const spec = (s) => (s ? SPECIALITES[s] || s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ') : '')

const readId = () => new URLSearchParams(window.location.search).get('id')

function Card({ icon, title, right, children }) {
  return (
    <section className="p-space-md sm:p-space-lg rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60 flex flex-col gap-space-sm">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-lg bg-primary/10 text-primary">
            <Icon name={icon} size={20} />
          </div>
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">{title}</h2>
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

function Chips({ items, tone = 'neutral', empty }) {
  if (!items.length) return <p className="font-body-md text-body-md text-on-surface-variant">{empty}</p>
  const cls =
    tone === 'danger'
      ? 'bg-error-container text-on-error-container'
      : tone === 'warn'
        ? 'bg-tertiary-fixed text-on-tertiary-fixed-variant'
        : 'bg-surface-container text-on-surface'
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((t, i) => (
        <li key={i} className={`px-2.5 py-1 rounded-md font-label-md text-label-md font-medium ${cls}`}>
          {t}
        </li>
      ))}
    </ul>
  )
}

function Spinner({ label }) {
  return (
    <div className="flex items-center gap-2 p-space-lg text-on-surface-variant">
      <span className="h-5 w-5 rounded-full border-2 border-primary border-t-transparent animate-spin" /> {label}
    </div>
  )
}

function ErrorBox({ message }) {
  return <p role="alert" className="p-space-md rounded-xl bg-error-container text-on-error-container font-body-md">{message}</p>
}

// ------------------------------------------------------------------ liste des patients (médecin)

function PatientList({ onOpen }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')

  useEffect(() => {
    apiFetch('/api/medecins/me/patients')
      .then((d) => setItems(asArray(d)))
      .catch((e) => setError(e.message || 'Impossible de charger vos patients.'))
  }, [])

  if (error) return <ErrorBox message={error} />
  if (!items) return <Spinner label="Chargement des patients…" />

  const needle = q.trim().toLowerCase()
  const shown = items.filter((p) => !needle || `${p.nom} ${p.cin}`.toLowerCase().includes(needle))

  return (
    <div className="flex flex-col gap-space-md">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm">
        <h1 className="font-headline-md text-headline-md text-on-surface font-semibold">Dossiers de mes patients</h1>
        <label className="relative">
          <span className="sr-only">Rechercher un patient</span>
          <Icon name="search" size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-outline" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nom ou CIN"
            className="h-10 pl-9 pr-3 w-full sm:w-72 rounded-lg bg-surface-container-lowest border border-card-border/60 text-on-surface font-body-md outline-none focus:ring-2 focus:ring-primary/20"
          />
        </label>
      </div>
      {shown.length === 0 ? (
        <p className="p-space-lg rounded-xl bg-surface-container-lowest border border-card-border/60 text-on-surface-variant font-body-md">
          {items.length === 0 ? "Aucun patient n'a encore pris rendez-vous avec vous." : 'Aucun patient ne correspond.'}
        </p>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-space-sm">
          {shown.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onOpen(p.id)}
                className="w-full text-left p-space-md rounded-xl bg-surface-container-lowest hover:bg-surface-container-low border border-card-border/60 shadow-card flex flex-col gap-1 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-body-md-medium text-body-md-medium text-on-surface font-semibold truncate">{p.nom}</span>
                  {p.rapportsEnAttente > 0 && (
                    <span className="flex-shrink-0 px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed-variant font-label-sm text-label-sm font-semibold">
                      {p.rapportsEnAttente} rapport(s) à valider
                    </span>
                  )}
                </div>
                <span className="font-label-sm text-label-sm text-outline">
                  {[p.cin && `CIN ${p.cin}`, p.age ? `${p.age} ans` : null].filter(Boolean).join(' · ')}
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  {p.prochainRendezVous
                    ? `Prochain RDV : ${fmtDate(p.prochainRendezVous)}`
                    : p.dernierRendezVous
                      ? `Dernier RDV : ${fmtDate(p.dernierRendezVous)}`
                      : 'Aucun rendez-vous actif'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ consultations

function Consultation({ c, doctorView }) {
  const predites = asArray(c.maladiesProbables).map(nomMaladie).filter(Boolean)
  const presc = asArray(c.prescription)
  const confirme = c.decisionMedecin === 'CONFIRME_IA'
  return (
    <li className="p-space-md rounded-lg bg-surface-container-low border border-card-border/40 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary font-label-sm text-label-sm font-semibold">{fmtDate(c.date)}</span>
          <span className="font-body-md-medium text-body-md-medium text-on-surface font-semibold">{c.maladieConfirmee || 'Diagnostic non précisé'}</span>
        </div>
        <span className="font-label-sm text-label-sm text-outline">{[c.medecinNom && `Dr ${c.medecinNom}`, spec(c.specialite)].filter(Boolean).join(' · ')}</span>
      </div>

      {predites.length > 0 && (
        <p className="flex items-start gap-1.5 font-label-md text-label-md text-on-surface-variant">
          <Icon name={confirme ? 'verified' : 'smart_toy'} size={16} className={confirme ? 'text-secondary mt-0.5' : 'text-outline mt-0.5'} />
          <span>
            {confirme ? 'Prédiction de l’assistant IA confirmée par le médecin' : 'Prédiction de l’assistant IA : '}
            {!confirme && <em>{predites.slice(0, 3).join(', ')}</em>}
            {!confirme && ' — diagnostic modifié après examen'}
          </span>
        </p>
      )}

      {c.resumeMedecin && <p className="font-body-md text-body-md text-on-surface-variant whitespace-pre-line">{c.resumeMedecin}</p>}

      {presc.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-label-md text-label-md text-outline font-semibold uppercase tracking-wide flex items-center gap-1">
            <Icon name="medication" size={16} /> Ordonnance
          </span>
          <TreatmentList items={presc} />
        </div>
      )}

      {doctorView && c.notesMedecin && (
        <p className="p-2 rounded bg-surface-container text-on-surface-variant font-label-md text-label-md whitespace-pre-line">
          <strong>Notes privées :</strong> {c.notesMedecin}
        </p>
      )}
    </li>
  )
}

// ------------------------------------------------------------------ dossier

function DossierView({ dossier, doctorView, onSaved, onNavigate }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const p = dossier.patient || {}
  const traitements = asArray(dossier.traitementsEnCours)
  const allergies = lines(dossier.allergies)
  const consultations = asArray(dossier.consultations)
  const pending = asArray(dossier.rapportsEnAttente)

  function startEdit() {
    setForm({
      groupeSanguin: dossier.groupeSanguin || '',
      allergies: dossier.allergies || '',
      antecedents: dossier.antecedents || '',
      maladiesChroniques: dossier.maladiesChroniques || '',
      traitementsEnCours: traitements.map((t) => ({ medicament: '', dosage: '', posologie: '', duree: '', ...t })),
    })
    setError('')
    setEditing(true)
  }

  async function save(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const data = await apiFetch(`/api/medecins/patients/${encodeURIComponent(p.id)}/dossier`, {
        method: 'PUT',
        body: JSON.stringify({
          groupeSanguin: form.groupeSanguin.trim(),
          allergies: form.allergies.trim(),
          antecedents: form.antecedents.trim(),
          maladiesChroniques: form.maladiesChroniques.trim(),
          traitementsEnCours: cleanLines(form.traitementsEnCours),
        }),
      })
      setEditing(false)
      onSaved(data)
    } catch (err) {
      setError(err.message || 'Enregistrement impossible.')
    } finally {
      setSaving(false)
    }
  }

  const field = (key, label, multi, ph) => (
    <label className="flex flex-col gap-1">
      <span className="font-label-md text-label-md text-outline font-semibold">{label}</span>
      {multi ? (
        <textarea
          rows={3}
          value={form[key]}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          placeholder={ph}
          className="px-3 py-2 rounded-lg bg-surface-container-low text-on-surface font-body-md border border-card-border/60 focus:ring-2 focus:ring-primary/20 outline-none resize-y"
        />
      ) : (
        <input
          value={form[key]}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          placeholder={ph}
          className="h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md border border-card-border/60 focus:ring-2 focus:ring-primary/20 outline-none"
        />
      )}
    </label>
  )

  const nom = p.nom || [p.prenom, p.nomFamille].filter(Boolean).join(' ') || 'Patient'
  const initials = nom.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

  return (
    <div className="flex flex-col gap-space-lg">
      {/* Identité */}
      <div className="bg-surface-container-lowest rounded-xl p-space-md sm:p-space-lg shadow-card border border-card-border/60 flex flex-col lg:flex-row lg:items-center justify-between gap-space-md">
        <div className="flex items-center gap-space-md min-w-0">
          <div className="relative flex-shrink-0">
            <div className="w-16 h-16 rounded-xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center font-headline-sm text-headline-sm font-bold">{initials}</div>
            {dossier.groupeSanguin && (
              <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded-md bg-error text-on-error font-label-sm text-label-sm font-bold">{dossier.groupeSanguin}</span>
            )}
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <h1 className="font-headline-md text-headline-md text-on-surface font-semibold truncate">{nom}</h1>
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-body-md text-body-md text-outline">
              {p.dateNaissance && (
                <span className="flex items-center gap-1">
                  <Icon name="cake" size={16} /> {p.age ? `${p.age} ans · ` : ''}{fmtDate(p.dateNaissance)}
                </span>
              )}
              {p.cin && (
                <span className="flex items-center gap-1">
                  <Icon name="badge" size={16} /> CIN {p.cin}
                </span>
              )}
              {p.telephone && (
                <span className="flex items-center gap-1">
                  <Icon name="call" size={16} /> {p.telephone}
                </span>
              )}
            </div>
            {allergies.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-1">
                {allergies.map((a, i) => (
                  <span key={i} className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-error-container text-on-error-container font-label-md text-label-md font-semibold">
                    <Icon name="warning" size={16} /> Allergie : {a}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-col items-start lg:items-end gap-2">
          <span className="font-label-sm text-label-sm text-outline">
            {dossier.dateMiseAJour ? `Mis à jour le ${fmtDate(dossier.dateMiseAJour)}` : dossier.dateCreation ? `Ouvert le ${fmtDate(dossier.dateCreation)}` : 'Dossier pas encore renseigné'}
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={() => window.print()} title="Imprimer" className="p-2 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface-variant border border-card-border/60 cursor-pointer">
              <Icon name="print" size={20} />
            </button>
            {doctorView && !editing && (
              <button type="button" onClick={startEdit} className="h-10 px-4 rounded-lg bg-primary text-on-primary font-body-md-medium flex items-center gap-2 cursor-pointer">
                <Icon name="edit" size={18} /> Mettre à jour le dossier
              </button>
            )}
          </div>
        </div>
      </div>

      {doctorView && pending.length > 0 && (
        <Card icon="pending_actions" title="Rapports IA à valider">
          <ul className="flex flex-col gap-2">
            {pending.map((r) => (
              <li key={r.rapportId} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-tertiary-fixed/40 border border-card-border/40">
                <span className="font-body-md text-body-md text-on-surface">
                  {fmtDate(r.date)}{r.heureDebut ? ` à ${r.heureDebut}` : ''} · {[r.medecinNom && `Dr ${r.medecinNom}`, spec(r.specialite)].filter(Boolean).join(' · ')}
                  {r.urgence && <span className="ml-2 font-label-sm text-label-sm text-outline">Urgence : {r.urgence}</span>}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate(`/ai-report?rdv=${encodeURIComponent(r.rendezVousId)}`)}
                  className="flex items-center gap-1 font-label-md text-label-md text-primary font-semibold cursor-pointer hover:underline"
                >
                  Ouvrir le rapport <Icon name="arrow_forward" size={16} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {editing ? (
        <form onSubmit={save} className="p-space-md sm:p-space-lg rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60 flex flex-col gap-space-sm">
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold flex items-center gap-2">
            <Icon name="edit_note" size={22} className="text-primary" /> Mise à jour du dossier
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-space-sm">
            {field('groupeSanguin', 'Groupe sanguin', false, 'ex. O+')}
            {field('allergies', 'Allergies (une par ligne)', true, 'ex. Pénicilline')}
            {field('antecedents', 'Antécédents (un par ligne)', true, 'ex. Appendicectomie (2012)')}
            {field('maladiesChroniques', 'Maladies chroniques (une par ligne)', true, 'ex. Hypertension artérielle')}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="font-label-md text-label-md text-outline font-semibold">Traitements en cours</span>
            <PrescriptionEditor lines={form.traitementsEnCours} onChange={(t) => setForm((f) => ({ ...f, traitementsEnCours: t }))} />
          </div>
          {error && <ErrorBox message={error} />}
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setEditing(false)} className="h-10 px-4 rounded-lg bg-surface-container-low text-on-surface border border-card-border/60 cursor-pointer">
              Annuler
            </button>
            <button type="submit" disabled={saving} className="h-10 px-4 rounded-lg bg-primary text-on-primary font-body-md-medium flex items-center gap-2 disabled:opacity-60 cursor-pointer">
              {saving ? <span className="h-4 w-4 rounded-full border-2 border-on-primary border-t-transparent animate-spin" /> : <Icon name="save" size={18} />}
              Enregistrer
            </button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-space-lg items-start">
          <div className="xl:col-span-5 flex flex-col gap-space-lg">
            <Card icon="pill" title="Traitements en cours" right={<span className="font-label-sm text-label-sm text-outline">{traitements.length} actif(s)</span>}>
              <TreatmentList items={traitements} empty="Aucun traitement en cours." />
            </Card>
            <Card icon="clinical_notes" title="Antécédents & maladies chroniques">
              <div className="flex flex-col gap-1.5">
                <span className="font-label-md text-label-md text-outline font-semibold uppercase tracking-wide">Maladies chroniques</span>
                <Chips items={lines(dossier.maladiesChroniques)} tone="warn" empty="Aucune maladie chronique renseignée." />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="font-label-md text-label-md text-outline font-semibold uppercase tracking-wide">Antécédents</span>
                <Chips items={lines(dossier.antecedents)} empty="Aucun antécédent renseigné." />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="font-label-md text-label-md text-outline font-semibold uppercase tracking-wide">Allergies</span>
                <Chips items={allergies} tone="danger" empty="Aucune allergie connue." />
              </div>
            </Card>
          </div>

          <div className="xl:col-span-7">
            <Card icon="history_edu" title="Consultations" right={<span className="font-label-sm text-label-sm text-outline">{consultations.length} consultation(s) validée(s)</span>}>
              {consultations.length === 0 ? (
                <p className="font-body-md text-body-md text-on-surface-variant">
                  {doctorView ? 'Aucune consultation validée pour le moment.' : 'Vos consultations apparaîtront ici une fois validées par votre médecin.'}
                </p>
              ) : (
                <ol className="flex flex-col gap-3">
                  {consultations.map((c) => (
                    <Consultation key={c.rapportId} c={c} doctorView={doctorView} />
                  ))}
                </ol>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ page

export function PatientDossierPage({ onNavigate, mode = 'doctor' }) {
  const patientMode = mode === 'patient'
  const [patientId, setPatientId] = useState(readId)
  const [dossier, setDossier] = useState(null)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(false)

  // La route reste /patient quand seul ?id= change : on suit l'historique nous-mêmes.
  useEffect(() => {
    const sync = () => setPatientId(readId())
    window.addEventListener('popstate', sync)
    window.addEventListener('locationchange', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener('locationchange', sync)
    }
  }, [])

  const open = useCallback((id) => {
    window.history.pushState({}, '', id ? `/patient?id=${encodeURIComponent(id)}` : '/patient')
    setPatientId(id)
  }, [])

  useEffect(() => {
    if (!patientMode && !patientId) return
    let alive = true
    setDossier(null)
    setError('')
    const url = patientMode ? '/api/patient/dossier' : `/api/medecins/patients/${encodeURIComponent(patientId)}/dossier`
    apiFetch(url)
      .then((d) => alive && setDossier(d))
      .catch((e) => {
        if (!alive) return
        setError(
          e.status === 403
            ? "Ce patient n'a aucun rendez-vous avec vous : son dossier n'est pas accessible."
            : e.status === 404
              ? 'Patient introuvable.'
              : e.message || 'Impossible de charger le dossier.',
        )
      })
    return () => {
      alive = false
    }
  }, [patientMode, patientId])

  const breadcrumbs = patientMode
    ? [{ label: 'Mon dossier médical' }]
    : [
        { label: 'Dossiers patients', onClick: patientId ? () => open(null) : undefined },
        ...(patientId && dossier?.patient ? [{ label: dossier.patient.nom || 'Patient' }] : []),
      ]

  let body
  if (!patientMode && !patientId) body = <PatientList onOpen={open} />
  else if (error) body = <ErrorBox message={error} />
  else if (!dossier) body = <Spinner label="Chargement du dossier…" />
  else
    body = (
      <DossierView
        dossier={dossier}
        doctorView={!patientMode}
        onNavigate={onNavigate}
        onSaved={(d) => {
          setDossier(d)
          setToast(true)
        }}
      />
    )

  return (
    <div className="flex flex-col w-full gap-space-lg pb-12">
      <Breadcrumbs items={breadcrumbs} />
      {body}
      <Toast visible={toast} onClose={() => setToast(false)} title="Dossier mis à jour" message="Les informations du dossier médical ont été enregistrées." />
    </div>
  )
}

export default PatientDossierPage
