import { describe, it, expect, vi } from 'vitest'
import { parseMonto, esMontoValido, formatearMontoInput, convertirARS, formatearARSCompacto } from '../src/db/moneda.js'

describe('parseMonto', () => {
  it.each([
    ['$15.000', 15000],
    ['$1.500.000', 1500000],
    ['$1.500,75', 1500.75],
    ['15000', 15000],
    ['15.5', 15.5],
    ['  $ 2.000 ', 2000],
    [1234, 1234],
  ])('%j → %d', (entrada, esperado) => {
    expect(parseMonto(entrada)).toBe(esperado)
  })

  it.each(['', null, undefined, 'abc', '$'])('%j no es un número', (entrada) => {
    expect(parseMonto(entrada)).toBeNaN()
  })
})

describe('esMontoValido', () => {
  it('acepta montos mayores a 0', () => {
    expect(esMontoValido('$15.000')).toBe(true)
    expect(esMontoValido('0,5')).toBe(true)
  })
  it('rechaza 0, negativos y vacío', () => {
    expect(esMontoValido('0')).toBe(false)
    expect(esMontoValido('-500')).toBe(false)
    expect(esMontoValido('')).toBe(false)
  })
})

describe('formatearMontoInput', () => {
  it.each([
    ['15000', '$15.000'],
    [15000, '$15.000'],
    [15.5, '$15,5'],
    ['1500,', '$1.500,'],
    ['1500,756', '$1.500,75'],
    ['007', '$7'],
    [',5', '$0,5'],
    ['', ''],
    ['abc', ''],
  ])('%j → %j', (entrada, esperado) => {
    expect(formatearMontoInput(entrada)).toBe(esperado)
  })

  it('lo que formatea se vuelve a leer como el mismo número', () => {
    for (const n of [1, 999, 1000, 15000, 1234567, 15.5, 1500.75]) {
      expect(parseMonto(formatearMontoInput(n))).toBe(n)
    }
  })
})

describe('convertirARS', () => {
  it('los pesos quedan igual', () => {
    expect(convertirARS(5000, 'ARS', 1200)).toBe(5000)
  })
  it('los dólares se multiplican por la cotización', () => {
    expect(convertirARS(10, 'USD', 1200)).toBe(12000)
  })
  it('sin cotización, un monto en dólares vale 0 (y avisa por consola)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(convertirARS(10, 'USD', null)).toBe(0)
    expect(warn).toHaveBeenCalled()
  })
})

describe('formatearARSCompacto', () => {
  it('usa punto de miles y coma decimal', () => {
    expect(formatearARSCompacto(1500.5)).toBe('$1.500,5')
    expect(formatearARSCompacto(undefined)).toBe('$0')
  })
})
