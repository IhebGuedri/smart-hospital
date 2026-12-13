import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { cancelRendezVous, myRendezVous } from '../api'
import { C, s } from '../theme'

const STATUT = {
  EN_ATTENTE: { label: 'En attente', bg: '#FFF6E5', fg: '#8A5A00' },
  CONFIRME: { label: 'Confirmé', bg: '#DFF1EE', fg: '#186464' },
  URGENCE_IA: { label: 'Urgence signalée', bg: '#FCEDEC', fg: '#B3261E' },
  ANNULE: { label: 'Annulé', bg: '#EEF0F0', fg: '#5F7C7E' },
}

function confirm(message) {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(message))
  return new Promise((resolve) =>
    Alert.alert('Annuler le rendez-vous', message, [
      { text: 'Non', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Oui, annuler', style: 'destructive', onPress: () => resolve(true) },
    ]),
  )
}

export function RendezVousScreen({ session, onUnauthorized }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      setItems(await myRendezVous(session.token))
    } catch (e) {
      if (e.status === 401 || e.status === 403) return onUnauthorized()
      setError(e.message)
    }
  }, [session.token, onUnauthorized])

  useEffect(() => {
    load()
  }, [load])

  async function cancel(r) {
    if (!(await confirm(`Annuler le rendez-vous du ${r.date} à ${r.heureDebut} avec Dr ${r.doctorNom} ?`))) return
    try {
      await cancelRendezVous(session.token, r.id)
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const upcoming = (items || []).filter((r) => r.statut !== 'ANNULE' && r.date >= today)
  const past = (items || []).filter((r) => !upcoming.includes(r))

  return (
    <ScrollView
      contentContainerStyle={{ padding: 20, gap: 12 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false) }} />}
    >
      <Text style={s.h1}>Mes rendez-vous</Text>
      {error ? <Text style={s.error}>{error}</Text> : null}
      {items === null && !error && <ActivityIndicator color={C.teal} />}
      {items && upcoming.length === 0 && <Text style={s.p}>Aucun rendez-vous à venir. Utilisez l'assistant pour en prendre un.</Text>}
      {[...upcoming, ...past].map((r) => {
        const st = STATUT[r.statut] || STATUT.EN_ATTENTE
        const isUpcoming = upcoming.includes(r)
        return (
          <View key={r.id} style={[s.card, { gap: 6, opacity: isUpcoming ? 1 : 0.6 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={s.h2}>Dr {r.doctorNom}</Text>
              <Text style={{ backgroundColor: st.bg, color: st.fg, fontWeight: '700', fontSize: 12, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' }}>{st.label}</Text>
            </View>
            <Text style={{ color: C.ink, fontSize: 15 }}>{r.date.split('-').reverse().join('/')} · {r.heureDebut} – {r.heureFin}</Text>
            <Text style={s.p} numberOfLines={3}>{r.motif}</Text>
            {r.lieuExamen ? <Text style={[s.p, { fontSize: 13 }]}>📍 {r.lieuExamen}</Text> : null}
            {isUpcoming && (
              <Pressable onPress={() => cancel(r)} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                <Text style={{ color: C.danger, fontWeight: '600' }}>Annuler</Text>
              </Pressable>
            )}
          </View>
        )
      })}
    </ScrollView>
  )
}
