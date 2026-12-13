import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
  proxy: {
    // Service IA (OCR CIN + agent LangGraph), FastAPI sur le port 8000
    '/ai': {
      target: 'http://localhost:8000',
      changeOrigin: true,
      ws: true, // WebSocket de l'appel vocal (/ai/voice/ws)
      rewrite: (path) => path.replace(/^\/ai/, ''),
    },
    '/api': {
      target: 'http://localhost:8080',
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/api/, ''),
    },
  },
},
})