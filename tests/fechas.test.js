import { describe, it, expect } from 'vitest'
import { formatearFecha, etiquetaDia, agruparPorFecha } from '../src/utils/fechas.js'
import { fijarFecha } from './helpers.js'

describe('formatearFecha', () => {
  it('no se corre un día por la zona horaria', () => {
    expect(formatearFecha('2026-11-01')).toBe('1/11/2026')
    expect(formatearFecha('2026-11-01T00:00:00.000Z')).toBe('1/11/2026')
  })
  it('vacío si la fecha no es válida', () => {
    expect(formatearFecha('')).toBe('')
    expect(formatearFecha(null)).toBe('')
  })
})

describe('etiquetaDia', () => {
  it('Hoy, Ayer o el día de la semana', () => {
    fijarFecha('2026-12-12')
    expect(etiquetaDia('2026-12-12')).toBe('Hoy')
    expect(etiquetaDia('2026-12-11')).toBe('Ayer')
    expect(etiquetaDia('2026-12-07')).toBe('Lun 7 dic')
    expect(etiquetaDia('')).toBe('Sin fecha')
  })
  it('Ayer funciona en el cambio de mes', () => {
    fijarFecha('2026-12-01')
    expect(etiquetaDia('2026-11-30')).toBe('Ayer')
  })
})

describe('agruparPorFecha', () => {
  it('agrupa por día, del más reciente al más viejo, con subtotal', () => {
    fijarFecha('2026-12-12')
    const grupos = agruparPorFecha([
      { fecha: '2026-12-10', monto: 100 },
      { fecha: '2026-12-12', monto: 50 },
      { fecha: '2026-12-10', monto: 25 },
    ])
    expect(grupos.map((g) => [g.fecha, g.total, g.items.length])).toEqual([
      ['2026-12-12', 50, 1],
      ['2026-12-10', 125, 2],
    ])
    expect(grupos[0].etiqueta).toBe('Hoy')
  })
})
