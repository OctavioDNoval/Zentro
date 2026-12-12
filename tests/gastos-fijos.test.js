import { describe, it, expect, beforeEach, vi } from 'vitest'
import db from '../src/db/index.js'
import { crearGastoFijo, actualizarGastoFijo, borrarGastoFijo } from '../src/db/gastos-fijos.js'
import { fijarFecha, prepararCuenta, totalEnMano, registrosDelMes } from './helpers.js'

const gym = { nombre: 'Gimnasio', monto: 59000, moneda: 'ARS', tipo: 'suscripcion' }
const unico = async () => (await db.gastos_fijos.toArray())[0]

beforeEach(async () => {
  fijarFecha('2026-12-12')
  await prepararCuenta({ total: 500000, mesFijosAplicado: '2026-12', cotizacionBlue: 1000 })
})

describe('crear gasto fijo', () => {
  it('sin "descontar ahora" no toca el total y queda pendiente hasta el mes que viene', async () => {
    await crearGastoFijo(gym, false)
    expect(await totalEnMano()).toBe(500000)
    expect(await registrosDelMes('2026-12')).toHaveLength(0)
  })

  it('con "descontar ahora" lo descuenta y lo registra en el mes', async () => {
    await crearGastoFijo(gym, true)
    expect(await totalEnMano()).toBe(441000)
    expect(await registrosDelMes('2026-12', 'gasto')).toMatchObject([{ monto_ars: 59000, origen: 'alta' }])
  })

  it('en dólares se convierte al blue', async () => {
    await crearGastoFijo({ nombre: 'Netflix', monto: 10, moneda: 'USD', tipo: 'suscripcion' }, true)
    expect(await totalEnMano()).toBe(490000)
    expect(await registrosDelMes('2026-12', 'gasto')).toMatchObject([{ monto: 10, monto_ars: 10000, cotizacion: 1000 }])
  })

  it('en dólares sin cotización falla y no guarda nada', async () => {
    await db.cotizaciones.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(crearGastoFijo({ nombre: 'Netflix', monto: 10, moneda: 'USD', tipo: 'suscripcion' }, true)).rejects.toThrow(/cotización/)
    expect(await db.gastos_fijos.count()).toBe(0)
    expect(await totalEnMano()).toBe(500000)
  })

  it('en cuotas, descontar ahora cuenta como la primera cuota', async () => {
    await crearGastoFijo({ nombre: 'Heladera', monto: 50000, moneda: 'ARS', tipo: 'cuotas', totalCuotas: 6 }, true)
    expect(await unico()).toMatchObject({ cuotas_pagadas: 1, total_cuotas: 6, activo: 1 })
  })

  it('en 1 cuota descontada ahora queda terminado', async () => {
    await crearGastoFijo({ nombre: 'Algo', monto: 50000, moneda: 'ARS', tipo: 'cuotas', totalCuotas: 1 }, true)
    expect((await unico()).activo).toBe(0)
  })
})

describe('editar gasto fijo', () => {
  it('ya descontado: el monto nuevo no toca el total ni lo registrado este mes (caso del gimnasio)', async () => {
    await crearGastoFijo(gym, true)
    await crearGastoFijo({ nombre: 'Luz', monto: 91000, moneda: 'ARS', tipo: 'servicio' }, true)
    expect(await totalEnMano()).toBe(350000)

    const gasto = (await db.gastos_fijos.toArray()).find((g) => g.nombre === 'Gimnasio')
    await actualizarGastoFijo(gasto, { ...gym, nombre: 'Gym', monto: 65000 })

    expect(await totalEnMano()).toBe(350000)
    expect((await db.gastos_fijos.get(gasto.id)).monto).toBe(65000)
    const registro = (await registrosDelMes('2026-12', 'gasto')).find((r) => r.referenciaId === gasto.id)
    expect(registro).toMatchObject({ monto_ars: 59000, nombre: 'Gym' })
  })

  it('pendiente: tampoco toca el total', async () => {
    await crearGastoFijo(gym, false)
    await actualizarGastoFijo(await unico(), { ...gym, monto: 65000 })
    expect(await totalEnMano()).toBe(500000)
  })

  it('cambiarlo a dólares no pide cotización ni toca el total', async () => {
    await db.cotizaciones.clear()
    await crearGastoFijo(gym, true)
    await actualizarGastoFijo(await unico(), { ...gym, monto: 50, moneda: 'USD' })
    expect(await totalEnMano()).toBe(441000)
  })

  it('en cuotas, bajar el total a las ya pagadas lo da por terminado', async () => {
    await crearGastoFijo({ nombre: 'Heladera', monto: 50000, moneda: 'ARS', tipo: 'cuotas', totalCuotas: 6 }, true)
    const r = await actualizarGastoFijo(await unico(), { nombre: 'Heladera', monto: 50000, moneda: 'ARS', tipo: 'cuotas', totalCuotas: 1 })
    expect(r.terminado).toBe(true)
    expect((await unico()).activo).toBe(0)
  })

  it('pasar de cuotas a suscripción reinicia las cuotas', async () => {
    await crearGastoFijo({ nombre: 'Heladera', monto: 50000, moneda: 'ARS', tipo: 'cuotas', totalCuotas: 6 }, true)
    await actualizarGastoFijo(await unico(), { ...gym, tipo: 'suscripcion' })
    expect(await unico()).toMatchObject({ total_cuotas: null, cuotas_pagadas: 0, activo: 1 })
  })
})

describe('borrar gasto fijo', () => {
  it('ya descontado: devuelve lo descontado al total', async () => {
    await crearGastoFijo(gym, true)
    await borrarGastoFijo(await unico())
    expect(await totalEnMano()).toBe(500000)
    expect(await registrosDelMes('2026-12')).toHaveLength(0)
  })

  it('ya descontado y después editado: devuelve lo que realmente se descontó', async () => {
    await crearGastoFijo(gym, true)
    await actualizarGastoFijo(await unico(), { ...gym, monto: 65000 })
    await borrarGastoFijo(await unico())
    expect(await totalEnMano()).toBe(500000)
  })

  it('pendiente: el total no cambia', async () => {
    await crearGastoFijo(gym, false)
    await borrarGastoFijo(await unico())
    expect(await totalEnMano()).toBe(500000)
    expect(await db.gastos_fijos.count()).toBe(0)
  })
})
