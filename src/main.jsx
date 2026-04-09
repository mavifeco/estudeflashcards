// main.jsx - file purpose: .jsx code
// src/main.jsx
// Ponto de entrada da aplicação React. Inicializa o provider OAuth e monta o componente raiz.

import React from 'react'
import ReactDOM from 'react-dom/client'
import { GoogleOAuthProvider } from '@react-oauth/google'
import App from './App.jsx'
import LoginScreen from './LoginScreen'
import './design-system.css'
import './index.css'
import { setupMockAuth } from './mockAuth'

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID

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
