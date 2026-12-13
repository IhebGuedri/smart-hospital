import Constants from 'expo-constants'
import { Platform } from 'react-native'

// Adresse du PC qui fait tourner Spring (8080) et le service IA (8000).
// En développement, on la déduit de l'adresse du serveur Expo : le téléphone l'atteint déjà.
function devHost() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.hostname
  const hostUri = Constants.expoConfig?.hostUri ?? Constants.expoGoConfig?.debuggerHost ?? ''
  return hostUri.split(':')[0] || 'localhost'
}

const extra = Constants.expoConfig?.extra ?? {}
const host = devHost()

export const SPRING_URL = extra.springUrl || `http://${host}:8080`
export const AI_URL = extra.aiUrl || `http://${host}:8000`
