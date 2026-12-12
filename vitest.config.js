import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Config aparte de vite.config.js para no cargar el PWA ni Tailwind en los tests.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.js'],
    include: ['tests/**/*.test.{js,jsx}'],
    restoreMocks: true,
  },
})
