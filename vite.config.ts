import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Relative base: the build works at any path, including username.github.io/repo-name/.
export default defineConfig({
  base: './',
  plugins: [react()],
  define: { __ON_VERCEL__: JSON.stringify(!!process.env.VERCEL) },
  test: { include: ['tests/*.test.ts'] },
  build: { chunkSizeWarningLimit: 1200 },
})
