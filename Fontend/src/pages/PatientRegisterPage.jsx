import React, { useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { apiFetch, setSession } from '@/lib/api'

// "14/06/1988" -> { iso: "1988-06-14", age: 38 } (ou null si la date est invalide)
function parseBirthDate(value) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim())
  if (!m) return null
  const [, dd, mm, yyyy] = m
  const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd))
  const valid =
    d.getFullYear() === Number(yyyy) && d.getMonth() === Number(mm) - 1 && d.getDate() === Number(dd)
  if (!valid || d > new Date()) return null
  const now = new Date()
  let age = now.getFullYear() - d.getFullYear()
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) age -= 1
  return { iso: `${yyyy}-${mm}-${dd}`, age }
}

const css = `
@import url('https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,500;8..60,600&family=Public+Sans:wght@400;500;600&display=swap');
.rg { font-family: 'Public Sans', system-ui, sans-serif; }
.rg-serif { font-family: 'Source Serif 4', Georgia, serif; }
.rg-field:focus-visible, .rg-btn:focus-visible, .rg-link:focus-visible, .rg-chip:focus-within {
  outline: 3px solid #5CC4B8; outline-offset: 2px;
}
`

const INPUT =
  'rg-field w-full h-11 px-3.5 rounded-md bg-white text-[#0B2F33] text-[15px] placeholder-[#8AA1A3] border border-[#C9D8D8] hover:border-[#8FB1B1] focus:border-[#1F7A7A] transition-colors'

const CONDITIONS = [
  { key: 'diabetes', label: 'Diabète' },
  { key: 'hypertension', label: 'Hypertension ou maladie cardiovasculaire' },
  { key: 'allergies', label: 'Allergies médicamenteuses' },
  { key: 'asthma', label: 'Asthme' },
]

const STEPS = ['Identifiants', 'Identité et contact', 'Antécédents et accords']

function Field({ id, label, required, hint, className = '', ...props }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-[14px] font-medium text-[#0B2F33] mb-1.5">
        {label}
        {required && <span className="text-[#B3261E]"> *</span>}
      </label>
      <input id={id} name={id} required={required} className={INPUT} {...props} />
      {hint && <p className="mt-1.5 text-[13px] text-[#5F7C7E]">{hint}</p>}
    </div>
  )
}

function Section({ title, note, children }) {
  return (
    <fieldset className="space-y-4">
      <legend className="w-full flex items-baseline justify-between pb-2 mb-1 border-b border-[#E3ECEB]">
        <span className="rg-serif text-[20px] font-semibold text-[#0B2F33]">{title}</span>
        {note && <span className="text-[13px] text-[#5F7C7E]">{note}</span>}
      </legend>
      {children}
    </fieldset>
  )
}

export function PatientRegisterPage({ onNavigate }) {
  const [formData, setFormData] = useState({
    fullName: '',
    birthDate: '',
    cin: '',
    phone: '',
    sexe: '',
    address: '12 Rue des Oliviers',
    city: 'Tunis, 1002',
    emergencyName: 'Sarah Trabelsi',
    emergencyPhone: '+216 98 654 321',
    diabetes: false,
    hypertension: true,
    allergies: true,
    asthma: false,
    deferHistory: true,
    acceptTerms: true,
    acceptAiConsent: true,
  })
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  // Champs lus sur la CIN (OCR) : prénom / nom séparés, lieu, filiation
  const [ocr, setOcr] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [scanMsg, setScanMsg] = useState('')

  const handleCinPhoto = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setScanning(true)
    setScanMsg('')
    setError('')
    try {
      const form = new FormData()
      form.append('image', file)
      const res = await fetch('/ai/ocr/cin', { method: 'POST', body: form })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Lecture de la CIN impossible.')
      const f = data.fields
      setOcr(f)
      setFormData((prev) => ({
        ...prev,
        fullName: `${f.prenom} ${f.nom}`.trim() || prev.fullName,
        cin: f.cin || prev.cin,
        birthDate: f.dateNaissance ? f.dateNaissance.split('-').reverse().join('/') : prev.birthDate,
        // Filiation de la CIN : « بنت … » = fille de, « بن … » = fils de
        sexe: /بنت/.test(f.filiation || '') ? 'F' : /(^|\s)بن(\s|$)/.test(f.filiation || '') ? 'M' : prev.sexe,
      }))
      setScanMsg(
        data.warnings.length
          ? 'CIN lue. Vérifiez les champs surlignés : la lecture n’est pas sûre.'
          : 'CIN lue. Vérifiez les informations avant de valider.',
      )
      setOcr({ ...f, warnings: data.warnings })
    } catch (err) {
      setScanMsg('')
      setError(err.message || 'Service de lecture indisponible.')
    } finally {
      setScanning(false)
    }
  }

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (submitted) return

    const birth = parseBirthDate(formData.birthDate)
    if (!birth) {
      setError('Date de naissance invalide. Utilisez le format JJ/MM/AAAA.')
      return
    }

    setSubmitted(true)
    setError('')
    try {
      // Si le nom affiché est encore celui lu par l'OCR, on garde prénom / nom séparés.
      const fromOcr = ocr && formData.fullName.trim() === `${ocr.prenom} ${ocr.nom}`.trim()
      const data = await apiFetch('/api/auth/patient/cin', {
        method: 'POST',
        body: JSON.stringify({
          cin: formData.cin.trim(),
          prenom: fromOcr ? ocr.prenom : formData.fullName.trim(),
          nom: fromOcr ? ocr.nom : '',
          dateNaissance: birth.iso,
          lieuNaissance: ocr?.lieuNaissance || null,
          filiation: ocr?.filiation || null,
          telephone: formData.phone.trim() || null,
          sexe: formData.sexe || null,
        }),
      })
      // Le backend crée le dossier (ou retrouve la CIN) et renvoie directement un jeton.
      const exp = JSON.parse(atob(data.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp
      setSession({ accessToken: data.token, expiresIn: exp * 1000 - Date.now() })
      setTimeout(() => onNavigate('/assistant'), 600)
    } catch (err) {
      setError(err.message || "Inscription impossible. Réessayez.")
      setSubmitted(false)
    }
  }

  const current = 1 // index de l'étape en cours

  return (
    <div className="rg w-full min-h-screen bg-[#EEF4F3] px-3 py-6 sm:py-10">
      <style>{css}</style>

      <div className="w-full max-w-3xl mx-auto">
        <header className="flex items-center justify-between mb-5 px-1">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-md bg-white flex items-center justify-center shrink-0 border border-[#D6E3E2]">
              <img
                alt="Logo Hôpital Intelligent"
                className="h-7 w-auto object-contain"
                src="https://lh3.googleusercontent.com/aida-public/AB6AXuDhDl-zOMxD1gLUc2ohXl0dMAjaNnWxfvKkYM411zlRhboVPpsEpiAq_lt5P2NxjqZ1G3fuhP4joZ8-UkYpnh-CB9yIJVkqeoIXIUe70ZbXis9T-RQKRvEdqIexr9pbZb5S_pcgti-LgUDZERc0v6AB_XVTZrRRZBFEjSBvZz5kIhzVtPf8buWwv8qR7nrMiUO-Lk6sBmHCtFn-FQOKqorPeRYlJINlNQfcnwR60SM7LR0IqI3ZUL5B"
              />
            </div>
            <span className="font-semibold text-[17px] text-[#0B2F33] hidden sm:inline">Hôpital Intelligent</span>
          </div>
          <p className="text-[14px] text-[#4E6E70]">
            <span className="hidden sm:inline">Déjà inscrit ? </span>
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="rg-link font-semibold text-[#1F7A7A] hover:underline rounded-sm cursor-pointer"
            >
              Se connecter
            </button>
          </p>
        </header>

        <div className="bg-white rounded-lg overflow-hidden shadow-[0_24px_60px_-28px_rgba(11,47,51,.45)]">
          {/* Bandeau titre */}
          <div className="bg-[#0B2F33] text-white px-6 sm:px-10 py-7">
            <h1 className="rg-serif text-[28px] sm:text-[32px] leading-tight font-semibold">
              Créez votre dossier patient
            </h1>
            <p className="mt-2 text-[15px] text-[#B9D3D1] max-w-xl leading-relaxed">
              Ces informations servent à prendre vos rendez-vous et à suivre vos consultations. Vos données sont
              hébergées chez un hébergeur certifié HDS.
            </p>

            {/* Étapes : une vraie séquence */}
            <ol className="mt-6 grid grid-cols-3 gap-2" aria-label="Progression">
              {STEPS.map((label, i) => {
                const done = i < current
                const active = i === current
                return (
                  <li key={label} aria-current={active ? 'step' : undefined}>
                    <div
                      className={`h-1 rounded-full ${done || active ? 'bg-[#5CC4B8]' : 'bg-white/20'}`}
                    />
                    <div className="mt-2 flex items-center gap-1.5 text-[13px]">
                      {done ? (
                        <Icon name="check_circle" size={16} className="text-[#5CC4B8]" />
                      ) : (
                        <span
                          className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[11px] font-semibold ${
                            active ? 'bg-[#5CC4B8] text-[#0B2F33]' : 'bg-white/15 text-[#9FB8B6]'
                          }`}
                        >
                          {i + 1}
                        </span>
                      )}
                      <span className={active ? 'text-white font-semibold' : 'text-[#9FB8B6]'}>{label}</span>
                    </div>
                  </li>
                )
              })}
            </ol>
          </div>

          <form className="px-6 sm:px-10 py-8 space-y-9" onSubmit={handleSubmit}>
            <div className="rounded-lg border-2 border-dashed border-[#5CC4B8] bg-[#F3F8F7] p-5 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="h-12 w-12 rounded-md bg-white border border-[#D6E3E2] flex items-center justify-center shrink-0">
                <Icon name="badge" size={26} className="text-[#1F7A7A]" />
              </div>
              <div className="flex-1">
                <p className="text-[15px] font-semibold text-[#0B2F33]">Remplir avec ma carte d'identité</p>
                <p className="text-[13px] text-[#5F7C7E]">
                  Photo du recto de la CIN : nom, prénom, numéro et date de naissance sont lus automatiquement.
                </p>
                {scanMsg && <p className="mt-1 text-[13px] font-medium text-[#1F7A7A]">{scanMsg}</p>}
              </div>
              <label className={`rg-btn h-11 px-5 rounded-md text-[14px] font-semibold text-white bg-[#1F7A7A] hover:bg-[#186464] inline-flex items-center justify-center gap-2 cursor-pointer ${scanning ? 'opacity-60 pointer-events-none' : ''}`}>
                <Icon name={scanning ? 'hourglass_top' : 'photo_camera'} size={18} />
                <span>{scanning ? 'Lecture…' : 'Scanner la CIN'}</span>
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={handleCinPhoto} />
              </label>
            </div>

            <Section title="État civil" note="* obligatoire">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field id="fullName" label="Prénom et nom" required autoComplete="name" placeholder="Amine Trabelsi" value={formData.fullName} onChange={handleChange} />
                <Field id="birthDate" label="Date de naissance" required hint={ocr?.warnings?.includes('dateNaissance') ? 'À vérifier : date mal lue sur la CIN.' : undefined} placeholder="JJ/MM/AAAA" inputMode="numeric" value={formData.birthDate} onChange={handleChange} />
                <Field
                  id="cin"
                  label="CIN ou numéro de sécurité sociale"
                  required
                  placeholder="08765432"
                  hint={ocr?.warnings?.includes('cin') ? 'À vérifier : numéro mal lu sur la CIN (8 chiffres).' : 'Utilisé uniquement pour faire correspondre votre dossier médical.'}
                  value={formData.cin}
                  onChange={handleChange}
                />
                <Field
                  id="phone"
                  label="Téléphone mobile"
                  required
                  type="tel"
                  autoComplete="tel"
                  placeholder="+216 98 123 456"
                  hint="Vous y recevrez les rappels de rendez-vous par SMS."
                  value={formData.phone}
                  onChange={handleChange}
                />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="sexe" className="text-sm font-medium text-on-surface">Sexe *</label>
                  <select
                    id="sexe"
                    name="sexe"
                    required
                    value={formData.sexe}
                    onChange={handleChange}
                    className="h-11 rounded-lg border border-outline-variant bg-surface px-3 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="">Choisir…</option>
                    <option value="M">Homme</option>
                    <option value="F">Femme</option>
                  </select>
                  <span className="text-xs text-on-surface-variant">Utilisé par l'assistant médical (âge et sexe).</span>
                </div>
              </div>
            </Section>

            <Section title="Adresse et personne à prévenir">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field id="address" label="Adresse" autoComplete="street-address" placeholder="12 Rue des Oliviers" className="sm:col-span-2" value={formData.address} onChange={handleChange} />
                <Field id="city" label="Ville et code postal" autoComplete="address-level2" placeholder="Tunis, 1002" value={formData.city} onChange={handleChange} />
              </div>

              <div className="border-l-4 border-[#1F7A7A] bg-[#F3F8F7] rounded-r-md p-4">
                <p className="text-[14px] font-semibold text-[#0B2F33]">Personne de confiance</p>
                <p className="text-[13px] text-[#5F7C7E] mb-3">Contactée en cas d'urgence.</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field id="emergencyName" label="Nom complet" placeholder="Sarah Trabelsi" value={formData.emergencyName} onChange={handleChange} />
                  <Field id="emergencyPhone" label="Téléphone" type="tel" placeholder="+216 98 654 321" value={formData.emergencyPhone} onChange={handleChange} />
                </div>
              </div>
            </Section>

            <Section title="Antécédents médicaux" note="Facultatif">
              <p className="text-[14px] text-[#4E6E70]">Cochez ce qui vous concerne. Votre médecin complétera le reste.</p>
              <div className="flex flex-wrap gap-2">
                {CONDITIONS.map(({ key, label }) => {
                  const on = formData[key]
                  return (
                    <label
                      key={key}
                      className={`rg-chip inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-[14px] cursor-pointer border transition-colors ${
                        on
                          ? 'bg-[#DFF1EE] border-[#1F7A7A] text-[#0B2F33] font-medium'
                          : 'bg-white border-[#C9D8D8] text-[#3F5F61] hover:border-[#8FB1B1]'
                      }`}
                    >
                      <input type="checkbox" name={key} checked={on} onChange={handleChange} className="sr-only" />
                      <Icon name={on ? 'check' : 'add'} size={16} className="text-[#1F7A7A]" />
                      <span>{label}</span>
                    </label>
                  )
                })}
              </div>
              <label className="flex items-start gap-3 text-[14px] text-[#3F5F61] cursor-pointer">
                <input type="checkbox" name="deferHistory" checked={formData.deferHistory} onChange={handleChange} className="mt-0.5 h-4 w-4 accent-[#1F7A7A]" />
                <span>Je donnerai mes antécédents complets plus tard, avec mon médecin traitant.</span>
              </label>
            </Section>

            <Section title="Vos accords">
              <div className="space-y-4">
                <label className="flex items-start gap-3 text-[14px] text-[#0B2F33] leading-relaxed cursor-pointer">
                  <input type="checkbox" name="acceptTerms" checked={formData.acceptTerms} onChange={handleChange} required className="mt-1 h-4 w-4 accent-[#1F7A7A]" />
                  <span>
                    J'accepte les{' '}
                    <a className="rg-link text-[#1F7A7A] underline" href="#terms" onClick={(e) => e.preventDefault()}>
                      conditions d'utilisation
                    </a>{' '}
                    et le traitement de mes données de santé. <span className="text-[#B3261E]">*</span>
                  </span>
                </label>
                <label className="flex items-start gap-3 text-[14px] text-[#0B2F33] leading-relaxed cursor-pointer">
                  <input type="checkbox" name="acceptAiConsent" checked={formData.acceptAiConsent} onChange={handleChange} className="mt-1 h-4 w-4 accent-[#1F7A7A]" />
                  <span>
                    J'autorise l'assistant IA de l'hôpital à m'aider au pré-triage et à prioriser mes téléconsultations.
                    Un soignant valide toujours la décision.
                  </span>
                </label>
              </div>
            </Section>

            {error && (
              <p role="alert" className="text-[14px] text-[#B3261E] bg-[#FCEDEC] border border-[#F2C4C1] rounded-md px-3.5 py-2.5">
                {error}
              </p>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="rg-btn h-12 px-6 rounded-md text-[15px] font-medium text-[#0B2F33] border border-[#C9D8D8] hover:bg-[#F3F8F7] transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Icon name="arrow_back" size={18} />
                <span>Retour</span>
              </button>
              <button
                type="submit"
                disabled={submitted}
                className="rg-btn h-12 px-8 rounded-md text-[15px] font-semibold text-white bg-[#1F7A7A] hover:bg-[#186464] disabled:cursor-wait transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitted ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    <span>Création du dossier…</span>
                  </>
                ) : (
                  <span>Créer mon dossier</span>
                )}
              </button>
            </div>
          </form>

          <footer className="px-6 sm:px-10 py-4 bg-[#F3F8F7] border-t border-[#E3ECEB] flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-[13px] text-[#4E6E70]">
            <span className="inline-flex items-center gap-1.5"><Icon name="lock" size={15} className="text-[#1F7A7A]" />Chiffrement AES 256 bits</span>
            <span className="inline-flex items-center gap-1.5"><Icon name="verified" size={15} className="text-[#1F7A7A]" />Hébergeur certifié HDS</span>
            <span className="inline-flex items-center gap-1.5"><Icon name="shield" size={15} className="text-[#1F7A7A]" />Conforme RGPD</span>
          </footer>
        </div>
      </div>
    </div>
  )
}

export default PatientRegisterPage