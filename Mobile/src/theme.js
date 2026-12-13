import { StyleSheet } from 'react-native'

// Mêmes couleurs que le front web (LoginPage / PatientRegisterPage)
export const C = {
  ink: '#0B2F33',
  teal: '#1F7A7A',
  tealDark: '#186464',
  mint: '#5CC4B8',
  bg: '#EEF4F3',
  card: '#FFFFFF',
  line: '#C9D8D8',
  soft: '#F3F8F7',
  muted: '#5F7C7E',
  danger: '#B3261E',
  dangerBg: '#FCEDEC',
  warnBg: '#FFF6E5',
  warn: '#8A5A00',
}

export const isArabic = (s) => /[؀-ۿ]/.test(s || '')

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 18, borderWidth: 1, borderColor: '#E3ECEB' },
  h1: { fontSize: 26, fontWeight: '700', color: C.ink },
  h2: { fontSize: 18, fontWeight: '700', color: C.ink },
  p: { fontSize: 15, color: C.muted, lineHeight: 22 },
  label: { fontSize: 14, fontWeight: '600', color: C.ink, marginBottom: 6 },
  input: {
    minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 14,
    fontSize: 16, color: C.ink, backgroundColor: '#fff',
  },
  btn: { height: 52, borderRadius: 10, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  btnGhost: { height: 52, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, backgroundColor: '#fff' },
  btnGhostText: { color: C.ink, fontSize: 16, fontWeight: '600' },
  error: { color: C.danger, backgroundColor: C.dangerBg, borderRadius: 8, padding: 12, fontSize: 14 },
})
