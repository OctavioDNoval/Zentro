import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import Dexie from 'dexie'
import db from '../src/db/index.js'
import Dashboard from '../src/pages/Dashboard.jsx'
import { ahorradoPorMes, calcularReporte } from '../src/db/ciclo-mensual.js'
import { crearAhorro, actualizarAhorro, crearIngresoEfimero, crearGastoDiario } from '../src/db/movimientos.js'
import { eliminarAhorro } from '../src/db/eliminar.js'
import { importarDatos } from '../src/db/exportImport.js'
import { fijarFecha, prepararCuenta, totalEnMano } from './helpers.js'

vi.mock('../src/utils/confirmar.js', () => ({ confirmarEliminar: vi.fn(async () => true) }))

const ahorro = (monto, moneda = 'ARS') => ({ nombre: 'Ahorro', monto, moneda })
const importar = (tables) => importarDatos({ text: async () => JSON.stringify({ version: 1, tables }) })

const viejos = [
  { id: 3, nombre: 'USD', monto: 200, moneda: 'USD', descontadoDeTotal: false, createdAt: '2026-11-02T17:56:13.408Z' },
  { id: 4, nombre: 'Noviembre', monto: 100000, moneda: 'ARS', descontadoDeTotal: true, createdAt: '2026-11-04T21:41:35.477Z' },
  { id: 5, nombre: 'Octubre', monto: 150000, moneda: 'ARS', descontadoDeTotal: false, createdAt: '2026-11-04T21:42:08.089Z' },
  { id: 6, nombre: 'Diciembre', monto: 90000, moneda: 'ARS', descontadoDeTotal: true, createdAt: '2026-12-11T18:20:30.193Z' },
]

beforeEach(async () => {
  fijarFecha('2026-12-12')
  await prepararCuenta({ total: 0, mesFijosAplicado: '2026-12' })
})

describe('ahorrado por mes', () => {
  it('ingresos − gastos − ahorrado explica el total, y el ahorro no cuenta como gasto', async () => {
    await crearIngresoEfimero({ nombre: 'Venta', monto: 100000 })
    await crearGastoDiario({ concepto: 'Súper', monto: 40000, categoriaId: 1 })
    await crearAhorro(ahorro(70000), true)
    const r = await calcularReporte('2026-12')
    expect(r.total_gastos).toBe(40000)
    expect(r.diferencia - (await ahorradoPorMes())['2026-12']).toBe(-10000)
    expect(await totalEnMano()).toBe(-10000)
  })

  it('solo cuentan los ahorros descontados del total', async () => {
    await crearAhorro(ahorro(5000), false)
    await crearAhorro(ahorro(100, 'USD'), true)
    expect(await ahorradoPorMes()).toEqual({})
  })

  it('editar ajusta lo ahorrado del mes', async () => {
    const id = await crearAhorro(ahorro(100000), true)
    await actualizarAhorro(await db.ahorros.get(id), ahorro(86760), true)
    expect(await ahorradoPorMes()).toEqual({ '2026-12': 86760 })
    await actualizarAhorro(await db.ahorros.get(id), ahorro(86760), false)
    expect(await ahorradoPorMes()).toEqual({ '2026-12': 0 })
  })

  it('usar en enero un ahorro de diciembre no cambia diciembre', async () => {
    const id = await crearAhorro(ahorro(100000), true)
    fijarFecha('2027-01-10')
    await eliminarAhorro(await db.ahorros.get(id))
    expect(await ahorradoPorMes()).toEqual({ '2026-12': 100000, '2027-01': -100000 })
  })
})

describe('datos anteriores', () => {
  it('importar un respaldo viejo reconstruye lo ahorrado de cada mes', async () => {
    await importar({ ahorros: viejos })
    expect(await ahorradoPorMes()).toEqual({ '2026-11': 100000, '2026-12': 90000 })
  })

  it('importar un respaldo nuevo respeta su registro', async () => {
    await importar({ ahorros: viejos, movimientos_ahorro: [{ id: 1, mes: '2026-12', monto: 1 }] })
    expect(await ahorradoPorMes()).toEqual({ '2026-12': 1 })
  })

  it('al actualizar la app se reconstruye desde los ahorros guardados', async () => {
    await db.delete()
    const vieja = new Dexie('ZentroDB')
    vieja.version(5).stores({ ahorros: '++id, moneda' })
    await vieja.table('ahorros').bulkAdd(viejos)
    vieja.close()
    await db.open()
    expect(await ahorradoPorMes()).toEqual({ '2026-11': 100000, '2026-12': 90000 })
  })
})

describe('Dashboard', () => {
  it('resta lo ahorrado en el mes en curso y en los cerrados', async () => {
    await importar({
      ahorros: viejos,
      ingresos_efimeros: [{ nombre: 'Venta', monto: 80000, fecha: '2026-12-05' }],
      resumen_mensual: [{ mes: '2026-11', total_ingresos: 704800, total_gastos: 604650, diferencia: 100150 }],
    })
    render(<Dashboard />)
    expect(await screen.findByText('Apartado para ahorros')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Diciembre 2026: −.*10\.000/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Noviembre 2026: \+\D*150$/ })).toBeInTheDocument()
    expect(screen.getByText(/Ahorraste .*100\.000/)).toBeInTheDocument()
  })
})
