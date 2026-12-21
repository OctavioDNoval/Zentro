import { describe, it, expect, beforeEach, vi } from 'vitest'
import db from '../src/db/index.js'
import { crearGastoFijo, actualizarGastoFijo, borrarGastoFijo, descontarGastoFijoAhora, equivalenteARS, proyeccionProximoMes } from '../src/db/gastos-fijos.js'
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

describe('"ya lo pagué este mes" en un gasto fijo pendiente', () => {
  it('lo descuenta ahora y el mes que viene se descuenta normal', async () => {
    const { ejecutarCierreMensual } = await import('../src/db/ciclo-mensual.js')
    await crearGastoFijo({ ...gym, monto: 65000 }, false)
    await descontarGastoFijoAhora(await unico())
    expect(await totalEnMano()).toBe(435000)
    expect(await registrosDelMes('2026-12', 'gasto')).toMatchObject([{ monto_ars: 65000, origen: 'manual' }])

    fijarFecha('2027-01-01')
    await ejecutarCierreMensual()
    expect(await totalEnMano()).toBe(370000)
  })

  it('no se puede descontar dos veces en el mismo mes', async () => {
    await crearGastoFijo(gym, true)
    await expect(descontarGastoFijoAhora(await unico())).rejects.toThrow(/ya se descontó/)
    expect(await totalEnMano()).toBe(441000)
  })

  it('en dólares usa el blue de hoy', async () => {
    await crearGastoFijo({ nombre: 'Claude', monto: 20, moneda: 'USD', tipo: 'suscripcion' }, false)
    await descontarGastoFijoAhora(await unico())
    expect(await totalEnMano()).toBe(480000)
  })

  it('en dólares sin cotización falla y no toca nada', async () => {
    await crearGastoFijo({ nombre: 'Claude', monto: 20, moneda: 'USD', tipo: 'suscripcion' }, false)
    await db.cotizaciones.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(descontarGastoFijoAhora(await unico())).rejects.toThrow(/cotización/)
    expect(await totalEnMano()).toBe(500000)
    expect(await registrosDelMes('2026-12')).toHaveLength(0)
  })

  it('en cuotas suma una cuota pagada y la última lo termina', async () => {
    await crearGastoFijo({ nombre: 'Reloj', monto: 52000, moneda: 'ARS', tipo: 'cuotas', totalCuotas: 1 }, false)
    await descontarGastoFijoAhora(await unico())
    expect(await unico()).toMatchObject({ cuotas_pagadas: 1, activo: 0 })
  })
})

describe('equivalente en pesos y lo que se descuenta el mes que viene', () => {
  const claude = { nombre: 'Claude', monto: 20, moneda: 'USD', tipo: 'suscripcion', activo: 1 }

  it('equivalenteARS: lo descontado este mes, o si no al dólar de hoy', () => {
    expect(equivalenteARS(claude, { descontadoArs: 34200, cotizacion: 1690 })).toBe(34200)
    expect(equivalenteARS(claude, { cotizacion: 1690 })).toBe(33800)
    expect(equivalenteARS(claude, {})).toBeNull()
    expect(equivalenteARS({ ...gym, activo: 1 })).toBe(59000)
  })

  it('proyección con tus fijos de diciembre (reloj con 1 de 2 cuotas pagadas)', () => {
    const fijos = [
      claude,
      { nombre: 'Reloj', monto: 52000, moneda: 'ARS', tipo: 'cuotas', total_cuotas: 2, cuotas_pagadas: 1, activo: 1 },
      { nombre: 'Spotify', monto: 2, moneda: 'USD', tipo: 'suscripcion', activo: 1 },
      { nombre: 'Gimnasio', monto: 65000, moneda: 'ARS', tipo: 'suscripcion', activo: 1 },
    ]
    expect(proyeccionProximoMes(fijos, 1690)).toEqual({ total: 33800 + 52000 + 3380 + 65000, cantidad: 4, enDolares: true, sinCotizacion: false })
  })

  it('no cuenta cuotas completas ni inactivos; sin cotización avisa', () => {
    const fijos = [
      claude,
      { nombre: 'Terminado', monto: 1000, moneda: 'ARS', tipo: 'cuotas', total_cuotas: 2, cuotas_pagadas: 2, activo: 1 },
      { nombre: 'Baja', monto: 1000, moneda: 'ARS', tipo: 'servicio', activo: 0 },
      { nombre: 'Luz', monto: 30000, moneda: 'ARS', tipo: 'servicio', activo: 1 },
    ]
    expect(proyeccionProximoMes(fijos, null)).toEqual({ total: 30000, cantidad: 1, enDolares: true, sinCotizacion: true })
  })
})
