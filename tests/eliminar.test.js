import { describe, it, expect, beforeEach, vi } from 'vitest'
import db from '../src/db/index.js'
import { eliminarGastoDiario, eliminarGastoFijo, eliminarIngresoEfimero, eliminarIngresoFijo, eliminarAhorro } from '../src/db/eliminar.js'
import { crearGastoDiario, crearIngresoEfimero, crearIngresoFijo, crearAhorro } from '../src/db/movimientos.js'
import { crearGastoFijo } from '../src/db/gastos-fijos.js'
import { confirmarEliminar } from '../src/utils/confirmar.js'
import { fijarFecha, prepararCuenta, totalEnMano, registrosDelMes } from './helpers.js'

vi.mock('../src/utils/confirmar.js', () => ({ confirmarEliminar: vi.fn() }))

beforeEach(async () => {
  fijarFecha('2026-12-12')
  await prepararCuenta({ total: 100000, mesFijosAplicado: '2026-12' })
  vi.mocked(confirmarEliminar).mockReset().mockResolvedValue(true)
})

describe('eliminar', () => {
  it('si se cancela la confirmación no borra ni toca el total', async () => {
    const id = await crearGastoDiario({ concepto: 'Súper', monto: 15000, categoriaId: 1 })
    vi.mocked(confirmarEliminar).mockResolvedValue(false)
    expect(await eliminarGastoDiario(await db.gastos_diarios.get(id))).toBe(false)
    expect(await db.gastos_diarios.count()).toBe(1)
    expect(await totalEnMano()).toBe(85000)
  })

  it('gasto diario: el monto vuelve al total', async () => {
    const id = await crearGastoDiario({ concepto: 'Súper', monto: 15000, categoriaId: 1 })
    expect(await eliminarGastoDiario(await db.gastos_diarios.get(id))).toBe(true)
    expect(await totalEnMano()).toBe(100000)
  })

  it('ingreso variable: el monto sale del total', async () => {
    const id = await crearIngresoEfimero({ nombre: 'Venta', monto: 20000 })
    await eliminarIngresoEfimero(await db.ingresos_efimeros.get(id))
    expect(await totalEnMano()).toBe(100000)
  })

  it('ingreso fijo ya cobrado este mes: el monto sale del total y del registro del mes', async () => {
    const id = await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 1 }, true)
    await eliminarIngresoFijo(await db.ingresos_fijos.get(id))
    expect(await totalEnMano()).toBe(100000)
    expect(await registrosDelMes('2026-12')).toHaveLength(0)
  })

  it('ingreso fijo pendiente: el total no cambia', async () => {
    const id = await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 1 }, false)
    await eliminarIngresoFijo(await db.ingresos_fijos.get(id))
    expect(await totalEnMano()).toBe(100000)
  })

  it('gasto fijo ya descontado: vuelve al total', async () => {
    await crearGastoFijo({ nombre: 'Gimnasio', monto: 59000, moneda: 'ARS', tipo: 'suscripcion' }, true)
    await eliminarGastoFijo((await db.gastos_fijos.toArray())[0])
    expect(await totalEnMano()).toBe(100000)
  })

  it('ahorro descontado: vuelve al total; sin descontar: no cambia', async () => {
    const a = await crearAhorro({ nombre: 'A', monto: 30000, moneda: 'ARS' }, true)
    const b = await crearAhorro({ nombre: 'B', monto: 5000, moneda: 'ARS' }, false)
    await eliminarAhorro(await db.ahorros.get(b))
    expect(await totalEnMano()).toBe(70000)
    await eliminarAhorro(await db.ahorros.get(a))
    expect(await totalEnMano()).toBe(100000)
  })
})

describe('eliminar: meses cerrados', () => {
  it('no se puede borrar un gasto diario de un mes cerrado (ni se pide confirmación)', async () => {
    const id = await db.gastos_diarios.add({ concepto: 'Viejo', monto: 1000, categoriaId: 1, fecha: '2026-11-30' })
    await expect(eliminarGastoDiario(await db.gastos_diarios.get(id))).rejects.toThrow(/mes ya cerrado/)
    expect(confirmarEliminar).not.toHaveBeenCalled()
    expect(await db.gastos_diarios.count()).toBe(1)
    expect(await totalEnMano()).toBe(100000)
  })

  it('no se puede borrar un ingreso variable de un mes cerrado', async () => {
    const id = await db.ingresos_efimeros.add({ nombre: 'Vieja', monto: 1000, fecha: '2026-11-30' })
    await expect(eliminarIngresoEfimero(await db.ingresos_efimeros.get(id))).rejects.toThrow(/mes ya cerrado/)
    expect(await db.ingresos_efimeros.count()).toBe(1)
  })
})

describe('eliminar fijos ya aplicados', () => {
  it('ingreso fijo editado y después borrado: descuenta lo que realmente se sumó', async () => {
    const { actualizarIngresoFijo } = await import('../src/db/movimientos.js')
    const id = await crearIngresoFijo({ nombre: 'Sueldo', monto: 600000, diaCobro: 1 }, true)
    await actualizarIngresoFijo(await db.ingresos_fijos.get(id), { nombre: 'Sueldo', monto: 700000, diaCobro: 1 })
    await eliminarIngresoFijo(await db.ingresos_fijos.get(id))
    expect(await totalEnMano()).toBe(100000)
  })

  it('el aviso al borrar un fijo ya aplicado sugiere editarlo', async () => {
    await crearGastoFijo({ nombre: 'Gimnasio', monto: 59000, moneda: 'ARS', tipo: 'suscripcion' }, true)
    vi.mocked(confirmarEliminar).mockResolvedValue(false)
    await eliminarGastoFijo((await db.gastos_fijos.toArray())[0])
    const { detalle } = vi.mocked(confirmarEliminar).mock.calls[0][0]
    expect(detalle).toMatch(/\$59\.000 vuelven a tu total/)
    expect(detalle).toMatch(/editalo/)
    expect(await totalEnMano()).toBe(41000)
  })
})
