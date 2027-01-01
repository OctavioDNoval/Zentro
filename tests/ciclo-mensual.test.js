import { describe, it, expect, beforeEach } from 'vitest'
import db from '../src/db/index.js'
import { ejecutarCierreMensual, calcularReporte } from '../src/db/ciclo-mensual.js'
import { crearGastoFijo, actualizarGastoFijo, marcarGastoFijoPagado, gastosFijosDelMes } from '../src/db/gastos-fijos.js'
import { crearIngresoFijo, crearGastoDiario, crearIngresoEfimero } from '../src/db/movimientos.js'
import { fijarFecha, prepararCuenta, totalEnMano, registrosDelMes } from './helpers.js'

// Arranca en diciembre con el cierre de diciembre ya hecho
beforeEach(async () => {
  fijarFecha('2026-12-12')
  await prepararCuenta({ total: 1000000, mesFijosAplicado: '2026-12', cotizacionBlue: 1000 })
})

const pasarAEnero = () => fijarFecha('2027-01-01')

const unico = async () => (await db.gastos_fijos.toArray())[0]

describe('inicio de mes', () => {
  it('suma los ingresos fijos y deja los gastos fijos pendientes, sin descontarlos', async () => {
    await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 1 }, false)
    await crearGastoFijo({ nombre: 'Gimnasio', monto: 59000, moneda: 'ARS', tipo: 'suscripcion' }, false)
    await crearGastoFijo({ nombre: 'Netflix', monto: 10, moneda: 'USD', tipo: 'suscripcion' }, false)

    pasarAEnero()
    const r = await ejecutarCierreMensual()

    expect(r).toMatchObject({ mesIniciado: true, delta: 800000 })
    expect(await totalEnMano()).toBe(1800000)
    expect((await db.estado_cuenta.get(1)).mes_fijos_aplicado).toBe('2027-01')
    expect(await registrosDelMes('2027-01')).toMatchObject([{ tipo: 'ingreso', monto_ars: 800000 }])
    expect((await gastosFijosDelMes()).pendiente).toMatchObject({ cantidad: 2, total: 69000 })
  })

  it('un gasto fijo pagado en diciembre vuelve a estar pendiente en enero, con el monto editado', async () => {
    await crearGastoFijo({ nombre: 'Gimnasio', monto: 59000, moneda: 'ARS', tipo: 'suscripcion' }, true)
    await actualizarGastoFijo(await unico(), { nombre: 'Gimnasio', monto: 65000, moneda: 'ARS', tipo: 'suscripcion' })
    expect(await totalEnMano()).toBe(941000)

    pasarAEnero()
    await ejecutarCierreMensual()
    expect(await totalEnMano()).toBe(941000)
    await marcarGastoFijoPagado((await unico()).id)
    expect(await totalEnMano()).toBe(941000 - 65000)
    // Diciembre queda con lo que se pagó de verdad
    expect(await registrosDelMes('2026-12', 'gasto')).toMatchObject([{ monto_ars: 59000 }])
  })

  it('correrlo varias veces en el mismo mes no suma nada dos veces', async () => {
    await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 1 }, false)
    pasarAEnero()
    await ejecutarCierreMensual()
    await ejecutarCierreMensual()
    await Promise.all([ejecutarCierreMensual(), ejecutarCierreMensual()])
    expect(await totalEnMano()).toBe(1800000)
    expect(await registrosDelMes('2027-01')).toHaveLength(1)
  })

  it('no vuelve a sumar un ingreso fijo ya cobrado este mes', async () => {
    await db.estado_cuenta.update(1, { mes_fijos_aplicado: '2026-11' })
    await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 1 }, true)
    await ejecutarCierreMensual()
    expect(await totalEnMano()).toBe(1800000)
  })

  it('con gastos en dólares y sin cotización el mes empieza igual', async () => {
    await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 1 }, false)
    await crearGastoFijo({ nombre: 'Netflix', monto: 10, moneda: 'USD', tipo: 'suscripcion' }, false)
    await db.cotizaciones.clear()
    pasarAEnero()
    await ejecutarCierreMensual()
    expect(await totalEnMano()).toBe(1800000)
  })

  it('las cuotas que no se marcaron no avanzan ni se acumulan', async () => {
    await crearGastoFijo({ nombre: 'Reloj', monto: 52000, moneda: 'ARS', tipo: 'cuotas', totalCuotas: 2 }, true)
    pasarAEnero()
    await ejecutarCierreMensual()
    fijarFecha('2027-02-01')
    await ejecutarCierreMensual()
    expect(await unico()).toMatchObject({ cuotas_pagadas: 1, activo: 1 })
    expect((await gastosFijosDelMes()).pendiente).toMatchObject({ cantidad: 1, total: 52000 })
    expect(await totalEnMano()).toBe(948000)
  })

  it('cuotas completas que quedaron activas se dan por terminadas sin cobrar', async () => {
    await db.gastos_fijos.add({ nombre: 'Viejo', monto: 1000, moneda: 'ARS', tipo: 'cuotas', total_cuotas: 3, cuotas_pagadas: 3, activo: 1 })
    pasarAEnero()
    await ejecutarCierreMensual()
    expect((await unico()).activo).toBe(0)
    expect(await totalEnMano()).toBe(1000000)
  })
})

describe('reportes mensuales', () => {
  it('al empezar enero se guarda el reporte de diciembre', async () => {
    await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 1 }, true)
    await crearGastoFijo({ nombre: 'Gimnasio', monto: 59000, moneda: 'ARS', tipo: 'suscripcion' }, true)
    await crearGastoDiario({ concepto: 'Súper', monto: 40000, categoriaId: 3 })
    await crearIngresoEfimero({ nombre: 'Venta', monto: 15000 })

    pasarAEnero()
    const r = await ejecutarCierreMensual()
    expect(r.reportesGenerados).toBe(1)

    const dic = await db.resumen_mensual.where('mes').equals('2026-12').first()
    expect(dic).toMatchObject({
      total_ingresos_fijos: 800000, total_ingresos_efimeros: 15000,
      total_gastos_fijos: 59000, total_gastos_diarios: 40000,
      total_ingresos: 815000, total_gastos: 99000, diferencia: 716000,
    })
  })

  it('el reporte no se duplica ni se recalcula en cierres posteriores', async () => {
    await crearGastoDiario({ concepto: 'Súper', monto: 40000, categoriaId: 3 })
    pasarAEnero()
    await ejecutarCierreMensual()
    await ejecutarCierreMensual()
    expect(await db.resumen_mensual.where('mes').equals('2026-12').count()).toBe(1)
  })

  it('calcularReporte solo cuenta lo del mes pedido y no toca el total', async () => {
    await db.gastos_diarios.bulkAdd([
      { concepto: 'Nov', monto: 1000, categoriaId: 1, fecha: '2026-11-30' },
      { concepto: 'Dic', monto: 2000, categoriaId: 1, fecha: '2026-12-01' },
      { concepto: 'Dic', monto: 3000, categoriaId: 1, fecha: '2026-12-31' },
      { concepto: 'Ene', monto: 4000, categoriaId: 1, fecha: '2027-01-01' },
    ])
    const r = await calcularReporte('2026-12')
    expect(r.total_gastos_diarios).toBe(5000)
    expect(await totalEnMano()).toBe(1000000)
  })
})

describe('cuenta nueva', () => {
  it('la primera vez deja los gastos fijos pendientes', async () => {
    await db.estado_cuenta.update(1, { mes_fijos_aplicado: null })
    await db.gastos_fijos.add({ nombre: 'Luz', monto: 30000, moneda: 'ARS', tipo: 'servicio', activo: 1, createdAt: '2026-12-10T10:00:00.000Z' })
    await ejecutarCierreMensual()
    expect(await totalEnMano()).toBe(1000000)
    expect((await db.estado_cuenta.get(1)).mes_fijos_aplicado).toBe('2026-12')
  })
})
