import React, { useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { apiFetch, setSession } from '@/lib/api'

// Durée de vie restante du JWT en millisecondes (lue dans le champ "exp", sans vérifier la signature).
function tokenLifetimeMs(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const { exp } = JSON.parse(atob(base64))
    return exp * 1000 - Date.now()
  } catch {
    return 55 * 60 * 1000
  }
}

const ACCOUNTS = {
  praticien: { email: 'dr.bensalah@hopital-intelligent.tn' }, // exemple affiché dans le champ e-mail
  patient: { cin: '08765432' },
}

const css = `
@import url('https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,500;8..60,600&family=Public+Sans:wght@400;500;600&display=swap');
.lp { font-family: 'Public Sans', system-ui, sans-serif; }
.lp-serif { font-family: 'Source Serif 4', Georgia, serif; }
.lp-ecg { stroke-dasharray: 1400; stroke-dashoffset: 1400; animation: lp-draw 2.6s ease-out .2s forwards; }
@keyframes lp-draw { to { stroke-dashoffset: 0; } }
.lp-field:focus-visible, .lp-btn:focus-visible, .lp-tab:focus-visible, .lp-link:focus-visible {
  outline: 3px solid #5CC4B8; outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) { .lp-ecg { animation: none; stroke-dashoffset: 0; } }
`

export function LoginPage({ onNavigate }) {
  const [role, setRole] = useState('praticien')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [cin, setCin] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [status, setStatus] = useState('idle') // 'idle' | 'loading' | 'success'
  const [error, setError] = useState('')

  const handleRoleChange = (newRole) => {
    setRole(newRole)
    setError('')
    setStatus('idle')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (status !== 'idle') return
    setStatus('loading')
    setError('')
    try {
      let endpoint
      let body
      if (role === 'patient') {
        if (!cin.trim()) {
          setError('Veuillez saisir votre numéro de CIN.')
          setStatus('idle')
          return
        }
        endpoint = '/api/auth/login/patient'
        body = { cin: cin.trim() }
      } else {
        if (!email.trim() || !password) {
          setError('Veuillez renseigner votre email et mot de passe.')
          setStatus('idle')
          return
        }
        endpoint = '/api/auth/login/staff'
        body = { email: email.trim(), password }
      }

      const data = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      // Le backend renvoie { role, token } : on l'adapte au format du client.
      setSession({ accessToken: data.token, expiresIn: tokenLifetimeMs(data.token) })
      setStatus('success')
      setTimeout(() => onNavigate('/'), 700)
    } catch (err) {
      setError(err.message || 'Identifiants invalides. Vérifiez vos informations et réessayez.')
      setStatus('idle')
    }
  }

  const isPro = role === 'praticien'

  const field =
    'lp-field w-full h-12 px-4 rounded-md bg-white text-[#0B2F33] text-[15px] placeholder-[#8AA1A3] border border-[#C9D8D8] hover:border-[#8FB1B1] focus:border-[#1F7A7A] transition-colors'

  return (
    <main className="lp min-h-screen w-full bg-[#EEF4F3] flex items-center justify-center p-3 sm:p-6">
      <style>{css}</style>

      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-[1.05fr_1fr] rounded-lg overflow-hidden shadow-[0_24px_60px_-28px_rgba(11,47,51,.45)]">
        {/* Panneau gauche : identité */}
        <section className="relative bg-[#0B2F33] text-white p-8 sm:p-12 flex flex-col justify-between min-h-[320px] lg:min-h-[680px] overflow-hidden">
          <div className="flex items-center gap-3 relative z-10">
            <div className="h-11 w-11 rounded-md bg-white flex items-center justify-center shrink-0">
              <img
                alt="Logo Hôpital Intelligent"
                className="h-7 w-auto object-contain"
                src="https://lh3.googleusercontent.com/aida-public/AB6AXuDhDl-zOMxD1gLUc2ohXl0dMAjaNnWxfvKkYM411zlRhboVPpsEpiAq_lt5P2NxjqZ1G3fuhP4joZ8-UkYpnh-CB9yIJVkqeoIXIUe70ZbXis9T-RQKRvEdqIexr9pbZb5S_pcgti-LgUDZERc0v6AB_XVTZrRRZBFEjSBvZz5kIhzVtPf8buWwv8qR7nrMiUO-Lk6sBmHCtFn-FQOKqorPeRYlJINlNQfcnwR60SM7LR0IqI3ZUL5B"
              />
            </div>
            <div className="leading-tight">
              <p className="font-semibold text-[17px]">Hôpital Intelligent</p>
              <p className="text-[13px] text-[#9FD6CF]">Système d'information hospitalier</p>
            </div>
          </div>

          <div className="relative z-10 my-10 lg:my-0 max-w-md">
            <h1 className="lp-serif text-[32px] sm:text-[40px] leading-[1.12] font-semibold">
              Chaque donnée de santé mérite un regard attentif.
            </h1>
            <p className="mt-5 text-[15px] leading-relaxed text-[#B9D3D1]">
              Une plateforme clinique unifiée pour les équipes soignantes et le suivi des parcours de soins.
            </p>
          </div>

          <p className="relative z-10 text-[13px] text-[#8FB8B5]">
            Espace sécurisé, hébergement certifié HDS
          </p>

          {/* Tracé ECG : l'élément mémorable */}
          <svg
            aria-hidden="true"
            className="absolute left-0 right-0 bottom-24 w-full h-40 opacity-90"
            viewBox="0 0 600 160"
            preserveAspectRatio="none"
            fill="none"
          >
            <path
              className="lp-ecg"
              d="M0 90 H120 L140 90 L155 40 L175 135 L195 20 L212 90 H300 L318 90 L330 70 L345 90 H430 L448 90 L462 45 L482 130 L500 25 L516 90 H600"
              stroke="#5CC4B8"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </section>

        {/* Panneau droit : formulaire */}
        <section className="bg-white p-8 sm:p-12 flex flex-col justify-center">
          <div className="w-full max-w-sm mx-auto">
            <h2 className="lp-serif text-[30px] font-semibold text-[#0B2F33]">Bienvenue</h2>
            <p className="mt-1.5 text-[15px] text-[#4E6E70]">Connectez-vous à votre espace médical.</p>

            <div role="tablist" aria-label="Type de compte" className="mt-7 grid grid-cols-2 border-b border-[#D6E3E2]">
              {[
                ['praticien', 'stethoscope', 'Praticien'],
                ['patient', 'person', 'Patient'],
              ].map(([key, icon, label]) => {
                const active = role === key
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleRoleChange(key)}
                    className={`lp-tab flex items-center justify-center gap-2 py-3 text-[15px] -mb-px border-b-2 transition-colors cursor-pointer ${
                      active
                        ? 'border-[#1F7A7A] text-[#0B2F33] font-semibold'
                        : 'border-transparent text-[#6B8587] hover:text-[#0B2F33]'
                    }`}
                  >
                    <Icon name={icon} size={18} />
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>

            <form className="mt-7 space-y-5" onSubmit={handleSubmit}>
              {role === 'patient' ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[14px] font-medium text-[#0B2F33]" htmlFor="patient-cin">
                      Numéro de CIN
                    </label>
                    <span className="text-[12px] text-[#5F7C7E]">Carte d'Identité</span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8AA1A3] pointer-events-none">
                      <Icon name="badge" size={19} />
                    </span>
                    <input
                      className={`${field} pl-10 font-mono`}
                      id="patient-cin"
                      name="cin"
                      type="text"
                      autoComplete="off"
                      required
                      placeholder="ex: 08765432"
                      value={cin}
                      onChange={(e) => setCin(e.target.value)}
                    />
                  </div>
                  <p className="text-[12px] text-[#6B8587]">
                    Saisissez uniquement votre numéro de CIN pour vous identifier et accéder à vos dossiers.
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="text-[14px] font-medium text-[#0B2F33]" htmlFor="clinical-email">
                      Email professionnel
                    </label>
                    <input
                      className={field}
                      id="clinical-email"
                      name="email"
                      type="email"
                      autoComplete="username"
                      required
                      placeholder={ACCOUNTS.praticien.email}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[14px] font-medium text-[#0B2F33]" htmlFor="clinical-password">
                        Mot de passe
                      </label>
                      <button
                        type="button"
                        onClick={() => setError("Mot de passe oublié : contactez l'administrateur de l'hôpital pour le réinitialiser.")}
                        className="lp-link text-[13px] text-[#1F7A7A] hover:underline rounded-sm"
                      >
                        Mot de passe oublié ?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        className={`${field} pr-12`}
                        id="clinical-password"
                        name="password"
                        autoComplete="current-password"
                        required
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Votre mot de passe"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="lp-link absolute inset-y-0 right-0 w-12 flex items-center justify-center text-[#6B8587] hover:text-[#0B2F33] rounded-md"
                      >
                        <Icon name={showPassword ? 'visibility_off' : 'visibility'} size={20} />
                      </button>
                    </div>
                  </div>
                </>
              )}

              {error && (
                <p role="alert" className="text-[14px] text-[#B3261E] bg-[#FCEDEC] border border-[#F2C4C1] rounded-md px-3.5 py-2.5">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={status !== 'idle'}
                className={`lp-btn w-full h-12 rounded-md text-[15px] font-semibold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-wait ${
                  status === 'success' ? 'bg-[#16795A]' : 'bg-[#1F7A7A] hover:bg-[#186464]'
                }`}
              >
                {status === 'loading' ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    <span>Vérification en cours…</span>
                  </>
                ) : status === 'success' ? (
                  <>
                    <Icon name="check_circle" size={19} />
                    <span>Connecté, redirection…</span>
                  </>
                ) : (
                  <span>{isPro ? "Ouvrir l'espace médical" : 'Ouvrir mon espace patient'}</span>
                )}
              </button>
            </form>

            <p className="mt-8 pt-5 border-t border-[#E3ECEB] text-[14px] text-[#4E6E70] text-center">
              Nouveau patient ?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="lp-link text-[#1F7A7A] font-semibold hover:underline rounded-sm cursor-pointer"
              >
                Créer mon dossier
              </button>
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}

export default LoginPage