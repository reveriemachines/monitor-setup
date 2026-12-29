import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative base: the build works at any path, including username.github.io/repo-name/.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1200 },
})
