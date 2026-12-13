import { StatusBar } from 'expo-status-bar'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, SafeAreaView, Text, View } from 'react-native'
import { clearSession, loadSession, saveSession } from './src/api'
import { ChatScreen } from './src/screens/ChatScreen'
import { RendezVousScreen } from './src/screens/RendezVousScreen'
import { ScanScreen } from './src/screens/ScanScreen'
import { VerifyScreen } from './src/screens/VerifyScreen'
import { VoiceCallScreen } from './src/screens/VoiceCallScreen'
import { C, s } from './src/theme'

// Parcours patient : scan CIN -> vérification -> connexion/inscription -> assistant IA -> rendez-vous
export default function App() {
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState(null)
  const [scan, setScan] = useState(null)
  const [tab, setTab] = useState('chat')
  const [call, setCall] = useState(null) // { sessionId } pendant un appel vocal

  useEffect(() => {
    loadSession().then((sess) => {
      setSession(sess)
      setReady(true)
    })
  }, [])

  const logout = useCallback(async () => {
    await clearSession()
    setSession(null)
    setScan(null)
    setCall(null)
    setTab('chat')
  }, [])

  async function onAuthenticated(res) {
    const sess = { token: res.token, patientId: res.patientId, nom: res.nom, created: res.created }
    await saveSession(sess)
    setSession(sess)
    setScan(null)
  }

  if (!ready) {
    return (
      <View style={[s.screen, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={C.teal} size="large" />
      </View>
    )
  }

  return (
    <SafeAreaView style={[s.screen, { paddingTop: Platform.OS === 'android' ? 32 : 0 }]}>
      <StatusBar style="dark" />
      {session && !call && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#E3ECEB' }}>
          <View>
            <Text style={{ fontSize: 12, color: C.muted }}>{session.created ? 'Dossier créé ✓' : 'Connecté'}</Text>
            <Text style={{ fontSize: 16, fontWeight: '700', color: C.ink }}>{session.nom}</Text>
          </View>
          <Pressable onPress={logout}>
            <Text style={{ color: C.teal, fontWeight: '600' }}>Déconnexion</Text>
          </Pressable>
        </View>
      )}

      <View style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
        {!session && !scan && <ScanScreen onScanned={setScan} />}
        {!session && scan && <VerifyScreen scan={scan} onAuthenticated={onAuthenticated} onBack={() => setScan(null)} />}
        {/* Le chat reste monté pendant l'appel pour conserver la conversation */}
        {session && tab === 'chat' && (
          <View style={{ flex: 1, display: call ? 'none' : 'flex' }}>
            <ChatScreen session={session} onUnauthorized={logout} onCall={(sessionId) => setCall({ sessionId })} />
          </View>
        )}
        {session && call && (
          <VoiceCallScreen session={session} sessionId={call.sessionId} onClose={() => setCall(null)} onUnauthorized={logout} />
        )}
        {session && !call && tab === 'rdv' && <RendezVousScreen session={session} onUnauthorized={logout} />}
      </View>

      {session && !call && (
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: '#E3ECEB', backgroundColor: '#fff' }}>
          {[['chat', '💬', 'Assistant'], ['rdv', '📅', 'Mes rendez-vous']].map(([key, icon, label]) => (
            <Pressable key={key} onPress={() => setTab(key)} style={{ flex: 1, alignItems: 'center', paddingVertical: 10 }}>
              <Text style={{ fontSize: 18 }}>{icon}</Text>
              <Text style={{ fontSize: 12, fontWeight: tab === key ? '700' : '500', color: tab === key ? C.teal : C.muted }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </SafeAreaView>
  )
}
