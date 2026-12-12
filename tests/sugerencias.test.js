import { describe, it, expect } from 'vitest'
import { calcularSugerencias, normalizarConcepto } from '../src/db/sugerencias.js'

describe('normalizarConcepto', () => {
  it('ignora mayúsculas, acentos y espacios de más', () => {
    expect(normalizarConcepto('  Café   CON leche ')).toBe('cafe con leche')
  })
})

describe('calcularSugerencias', () => {
  const candidatos = [
    { concepto: 'Café', monto: 2500, fecha: '2026-12-01' },
    { concepto: 'café', monto: 2500, fecha: '2026-12-05' },
    { concepto: 'Cafetería', monto: 4000, fecha: '2026-12-03' },
    { concepto: 'Nafta', monto: 30000, fecha: '2026-12-02' },
    { concepto: 'Nafta', monto: 30000, fecha: '2026-12-04' },
    { concepto: 'Nafta', monto: 30000, fecha: '2026-12-06' },
    { concepto: 'Malo', monto: 0 },
  ]

  it('sin concepto: los montos más usados primero', () => {
    expect(calcularSugerencias(candidatos, '')).toEqual([
      { monto: 30000, usos: 3 },
      { monto: 2500, usos: 2 },
      { monto: 4000, usos: 1 },
    ])
  })

  it('con concepto: solo los que coinciden, la coincidencia exacta primero', () => {
    expect(calcularSugerencias(candidatos, 'cafe')).toEqual([
      { monto: 2500, usos: 2 },
      { monto: 4000, usos: 1 },
    ])
  })

  it('si nada coincide, sugiere los más usados', () => {
    expect(calcularSugerencias(candidatos, 'zzz')[0]).toEqual({ monto: 30000, usos: 3 })
  })

  it('respeta el límite y descarta montos inválidos', () => {
    expect(calcularSugerencias(candidatos, '', 1)).toHaveLength(1)
    expect(calcularSugerencias(candidatos, '').some((s) => s.monto === 0)).toBe(false)
  })
})
