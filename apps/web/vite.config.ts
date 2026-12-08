import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * Dados do seletor de emoji (Emojibase, só `pt`) servidos pelo próprio app em `/emojibase/pt/*.json`,
 * da versão fixa de `emojibase-data` no package.json (a major que o `frimousse` espera). Sem isso o
 * `frimousse` busca `emojibase-data@latest` no jsDelivr: dependência externa em runtime e dados que
 * mudam sem aviso. No build os arquivos saem em `dist/`; no dev um middleware os entrega.
 */
function emojibaseLocal(): Plugin {
  const arquivos = ['pt/data.json', 'pt/messages.json']
  const ler = (arquivo: string) =>
    readFileSync(fileURLToPath(new URL(`./node_modules/emojibase-data/${arquivo}`, import.meta.url)))
  return {
    name: 'emojibase-local',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const arquivo = req.url?.startsWith('/emojibase/') ? req.url.slice('/emojibase/'.length).split('?')[0] : null
        if (!arquivo || !arquivos.includes(arquivo)) return next()
        res.setHeader('Content-Type', 'application/json')
        res.end(ler(arquivo))
      })
    },
    generateBundle() {
      for (const arquivo of arquivos) {
        this.emitFile({ type: 'asset', fileName: `emojibase/${arquivo}`, source: ler(arquivo) })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), emojibaseLocal()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: { chunkSizeWarningLimit: 1200 },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
