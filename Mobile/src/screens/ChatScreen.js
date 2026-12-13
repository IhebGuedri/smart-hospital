import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { newSessionId, sendChat, streamChat } from '../api'
import { C, isArabic, s } from '../theme'

const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']
const fmt = (o) => {
  const d = new Date(`${o.date}T00:00:00`)
  return `${JOURS[d.getDay()]} ${o.date.slice(8)}/${o.date.slice(5, 7)} · ${o.heureDebut}`
}

// Rendu minimal du **gras** renvoyé par l'agent
function Rich({ text, style }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return (
    <Text style={[style, isArabic(text) && { textAlign: 'right', writingDirection: 'rtl' }]}>
      {parts.map((p, i) => (p.startsWith('**') ? <Text key={i} style={{ fontWeight: '700' }}>{p.slice(2, -2)}</Text> : p))}
    </Text>
  )
}

const welcome = (name) => ({
  role: 'assistant',
  content: `Bonjour ${name || ''} 👋\nJe suis l'assistant de l'hôpital. Décrivez-moi ce qui ne va pas : je vous poserai quelques questions, puis je vous trouverai le bon médecin et un rendez-vous.`,
})

// Étape 3 : chatbot (modèle personnel) + agent LangGraph qui réserve le rendez-vous.
export function ChatScreen({ session, onUnauthorized, onBooked, onCall }) {
  const [sessionId, setSessionId] = useState(newSessionId)
  const [messages, setMessages] = useState([welcome(session.nom)])
  const [options, setOptions] = useState([])
  const [stage, setStage] = useState('triage')
  const [triage, setTriage] = useState(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState('')
  const scroll = useRef(null)
  const stream = useRef(null)

  useEffect(() => () => stream.current?.close(), [])

  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50)
  }, [messages, busy])

  async function send(text) {
    const msg = (text ?? input).trim()
    if (!msg || busy) return
    setInput('')
    setError('')
    setOptions([])
    setMessages((m) => [...m, { role: 'user', content: msg }])
    setBusy(true)
    setStep('')
    try {
      let res
      try {
        // Bulle de l'assistant remplie au fil des jetons
        setMessages((m) => [...m, { role: 'assistant', content: '', streaming: true }])
        const p = streamChat(session.token, sessionId, msg, {
          onToken: (t) => setMessages((m) => m.map((x) => (x.streaming ? { ...x, content: x.content + t } : x))),
          onStep: (st) => setStep(st.label || ''),
        })
        stream.current = p
        res = await p
      } catch (e) {
        // Repli sur /chat si le flux n'a jamais démarré (endpoint absent, SSE indisponible)
        if (e.received || ![0, 404, 405, 501].includes(e.status)) throw e
        setMessages((m) => m.map((x) => (x.streaming ? { ...x, content: '' } : x)))
        res = await sendChat(session.token, sessionId, msg)
      } finally {
        stream.current = null
      }
      setMessages((m) => m.map((x) => (x.streaming ? { role: 'assistant', content: res.reply } : x)))
      setOptions(res.options || [])
      setStage(res.stage)
      if (res.triage?.conclu) setTriage(res.triage)
      if (res.rendez_vous && res.stage === 'termine') onBooked?.(res.rendez_vous)
    } catch (e) {
      if (e.status === 401) return onUnauthorized()
      setError(e.message)
      setMessages((m) => m.filter((x) => !x.streaming).slice(0, -1))
      setInput(msg)
    } finally {
      setBusy(false)
      setStep('')
    }
  }

  function restart() {
    stream.current?.close()
    setSessionId(newSessionId())
    setMessages([welcome(session.nom)])
    setOptions([])
    setStage('triage')
    setTriage(null)
    setError('')
  }

  const urgent = triage?.urgence === 'ELEVEE'

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {triage && (
        <View style={{ backgroundColor: urgent ? C.dangerBg : '#DFF1EE', paddingHorizontal: 16, paddingVertical: 10 }}>
          <Text style={{ color: urgent ? C.danger : C.ink, fontWeight: '700' }}>
            {urgent ? '⚠️ Urgence' : 'Orientation'} : {triage.maladie}
          </Text>
        </View>
      )}
      {onCall && stage !== 'termine' && (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16, paddingTop: 10 }}>
          <Pressable
            onPress={() => onCall(sessionId)}
            disabled={busy}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.teal, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, opacity: busy ? 0.5 : 1 }}
          >
            <Text style={{ fontSize: 15 }}>📞</Text>
            <Text style={{ color: '#fff', fontWeight: '700' }}>Appeler</Text>
          </Pressable>
        </View>
      )}
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 10 }}>
        {messages.map((m, i) => (m.streaming && !m.content ? null : (
          <View
            key={i}
            style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '86%',
              backgroundColor: m.role === 'user' ? C.teal : '#fff',
              borderRadius: 14,
              borderBottomRightRadius: m.role === 'user' ? 4 : 14,
              borderBottomLeftRadius: m.role === 'user' ? 14 : 4,
              padding: 12,
              borderWidth: m.role === 'user' ? 0 : 1,
              borderColor: '#E3ECEB',
            }}
          >
            <Rich text={m.content} style={{ color: m.role === 'user' ? '#fff' : C.ink, fontSize: 15, lineHeight: 21 }} />
          </View>
        )))}
        {busy && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6 }}>
            <ActivityIndicator color={C.teal} />
            <Text style={s.p}>{step || (messages.filter((m) => m.role === 'user').length >= 2 ? 'Analyse et recherche d’un médecin…' : 'L’assistant écrit…')}</Text>
          </View>
        )}
        {options.length > 0 && !busy && (
          <View style={{ gap: 8, marginTop: 4 }}>
            {options.map((o) => (
              <Pressable key={o.index} onPress={() => send(String(o.index))} style={[s.card, { padding: 14, borderColor: C.mint, flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
                <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', fontWeight: '700' }}>{o.index}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: C.ink }}>Dr {o.doctorNom}</Text>
                  <Text style={s.p}>{fmt(o)} – {o.heureFin}</Text>
                </View>
              </Pressable>
            ))}
            <Pressable onPress={() => send('autre')} style={[s.btnGhost, { height: 44 }]}>
              <Text style={s.btnGhostText}>Autres horaires</Text>
            </Pressable>
          </View>
        )}
        {error ? <Text style={s.error}>{error}</Text> : null}
      </ScrollView>

      {stage === 'termine' ? (
        <View style={{ padding: 12, borderTopWidth: 1, borderColor: '#E3ECEB', backgroundColor: '#fff' }}>
          <Pressable style={s.btn} onPress={restart}>
            <Text style={s.btnText}>Nouvelle consultation</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderColor: '#E3ECEB', backgroundColor: '#fff' }}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder={stage === 'choix' ? 'Numéro du créneau ou « autre »' : 'Décrivez vos symptômes…'}
            placeholderTextColor="#8AA1A3"
            style={[s.input, { flex: 1 }, isArabic(input) && { textAlign: 'right' }]}
            onSubmitEditing={() => send()}
            returnKeyType="send"
            editable={!busy}
            multiline={false}
          />
          <Pressable style={[s.btn, { width: 56, paddingHorizontal: 0, opacity: busy || !input.trim() ? 0.5 : 1 }]} onPress={() => send()} disabled={busy || !input.trim()}>
            <Text style={s.btnText}>➤</Text>
          </Pressable>
        </View>
      )}
    </KeyboardAvoidingView>
  )
}
