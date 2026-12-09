// Primeiro import: guarda o hash do link de autenticação antes do supabase-js consumi-lo.
import './lib/link-auth'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { instalarAlturaVisivel } from './lib/altura-visivel'
import './index.css'

instalarAlturaVisivel()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
