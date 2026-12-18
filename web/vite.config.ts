import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Portas por cópia: scripts/ambiente.mjs define BALCAO_WEB_PORT e BALCAO_API_PORT.
// O front chama /api no próprio endereço e o Vite encaminha para a API DESTA cópia,
// então cada worktree conversa só com a sua API, sem CORS nem URL fixa no código.
const webPort = Number(process.env.BALCAO_WEB_PORT || 5173)
const apiTarget = process.env.BALCAO_API_TARGET || `http://127.0.0.1:${process.env.BALCAO_API_PORT || 4000}`

export default defineConfig({
  plugins: [react()],
  server: {
    port: webPort,
    strictPort: true,
    proxy: { '/api': { target: apiTarget, changeOrigin: true } },
  },
})
