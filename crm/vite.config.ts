import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base relativo + HashRouter: l'app funziona su qualsiasi hosting statico e in sottocartella.
export default defineConfig({ base: './', plugins: [react()] })
