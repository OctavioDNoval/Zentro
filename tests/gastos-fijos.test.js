import { describe, it, expect, beforeEach, vi } from 'vitest'
import db from '../src/db/index.js'
import { crearGastoFijo, actualizarGastoFijo, borrarGastoFijo, marcarGastoFijoPagado, desmarcarGastoFijoPagado, gastosFijosDelMes, equivalenteARS, pendienteDelMes } from '../src/db/gastos-fijos.js'
import { fijarFecha, prepararCuenta, totalEnMano, registrosDelMes } from './helpers.js'

const gym = { nombre: 'Gimnasio', monto: 59000, moneda: 'ARS', tipo: 'suscripcion' }
const unico = async () => (await db.gastos_fijos.toArray())[0]

beforeEach(async () => {
  // Sin red en los tests: la consulta del dólar falla y se usa la guardada
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fijarFecha('2026-12-12')
  await prepararCuenta({ total: 500000, mesFijosAplicado: '2026-12', cotizacionBlue: 1000 })
})

describe('crear gasto fijo', () => {
  it('sin "descontar ahora" no toca el total y queda pendiente', async () => {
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

describe('marcar como pagado', () => {
  it('lo descuenta del total y lo registra en el mes', async () => {
    await crearGastoFijo(gym, false)
    await marcarGastoFijoPagado((await unico()).id)
    expect(await totalEnMano()).toBe(441000)
    expect(await registrosDelMes('2026-12', 'gasto')).toMatchObject([{ monto_ars: 59000, origen: 'manual' }])
  })

  it('no se puede pagar dos veces en el mismo mes, ni con doble toque', async () => {
    await crearGastoFijo(gym, false)
    const { id } = await unico()
    const r = await Promise.allSettled([marcarGastoFijoPagado(id), marcarGastoFijoPagado(id)])
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected'])
    await expect(marcarGastoFijoPagado(id)).rejects.toThrow(/ya está pagado/)
    expect(await totalEnMano()).toBe(441000)
  })

  it('en dólares usa el blue de hoy, no el que estaba guardado', async () => {
    await crearGastoFijo({ nombre: 'Claude', monto: 20, moneda: 'USD', tipo: 'suscripcion' }, false)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [{ casa: 'blue', compra: 1180, venta: 1200 }] })))
    await marcarGastoFijoPagado((await unico()).id)
    expect(await totalEnMano()).toBe(476000)
  })

  it('en dólares sin conexión usa la última cotización guardada', async () => {
    await crearGastoFijo({ nombre: 'Claude', monto: 20, moneda: 'USD', tipo: 'suscripcion' }, false)
    await marcarGastoFijoPagado((await unico()).id)
    expect(await totalEnMano()).toBe(480000)
  })

  it('en dólares sin ninguna cotización falla y no toca nada', async () => {
    await crearGastoFijo({ nombre: 'Claude', monto: 20, moneda: 'USD', tipo: 'suscripcion' }, false)
    await db.cotizaciones.clear()
    await expect(marcarGastoFijoPagado((await unico()).id)).rejects.toThrow(/cotización/)
    expect(await totalEnMano()).toBe(500000)
    expect(await registrosDelMes('2026-12')).toHaveLength(0)
  })

  it('cuotas: de 1/2 pasa a 2/2, sigue a la vista ese mes y el siguiente ya no está', async () => {
    await db.gastos_fijos.add({ nombre: 'Reloj', monto: 52000, moneda: 'ARS', tipo: 'cuotas', total_cuotas: 2, cuotas_pagadas: 1, activo: 1 })
    await marcarGastoFijoPagado((await unico()).id)
    expect(await unico()).toMatchObject({ cuotas_pagadas: 2, activo: 0 })
    expect((await gastosFijosDelMes()).gastos).toMatchObject([{ nombre: 'Reloj', cuotas_pagadas: 2 }])

    fijarFecha('2027-01-01')
    expect((await gastosFijosDelMes()).gastos).toEqual([])
  })
})

describe('desmarcar un pago', () => {
  it('devuelve lo que se descontó, aunque después se haya editado el monto', async () => {
    await crearGastoFijo(gym, true)
    await actualizarGastoFijo(await unico(), { ...gym, monto: 65000 })
    await desmarcarGastoFijoPagado((await unico()).id)
    expect(await totalEnMano()).toBe(500000)
    expect(await registrosDelMes('2026-12')).toHaveLength(0)
  })

  it('la última cuota retrocede y el gasto vuelve a estar activo', async () => {
    await db.gastos_fijos.add({ nombre: 'Reloj', monto: 52000, moneda: 'ARS', tipo: 'cuotas', total_cuotas: 2, cuotas_pagadas: 1, activo: 1 })
    const { id } = await unico()
    await marcarGastoFijoPagado(id)
    await desmarcarGastoFijoPagado(id)
    expect(await unico()).toMatchObject({ cuotas_pagadas: 1, activo: 1 })
    expect(await totalEnMano()).toBe(500000)
  })

  it('sirve para lo que la versión anterior descontó sola al empezar el mes', async () => {
    const id = await db.gastos_fijos.add({ ...gym, activo: 1 })
    await db.movimientos_fijos_mensuales.add({ mes: '2026-12', tipo: 'gasto', referenciaId: id, nombre: 'Gimnasio', monto: 59000, moneda: 'ARS', monto_ars: 59000, cotizacion: 1, cuotas_pagadas: null, origen: 'cierre' })
    await desmarcarGastoFijoPagado(id)
    expect(await totalEnMano()).toBe(559000)
    expect((await gastosFijosDelMes()).pendiente.cantidad).toBe(1)
  })

  it('si pasó de suscripción a cuotas después de pagarlo, no retrocede ninguna', async () => {
    await crearGastoFijo(gym, true)
    await actualizarGastoFijo(await unico(), { ...gym, tipo: 'cuotas', totalCuotas: 3 })
    await desmarcarGastoFijoPagado((await unico()).id)
    expect(await unico()).toMatchObject({ cuotas_pagadas: 0, activo: 1 })
  })

  it('un pago de un mes cerrado no se puede desmarcar', async () => {
    await crearGastoFijo(gym, true)
    fijarFecha('2027-01-01')
    await expect(desmarcarGastoFijoPagado((await unico()).id)).rejects.toThrow(/no está pagado/)
    expect(await registrosDelMes('2026-12')).toHaveLength(1)
  })
})

describe('equivalente en pesos y pendiente del mes', () => {
  const claude = { id: 1, nombre: 'Claude', monto: 20, moneda: 'USD', tipo: 'suscripcion', activo: 1 }
  const reloj = { id: 2, nombre: 'Reloj', monto: 52000, moneda: 'ARS', tipo: 'cuotas', total_cuotas: 2, cuotas_pagadas: 1, activo: 1 }
  const luz = { id: 3, nombre: 'Luz', monto: 30000, moneda: 'ARS', tipo: 'servicio', activo: 1 }

  it('equivalenteARS: lo descontado este mes, o si no al dólar de hoy', () => {
    expect(equivalenteARS(claude, { descontadoArs: 34200, cotizacion: 1690 })).toBe(34200)
    expect(equivalenteARS(claude, { cotizacion: 1690 })).toBe(33800)
    expect(equivalenteARS(claude, {})).toBeNull()
    expect(equivalenteARS({ ...gym, activo: 1 })).toBe(59000)
  })

  it('suma solo lo que falta pagar', () => {
    expect(pendienteDelMes([claude, reloj, luz], new Map([[3, 30000]]), 1690))
      .toEqual({ total: 33800 + 52000, cantidad: 2, enDolares: true, sinCotizacion: false })
  })

  it('no cuenta terminados; sin cotización avisa', () => {
    expect(pendienteDelMes([claude, { ...reloj, activo: 0 }, luz], new Map(), null))
      .toEqual({ total: 30000, cantidad: 2, enDolares: true, sinCotizacion: true })
  })
})
