import * as ImagePicker from 'expo-image-picker'
import { useState } from 'react'
import { ActivityIndicator, Image, Pressable, ScrollView, Text, View } from 'react-native'
import { scanCin } from '../api'
import { C, s } from '../theme'

// Étape 1 : photo du recto de la CIN -> OCR (YOLO + PaddleOCR) sur le service IA.
export function ScanScreen({ onScanned }) {
  const [photo, setPhoto] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function pick(fromCamera) {
    setError('')
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync()
      if (!perm.granted) {
        setError("Autorisez l'accès à la caméra pour scanner votre CIN, ou choisissez une photo.")
        return
      }
    }
    const opts = { mediaTypes: ['images'], quality: 0.85, allowsEditing: true, aspect: [16, 10] }
    const result = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts)
    if (result.canceled || !result.assets?.length) return
    const asset = result.assets[0]
    setPhoto(asset.uri)
    setBusy(true)
    try {
      const data = await scanCin(asset)
      onScanned(data)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
      <View style={{ backgroundColor: C.ink, borderRadius: 14, padding: 22 }}>
        <Text style={{ color: C.mint, fontWeight: '700', fontSize: 13, letterSpacing: 1 }}>HÔPITAL INTELLIGENT</Text>
        <Text style={{ color: '#fff', fontSize: 26, fontWeight: '700', marginTop: 8 }}>Scannez votre carte d'identité</Text>
        <Text style={{ color: '#B9D3D1', fontSize: 15, marginTop: 8, lineHeight: 22 }}>
          Votre CIN sert à vous connecter, ou à créer votre dossier patient si c'est votre première visite.
        </Text>
      </View>

      <View style={[s.card, { alignItems: 'center', gap: 14 }]}>
        <View style={{ width: '100%', aspectRatio: 1.6, borderRadius: 12, borderWidth: 2, borderStyle: 'dashed', borderColor: C.mint, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          {photo ? (
            <Image source={{ uri: photo }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
          ) : (
            <Text style={[s.p, { textAlign: 'center', paddingHorizontal: 20 }]}>Recto de la CIN, à plat, bien éclairé, sans reflet</Text>
          )}
          {busy && (
            <View style={{ position: 'absolute', inset: 0, top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(11,47,51,.65)', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <ActivityIndicator size="large" color="#fff" />
              <Text style={{ color: '#fff', fontWeight: '600' }}>Lecture de la carte…</Text>
            </View>
          )}
        </View>

        {error ? <Text style={[s.error, { alignSelf: 'stretch' }]}>{error}</Text> : null}

        <Pressable style={[s.btn, { alignSelf: 'stretch', opacity: busy ? 0.6 : 1 }]} disabled={busy} onPress={() => pick(true)}>
          <Text style={s.btnText}>📷  Prendre la photo</Text>
        </Pressable>
        <Pressable style={[s.btnGhost, { alignSelf: 'stretch' }]} disabled={busy} onPress={() => pick(false)}>
          <Text style={s.btnGhostText}>Choisir une photo existante</Text>
        </Pressable>
      </View>

      <Text style={[s.p, { fontSize: 13, textAlign: 'center' }]}>
        La photo est analysée puis supprimée. Seules les informations que vous validez sont enregistrées.
      </Text>
    </ScrollView>
  )
}
