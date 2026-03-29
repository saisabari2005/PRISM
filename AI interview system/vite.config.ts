import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5177,
    proxy: {
      '/token': 'http://localhost:7880',
      '/health': 'http://localhost:7880',
      '/extract-resume': 'http://localhost:7880'
    }
  }
})
