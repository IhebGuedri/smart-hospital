# Chat streamé et appel vocal

## Expo Go ne suffit plus : il faut un *development build*

L'appel vocal utilise deux modules natifs qui ne sont pas inclus dans Expo Go :

- `@siteed/audio-studio`, qui capte le micro en PCM16 mono 16 kHz, par trames de 40 ms
- `react-native-audio-api`, qui lit la voix de l'assistant en PCM16 24 kHz, sans trous

Le chat streamé utilise `react-native-sse`, qui est du JS pur.

Il faut donc générer puis installer une application de développement :

```powershell
npx expo prebuild
```

```powershell
npx expo run:android
```

Sans Android Studio, on peut passer par EAS :

```powershell
npx eas-cli@latest build --profile development --platform android
```

Installez l'APK obtenu, puis lancez le serveur JS avec `npx expo start` et ouvrez le projet depuis l'application installée. Une fois l'application compilée, les changements de JS se rechargent comme avant. Il ne faut recompiler qu'après avoir ajouté un module natif ou modifié les plugins dans `app.json`.

> `npx expo prebuild` génère les dossiers natifs `android/` et `ios/` à partir de `app.json`. On ne les modifie pas à la main.
> Le dossier `app/` (projet Android Java natif) est un projet séparé, sans lien avec ces dossiers.

## Permissions (`app.json`)

- Micro : la description d'usage est en français (`NSMicrophoneUsageDescription` pour iOS, `RECORD_AUDIO` et `MODIFY_AUDIO_SETTINGS` pour Android).
- `expo-image-picker` ne bloque plus `RECORD_AUDIO`. Avant, il le faisait avec `microphonePermission: false`.
- L'enregistrement en arrière-plan est désactivé : pas de service de premier plan ni de notification. L'appel se coupe si l'application passe en arrière-plan.

## Protocoles

- **Chat** : `POST {AI_URL}/chat/stream` en SSE. Les événements sont `token`, `step`, `done`, `error` et `ping`. Si le flux ne démarre jamais (404, serveur injoignable), l'application se rabat sur `POST /chat`.
- **Appel** : WebSocket `ws(s)://<hôte IA>/voice/ws`. Le premier message est `{"type":"start","token","session_id"}`, ensuite le micro est envoyé en binaire. On envoie `choose` quand le patient touche un créneau et `stop` quand il raccroche. Le serveur répond avec `ready`, de l'audio binaire, `transcript`, `state`, `interrupted` (qui vide la file de lecture) et `error`.

L'appel reprend le `session_id` du chat en cours, si bien que l'agent garde le contexte de la conversation écrite.
