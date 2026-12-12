// IndexedDB en memoria para Dexie
import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import db from '../src/db/index.js'

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  // La app nunca debe salir a internet en los tests
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('Sin red en los tests'))))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
