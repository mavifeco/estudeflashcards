// vite.config.js
// Configuração do Vite para build do frontend (React + optimizações).
// Define chunks, minificador e opções de build para produção.
// Cabeçalho adicionado automaticamente.

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],

  build: {
    // Vite 8 usa OXC como minificador padrão (esbuild foi removido)
    minify: 'oxc',

    rollupOptions: {
      output: {
        // Nomes de chunk sem sentido — dificulta leitura do código publicado
        chunkFileNames: 'assets/[hash].js',
        entryFileNames: 'assets/[hash].js',
        assetFileNames: 'assets/[hash].[ext]',

        manualChunks(id) {
          // React core — chunk separado com cache longo
          if (id.includes('node_modules/react') ||
              id.includes('node_modules/react-dom') ||
              id.includes('node_modules/scheduler')) {
            return 'vendor-react';
          }
          // Google OAuth — só necessário na tela de login
          if (id.includes('node_modules/@react-oauth')) {
            return 'vendor-auth';
          }
          // Demais dependências
          if (id.includes('node_modules')) {
            return 'vendor-misc';
          }
        },
      },
    },

    chunkSizeWarningLimit: 500,
  },
})