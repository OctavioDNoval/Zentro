import { describe, it, expect, beforeEach } from 'vitest'
import db from '../src/db/index.js'
import {
  crearGastoDiario, cambiarCategoriaGasto, crearIngresoEfimero, actualizarIngresoEfimero,
  crearIngresoFijo, actualizarIngresoFijo, crearAhorro, actualizarAhorro,
} from '../src/db/movimientos.js'
import { fijarFecha, prepararCuenta, totalEnMano, registrosDelMes } from './helpers.js'

beforeEach(async () => {
  fijarFecha('2026-12-12')
  await prepararCuenta({ total: 100000, mesFijosAplicado: '2026-12' })
})

describe('gastos diarios', () => {
  it('cargar un gasto lo descuenta al instante y queda con la fecha de hoy', async () => {
    await crearGastoDiario({ concepto: 'Súper', monto: 15000, categoriaId: '3' })
    expect(await totalEnMano()).toBe(85000)
    const [gasto] = await db.gastos_diarios.toArray()
    expect(gasto).toMatchObject({ concepto: 'Súper', monto: 15000, categoriaId: 3, fecha: '2026-12-12' })
  })

  it('cambiar la categoría no toca el total', async () => {
    const id = await crearGastoDiario({ concepto: 'Súper', monto: 15000, categoriaId: 1 })
    await cambiarCategoriaGasto(id, '4')
    expect((await db.gastos_diarios.get(id)).categoriaId).toBe(4)
    expect(await totalEnMano()).toBe(85000)
  })
})

describe('ingresos variables', () => {
  it('cargar uno lo suma al instante', async () => {
    await crearIngresoEfimero({ nombre: 'Venta', monto: 20000 })
    expect(await totalEnMano()).toBe(120000)
  })

  it('editar el monto ajusta el total solo por la diferencia', async () => {
    const id = await crearIngresoEfimero({ nombre: 'Venta', monto: 20000 })
    const ingreso = await db.ingresos_efimeros.get(id)

    await actualizarIngresoEfimero(ingreso, { nombre: 'Venta', monto: 26000, fecha: ingreso.fecha })
    expect(await totalEnMano()).toBe(126000)

    await actualizarIngresoEfimero(await db.ingresos_efimeros.get(id), { nombre: 'Venta', monto: 5000, fecha: ingreso.fecha })
    expect(await totalEnMano()).toBe(105000)
  })

  it('editar solo el nombre o la fecha no toca el total', async () => {
    const id = await crearIngresoEfimero({ nombre: 'Venta', monto: 20000 })
    await actualizarIngresoEfimero(await db.ingresos_efimeros.get(id), { nombre: 'Venta mesa', monto: 20000, fecha: '2026-12-01' })
    expect(await totalEnMano()).toBe(120000)
    expect(await db.ingresos_efimeros.get(id)).toMatchObject({ nombre: 'Venta mesa', fecha: '2026-12-01' })
  })
})

describe('ingresos fijos', () => {
  it('sin "sumar ahora" no toca el total y queda pendiente', async () => {
    const id = await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 5 }, false)
    expect(await totalEnMano()).toBe(100000)
    expect((await db.ingresos_fijos.get(id)).mes_aplicado).toBeNull()
    expect(await registrosDelMes('2026-12')).toHaveLength(0)
  })

  it('con "sumar ahora" lo suma y lo registra en el mes', async () => {
    const id = await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 5 }, true)
    expect(await totalEnMano()).toBe(900000)
    expect((await db.ingresos_fijos.get(id)).mes_aplicado).toBe('2026-12')
    expect(await registrosDelMes('2026-12', 'ingreso')).toMatchObject([{ referenciaId: id, monto_ars: 800000 }])
  })

  it('editar el monto de uno ya cobrado este mes no toca el total ni lo registrado', async () => {
    const id = await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 5 }, true)
    await actualizarIngresoFijo(await db.ingresos_fijos.get(id), { nombre: 'Sueldo nuevo', monto: 900000, diaCobro: 10 })

    expect(await totalEnMano()).toBe(900000)
    expect(await db.ingresos_fijos.get(id)).toMatchObject({ monto: 900000, dia_cobro: 10, nombre: 'Sueldo nuevo' })
    expect(await registrosDelMes('2026-12', 'ingreso')).toMatchObject([{ monto_ars: 800000, nombre: 'Sueldo nuevo' }])
  })

  it('editar uno pendiente tampoco toca el total', async () => {
    const id = await crearIngresoFijo({ nombre: 'Sueldo', monto: 800000, diaCobro: 5 }, false)
    await actualizarIngresoFijo(await db.ingresos_fijos.get(id), { nombre: 'Sueldo', monto: 900000, diaCobro: 5 })
    expect(await totalEnMano()).toBe(100000)
  })
})

describe('ahorros', () => {
  it('en pesos y descontando: sale del total', async () => {
    await crearAhorro({ nombre: 'Plazo fijo', monto: 30000, moneda: 'ARS' }, true)
    expect(await totalEnMano()).toBe(70000)
  })

  it('sin descontar: el total no cambia', async () => {
    await crearAhorro({ nombre: 'Colchón', monto: 30000, moneda: 'ARS' }, false)
    expect(await totalEnMano()).toBe(100000)
  })

  it('en dólares nunca se descuenta del total en pesos', async () => {
    const id = await crearAhorro({ nombre: 'Dólares', monto: 100, moneda: 'USD' }, true)
    expect(await totalEnMano()).toBe(100000)
    expect((await db.ahorros.get(id)).descontadoDeTotal).toBe(false)
  })

  it.each([
    // [descontado antes, monto antes, descontar después, monto después, moneda después, total esperado]
    ['subir el monto', true, 30000, true, 40000, 'ARS', 60000],
    ['bajar el monto', true, 30000, true, 10000, 'ARS', 90000],
    ['dejar de descontar', true, 30000, false, 30000, 'ARS', 100000],
    ['empezar a descontar', false, 30000, true, 30000, 'ARS', 70000],
    ['pasarlo a dólares', true, 30000, true, 100, 'USD', 100000],
    ['sin descontar, cambiar monto', false, 30000, false, 50000, 'ARS', 100000],
  ])('editar: %s', async (_, antes, montoAntes, despues, montoDespues, moneda, esperado) => {
    const id = await crearAhorro({ nombre: 'A', monto: montoAntes, moneda: 'ARS' }, antes)
    await actualizarAhorro(await db.ahorros.get(id), { nombre: 'A', monto: montoDespues, moneda }, despues)
    expect(await totalEnMano()).toBe(esperado)
  })
})

describe('meses cerrados: no se tocan', () => {
  it('no se puede mover un ingreso variable a un mes cerrado ni a una fecha futura', async () => {
    const id = await crearIngresoEfimero({ nombre: 'Venta', monto: 20000 })
    const ingreso = await db.ingresos_efimeros.get(id)
    await expect(actualizarIngresoEfimero(ingreso, { nombre: 'Venta', monto: 20000, fecha: '2026-11-30' })).rejects.toThrow(/este mes/)
    await expect(actualizarIngresoEfimero(ingreso, { nombre: 'Venta', monto: 20000, fecha: '2026-12-13' })).rejects.toThrow(/futura/)
    expect((await db.ingresos_efimeros.get(id)).fecha).toBe('2026-12-12')
    expect(await totalEnMano()).toBe(120000)
  })

  it('no se puede editar un ingreso variable de un mes cerrado', async () => {
    const id = await db.ingresos_efimeros.add({ nombre: 'Vieja', monto: 1000, fecha: '2026-11-20' })
    await expect(actualizarIngresoEfimero(await db.ingresos_efimeros.get(id), { nombre: 'Vieja', monto: 5000, fecha: '2026-12-01' })).rejects.toThrow(/mes ya cerrado/)
    expect(await totalEnMano()).toBe(100000)
  })

  it('cambiar la categoría de un gasto viejo sí se permite (no mueve plata)', async () => {
    const id = await db.gastos_diarios.add({ concepto: 'Viejo', monto: 1000, categoriaId: 1, fecha: '2026-11-20' })
    await cambiarCategoriaGasto(id, 5)
    expect((await db.gastos_diarios.get(id)).categoriaId).toBe(5)
  })
})
