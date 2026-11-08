// src/main.jsx
// Ponto de entrada da aplicação React. Inicializa o provider OAuth e monta o componente raiz.

import React from 'react'
import ReactDOM from 'react-dom/client'
import { GoogleOAuthProvider } from '@react-oauth/google'
import App from './App.jsx'
import 'katex/dist/katex.min.css'
import './design-system.css'
import './index.css'
import { setupMockAuth } from './mockAuth'

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID

// Limpeza de dados legados (editais/resumos removidos e tokens antigos em localStorage)
try {
  localStorage.removeItem('user_editais')
  localStorage.removeItem('user_resumos')
  localStorage.removeItem('authToken')
  localStorage.removeItem('activatedKey')
} catch { /* ignore */ }

// Setup mock para testes locais
if (import.meta.env.DEV) {
  setupMockAuth()
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <GoogleOAuthProvider clientId={clientId}>
      <App />
    </GoogleOAuthProvider>
  </React.StrictMode>,
)
