import { describe, it, expect, beforeEach, vi } from 'vitest'
import db from '../src/db/index.js'
import { moverTotal } from '../src/db/estado-cuenta.js'
import { crearGastoDiario, crearIngresoEfimero, actualizarIngresoEfimero, crearIngresoFijo, crearAhorro, actualizarAhorro } from '../src/db/movimientos.js'
import { crearGastoFijo, borrarGastoFijo, marcarGastoFijoPagado, desmarcarGastoFijoPagado } from '../src/db/gastos-fijos.js'
import { ejecutarCierreMensual } from '../src/db/ciclo-mensual.js'
import { eliminarGastoDiario } from '../src/db/eliminar.js'
import { importarDatos } from '../src/db/exportImport.js'
import { fijarFecha, prepararCuenta, totalEnMano } from './helpers.js'

vi.mock('../src/utils/confirmar.js', () => ({ confirmarEliminar: vi.fn(() => Promise.resolve(true)) }))

const historial = () => db.historial_total.orderBy('id').toArray()

// El historial tiene que explicar el total: cada línea parte de la anterior
async function verificarCadena(inicial) {
  const filas = await historial()
  let total = inicial
  for (const f of filas) {
    total += f.delta
    expect(f.total).toBe(total)
  }
  expect(await totalEnMano()).toBe(total)
  return filas
}

beforeEach(async () => {
  fijarFecha('2026-12-12')
  await prepararCuenta({ total: 100000, mesFijosAplicado: '2026-12', cotizacionBlue: 1000 })
})

describe('historial del total', () => {
  it('cada operación deja una línea con qué la movió, cuánto y en cuánto quedó', async () => {
    await crearGastoDiario({ concepto: 'Súper', monto: 15000, categoriaId: 1 })
    expect(await historial()).toMatchObject([{ delta: -15000, total: 85000, descripcion: 'Gasto: Súper', dia: '2026-12-12' }])
  })

  it('una sesión completa: el historial explica el total peso por peso', async () => {
    const gasto = await crearGastoDiario({ concepto: 'Súper', monto: 15000, categoriaId: 1 })
    const ing = await crearIngresoEfimero({ nombre: 'Venta', monto: 20000 })
    await actualizarIngresoEfimero(await db.ingresos_efimeros.get(ing), { nombre: 'Venta', monto: 25000, fecha: '2026-12-12' })
    await crearIngresoFijo({ nombre: 'Sueldo', monto: 600000, diaCobro: 1 }, true)
    const ah = await crearAhorro({ nombre: 'Plazo fijo', monto: 50000, moneda: 'ARS' }, true)
    await actualizarAhorro(await db.ahorros.get(ah), { nombre: 'Plazo fijo', monto: 50000, moneda: 'ARS' }, false)
    await crearGastoFijo({ nombre: 'Gimnasio', monto: 59000, moneda: 'ARS', tipo: 'suscripcion' }, true)
    await borrarGastoFijo((await db.gastos_fijos.toArray())[0])
    await crearGastoFijo({ nombre: 'Gimnasio', monto: 65000, moneda: 'ARS', tipo: 'suscripcion' }, false)
    await marcarGastoFijoPagado((await db.gastos_fijos.toArray())[0].id)
    await eliminarGastoDiario(await db.gastos_diarios.get(gasto))

    const filas = await verificarCadena(100000)
    expect(filas.map((f) => f.descripcion)).toEqual([
      'Gasto: Súper',
      'Ingreso: Venta',
      'Editaste el ingreso Venta: de $20.000 a $25.000',
      'Ingreso fijo: Sueldo (sumado al cargarlo)',
      'Ahorro: Plazo fijo',
      'Editaste el ahorro Plazo fijo: deja de descontarse del total',
      'Gasto fijo: Gimnasio (pagado al cargarlo)',
      'Borraste el gasto fijo Gimnasio: vuelve lo descontado este mes',
      'Gasto fijo: Gimnasio (pagado)',
      'Borraste el gasto Súper: vuelve al total',
    ])
    // El caso del gimnasio queda a la vista: se descontó, volvió y se volvió a descontar
    expect(filas.filter((f) => f.descripcion.includes('Gimnasio')).map((f) => f.delta)).toEqual([-59000, 59000, -65000])
  })

  it('el inicio de mes deja una línea por ingreso fijo, y cada pago la suya', async () => {
    await crearIngresoFijo({ nombre: 'Sueldo', monto: 600000, diaCobro: 1 }, false)
    await crearGastoFijo({ nombre: 'Reloj', monto: 52000, moneda: 'ARS', tipo: 'cuotas', totalCuotas: 2 }, false)
    const { id } = (await db.gastos_fijos.toArray())[0]
    fijarFecha('2027-01-01')
    await ejecutarCierreMensual()
    await marcarGastoFijoPagado(id)
    await desmarcarGastoFijoPagado(id)

    const filas = await verificarCadena(100000)
    expect(filas.map((f) => [f.descripcion, f.delta])).toEqual([
      ['Inicio de mes: ingreso fijo Sueldo', 600000],
      ['Gasto fijo: Reloj (pagado, cuota 1/2)', -52000],
      ['Desmarcaste el gasto fijo Reloj: vuelve al total', 52000],
    ])
  })

  it('si algo falla a mitad de camino, no queda ni el cambio del total ni la línea', async () => {
    await expect(db.transaction('rw', db.gastos_diarios, db.estado_cuenta, db.historial_total, async () => {
      await moverTotal(-5000, 'Prueba')
      throw new Error('falla')
    })).rejects.toThrow('falla')
    expect(await totalEnMano()).toBe(100000)
    expect(await historial()).toHaveLength(0)
  })

  it('un monto inválido no se registra', () => {
    expect(() => moverTotal(NaN, 'x')).toThrow(/inválido/)
  })

  it('importar un respaldo queda registrado con el total importado', async () => {
    const respaldo = { version: 1, exportedAt: '2026-12-21T15:17:13.447Z', tables: { estado_cuenta: [{ id: 1, total_en_mano: 140660, mes_fijos_aplicado: '2026-12' }] } }
    await importarDatos({ text: async () => JSON.stringify(respaldo) })
    expect(await historial()).toMatchObject([{ delta: 0, total: 140660, descripcion: 'Importaste un respaldo del 2026-12-21' }])
  })
})
