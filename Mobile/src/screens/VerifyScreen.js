import { useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { authWithCin } from '../api'
import { C, isArabic, s } from '../theme'

const isoToFr = (iso) => (iso ? iso.split('-').reverse().join('/') : '')
function frToIso(fr) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(fr.trim())
  if (!m) return null
  const [, d, mo, y] = m
  const dt = new Date(Number(y), Number(mo) - 1, Number(d))
  if (dt.getDate() !== Number(d) || dt.getMonth() !== Number(mo) - 1 || dt > new Date()) return null
  return `${y}-${mo}-${d}`
}

function Field({ label, value, onChange, warn, ...props }) {
  const rtl = isArabic(value)
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        style={[s.input, warn && { borderColor: '#E0A100', backgroundColor: C.warnBg }, rtl && { textAlign: 'right', writingDirection: 'rtl' }]}
        placeholderTextColor="#8AA1A3"
        {...props}
      />
      {warn ? <Text style={{ color: C.warn, fontSize: 13, marginTop: 4 }}>À vérifier : la lecture automatique n'est pas sûre.</Text> : null}
    </View>
  )
}

// Étape 2 : le patient relit les champs lus par l'OCR, puis connexion / création du dossier.
export function VerifyScreen({ scan, onAuthenticated, onBack }) {
  const f = scan.fields
  const warn = new Set(scan.warnings)
  const [form, setForm] = useState({
    cin: f.cin || '',
    prenom: f.prenom || '',
    nom: f.nom || '',
    dateNaissance: isoToFr(f.dateNaissance),
    lieuNaissance: f.lieuNaissance || '',
    filiation: f.filiation || '',
    telephone: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (v) => setForm((p) => ({ ...p, [k]: v }))

  async function submit() {
    setError('')
    const cin = form.cin.replace(/\D/g, '')
    if (cin.length !== 8) return setError('Le numéro de CIN doit contenir 8 chiffres.')
    const iso = form.dateNaissance ? frToIso(form.dateNaissance) : null
    if (form.dateNaissance && !iso) return setError('Date de naissance invalide (JJ/MM/AAAA).')
    if (!form.nom.trim() && !form.prenom.trim()) return setError('Indiquez au moins votre nom ou prénom.')
    setBusy(true)
    try {
      const res = await authWithCin({ ...form, cin, dateNaissance: iso })
      onAuthenticated(res)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
      <View>
        <Text style={s.h1}>Vérifiez vos informations</Text>
        <Text style={[s.p, { marginTop: 6 }]}>Lues automatiquement sur votre CIN. Corrigez si besoin.</Text>
      </View>
      <View style={[s.card, { gap: 14 }]}>
        <Field label="Numéro de CIN *" value={form.cin} onChange={set('cin')} warn={warn.has('cin')} keyboardType="number-pad" maxLength={8} />
        <Field label="Prénom (الإسم) *" value={form.prenom} onChange={set('prenom')} warn={warn.has('prenom')} />
        <Field label="Nom (اللقب) *" value={form.nom} onChange={set('nom')} warn={warn.has('nom')} />
        <Field label="Date de naissance" value={form.dateNaissance} onChange={set('dateNaissance')} warn={warn.has('dateNaissance')} placeholder="JJ/MM/AAAA" keyboardType="numbers-and-punctuation" />
        <Field label="Lieu de naissance (مكانها)" value={form.lieuNaissance} onChange={set('lieuNaissance')} />
        <Field label="Filiation (بن / بنت)" value={form.filiation} onChange={set('filiation')} />
        <Field label="Téléphone (rappels)" value={form.telephone} onChange={set('telephone')} keyboardType="phone-pad" placeholder="+216 98 123 456" />
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Pressable style={[s.btn, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Valider et continuer</Text>}
      </Pressable>
      <Pressable style={s.btnGhost} onPress={onBack} disabled={busy}>
        <Text style={s.btnGhostText}>Reprendre la photo</Text>
      </Pressable>
    </ScrollView>
  )
}
