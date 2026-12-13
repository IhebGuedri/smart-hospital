import React from 'react'
import { Icon } from './ui/Icon'

// Éditeur de lignes d'ordonnance : [{ medicament, dosage, posologie, duree }].
// Utilisé à la validation du rapport IA et dans le dossier médical (traitements en cours).

export const EMPTY_LINE = { medicament: '', dosage: '', posologie: '', duree: '' }

// Grille sur 6 colonnes : médicament sur toute la largeur, puis dosage / posologie / durée.
// Tient dans la colonne étroite du formulaire de validation comme dans le dossier.
const FIELDS = [
  ['medicament', 'Médicament', 'ex. Amoxicilline', 'col-span-5'],
  ['dosage', 'Dosage', '1 g', 'col-span-2'],
  ['posologie', 'Posologie', '2 fois / jour', 'col-span-2'],
  ['duree', 'Durée', '7 jours', 'col-span-2'],
]

const inputCls =
  'h-10 w-full px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md border border-card-border/60 focus:ring-2 focus:ring-primary/20 outline-none'

export function cleanLines(lines) {
  return (lines || [])
    .map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])))
    .filter((l) => l.medicament)
}

export function PrescriptionEditor({ lines, onChange, addLabel = 'Ajouter un médicament' }) {
  const update = (i, key, value) => onChange(lines.map((l, j) => (j === i ? { ...l, [key]: value } : l)))
  const remove = (i) => onChange(lines.filter((_, j) => j !== i))

  return (
    <div className="flex flex-col gap-2">
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-6 gap-2 p-2 rounded-lg border border-card-border/40 bg-surface-container-lowest">
          {FIELDS.map(([key, label, ph, span], k) => (
            <React.Fragment key={key}>
            <label className={`flex flex-col gap-0.5 min-w-0 ${span}`}>
              <span className="font-label-sm text-label-sm text-outline">{label}</span>
              <input value={l[key] || ''} onChange={(e) => update(i, key, e.target.value)} placeholder={ph} className={inputCls} />
            </label>
            {k === 0 && (
              <button
                type="button"
                onClick={() => remove(i)}
                title="Retirer"
                aria-label={`Retirer ${l.medicament || 'la ligne'}`}
                className="col-span-1 self-end h-10 flex items-center justify-center rounded-lg text-outline hover:text-error hover:bg-error-container/40 cursor-pointer"
              >
                <Icon name="delete" size={20} />
              </button>
            )}
            </React.Fragment>
          ))}
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...lines, { ...EMPTY_LINE }])}
        className="self-start flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-primary font-label-md text-label-md font-semibold cursor-pointer border border-card-border/50"
      >
        <Icon name="add" size={18} /> {addLabel}
      </button>
    </div>
  )
}

export function TreatmentList({ items, empty = 'Aucun traitement.' }) {
  if (!items?.length) return <p className="font-body-md text-body-md text-on-surface-variant">{empty}</p>
  return (
    <ul className="flex flex-col gap-2">
      {items.map((t, i) => (
        <li key={i} className="p-3 rounded-lg bg-surface-container-low border border-card-border/40 flex items-start gap-2.5">
          <Icon name="pill" size={20} className="text-primary mt-0.5 flex-shrink-0" />
          <div className="flex flex-col min-w-0">
            <span className="font-body-md-medium text-body-md-medium text-on-surface font-semibold">
              {[t.medicament, t.dosage].filter(Boolean).join(' ')}
            </span>
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              {[t.posologie, t.duree && `pendant ${t.duree}`].filter(Boolean).join(' · ') || '—'}
            </span>
            {(t.medecin || t.date) && (
              <span className="font-label-sm text-label-sm text-outline">
                Prescrit{t.medecin ? ` par Dr ${t.medecin}` : ''}{t.date ? ` le ${new Date(`${t.date}T00:00:00`).toLocaleDateString('fr-FR')}` : ''}
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}
