import db from './index.js'
import { obtenerCotizacionBlueHoy, convertirARS } from './moneda.js'
import { moverTotal, tablasTotal } from './estado-cuenta.js'

// Lógica de gastos fijos. No se descuentan solos: cada mes arrancan pendientes y
// recién bajan del total en mano cuando se marcan como pagados.
//
// La fuente de verdad de "pagado este mes" es el registro del mes en
// movimientos_fijos_mensuales (el mismo que usa el Dashboard). Por eso no hay un
// campo que resetear al cambiar de mes: sin registro del mes, está pendiente.

export const mesActualStr = () => `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`

export function snapshotGastoDelMes(gastoId, mes = mesActualStr()) {
  return db.movimientos_fijos_mensuales
    .where('mes').equals(mes)
    .filter((m) => m.tipo === 'gasto' && m.referenciaId === gastoId)
    .first()
}

async function cotizacionPara(moneda) {
  if (moneda !== 'USD') return 1
  const cot = await obtenerCotizacionBlueHoy()
  if (!cot) throw new Error('No hay cotización del dólar disponible. Conectate a internet e intentá de nuevo.')
  return cot
}

// Crea un gasto fijo. Con descontarAhora se descuenta ya del total y cuenta como
// pagado este mes (en cuotas, como primera cuota pagada).
export async function crearGastoFijo({ nombre, monto, moneda, tipo, totalCuotas }, descontarAhora) {
  const mes = mesActualStr()
  const cotizacion = descontarAhora ? await cotizacionPara(moneda) : 1
  const ahora = new Date().toISOString()
  const data = { nombre, monto, moneda, tipo, activo: 1, createdAt: ahora }
  if (tipo === 'cuotas') {
    data.total_cuotas = totalCuotas
    data.cuotas_pagadas = descontarAhora ? 1 : 0
    if (descontarAhora && totalCuotas <= 1) data.activo = 0
  }

  await db.transaction('rw', db.gastos_fijos, db.movimientos_fijos_mensuales, ...tablasTotal(), async () => {
    const id = await db.gastos_fijos.add(data)
    if (!descontarAhora) return
    const montoArs = convertirARS(monto, moneda, cotizacion)
    await db.movimientos_fijos_mensuales.add({
      mes, tipo: 'gasto', referenciaId: id, nombre, monto, moneda,
      monto_ars: montoArs, cotizacion,
      cuotas_pagadas: tipo === 'cuotas' ? 1 : null,
      origen: 'alta', createdAt: ahora,
    })
    await moverTotal(-montoArs, `Gasto fijo: ${nombre} (pagado al cargarlo)`)
  })
}

// Edita un gasto fijo. Si ya se pagó este mes, los cambios de monto o moneda
// rigen desde el próximo pago: lo descontado queda como está (no se toca el
// total en mano ni el registro del mes). Solo se actualiza el nombre del registro.
export async function actualizarGastoFijo(gasto, { nombre, monto, moneda, tipo, totalCuotas }) {
  const snapshot = await snapshotGastoDelMes(gasto.id)

  const data = { nombre, monto, moneda, tipo }
  if (tipo === 'cuotas') {
    const pagadas = Number(gasto.cuotas_pagadas) || 0
    data.total_cuotas = totalCuotas
    data.cuotas_pagadas = pagadas
    // Si ya se pagaron todas, el gasto está terminado
    data.activo = pagadas >= totalCuotas ? 0 : 1
  } else {
    data.total_cuotas = null
    data.cuotas_pagadas = 0
    data.activo = 1
  }

  await db.transaction('rw', db.gastos_fijos, db.movimientos_fijos_mensuales, async () => {
    await db.gastos_fijos.update(gasto.id, data)
    if (snapshot && snapshot.nombre !== nombre) {
      await db.movimientos_fijos_mensuales.update(snapshot.id, { nombre })
    }
  })

  return { terminado: data.activo === 0 }
}

// Borra un gasto fijo. Si ya se pagó este mes, devuelve ese monto al total.
export async function borrarGastoFijo(gasto) {
  const snapshot = await snapshotGastoDelMes(gasto.id)
  await db.transaction('rw', db.gastos_fijos, db.movimientos_fijos_mensuales, ...tablasTotal(), async () => {
    await db.gastos_fijos.delete(gasto.id)
    if (!snapshot) return
    await db.movimientos_fijos_mensuales.delete(snapshot.id)
    const monto = Number(snapshot.monto_ars) || 0
    if (monto > 0) await moverTotal(monto, `Borraste el gasto fijo ${gasto.nombre}: vuelve lo descontado este mes`)
  })
}

// Marca un gasto fijo como pagado este mes: lo descuenta del total y deja el
// registro del mes. En cuotas suma una; la última da el gasto por terminado, pero
// sigue a la vista hasta que cambie el mes (ver gastosFijosDelMes).
export async function marcarGastoFijoPagado(gastoId) {
  const mes = mesActualStr()
  const cotizacion = await cotizacionPara((await db.gastos_fijos.get(gastoId))?.moneda)

  await db.transaction('rw', db.gastos_fijos, db.movimientos_fijos_mensuales, ...tablasTotal(), async () => {
    const gasto = await db.gastos_fijos.get(gastoId)
    if (!gasto) throw new Error('Este gasto fijo ya no existe')
    if (await snapshotGastoDelMes(gastoId, mes)) throw new Error('Este gasto fijo ya está pagado este mes')

    const moneda = gasto.moneda || 'ARS'
    const montoArs = convertirARS(gasto.monto, moneda, cotizacion)
    const pagadas = gasto.tipo === 'cuotas' ? (Number(gasto.cuotas_pagadas) || 0) + 1 : null

    await db.movimientos_fijos_mensuales.add({
      mes, tipo: 'gasto', referenciaId: gastoId, nombre: gasto.nombre, monto: gasto.monto, moneda,
      monto_ars: montoArs, cotizacion, cuotas_pagadas: pagadas,
      origen: 'manual', createdAt: new Date().toISOString(),
    })
    if (pagadas) {
      await db.gastos_fijos.update(gastoId, { cuotas_pagadas: pagadas, activo: pagadas >= Number(gasto.total_cuotas) ? 0 : 1 })
    }
    const cuota = pagadas ? `, cuota ${pagadas}/${gasto.total_cuotas}` : ''
    await moverTotal(-montoArs, `Gasto fijo: ${gasto.nombre} (pagado${cuota})`)
  })
}

// Deshace el pago de este mes: vuelve al total lo que realmente se descontó (no el
// monto actual, que pudo editarse después) y, en cuotas, retrocede una.
export async function desmarcarGastoFijoPagado(gastoId) {
  await db.transaction('rw', db.gastos_fijos, db.movimientos_fijos_mensuales, ...tablasTotal(), async () => {
    const snapshot = await snapshotGastoDelMes(gastoId)
    if (!snapshot) throw new Error('Este gasto fijo no está pagado este mes')
    const gasto = await db.gastos_fijos.get(gastoId)

    await db.movimientos_fijos_mensuales.delete(snapshot.id)
    // Si después de pagarlo se cambió el tipo, no hay cuota que retroceder
    if (gasto?.tipo === 'cuotas' && snapshot.cuotas_pagadas) {
      await db.gastos_fijos.update(gastoId, { cuotas_pagadas: Math.max((Number(gasto.cuotas_pagadas) || 0) - 1, 0), activo: 1 })
    }
    await moverTotal(Number(snapshot.monto_ars) || 0, `Desmarcaste el gasto fijo ${snapshot.nombre}: vuelve al total`)
  })
}

// Los gastos fijos que se ven este mes: los activos y los que se terminaron de
// pagar este mes (la última cuota). `pagados`: id → cuánto se descontó en pesos.
export async function gastosFijosDelMes(mes = mesActualStr()) {
  const [todos, registros, blue] = await Promise.all([
    db.gastos_fijos.toArray(),
    db.movimientos_fijos_mensuales.where('mes').equals(mes).filter((m) => m.tipo === 'gasto').toArray(),
    db.cotizaciones.get('blue'),
  ])
  const pagados = new Map(registros.map((m) => [m.referenciaId, Number(m.monto_ars) || 0]))
  const gastos = todos.filter((g) => g.activo === 1 || pagados.has(g.id))
  const cotizacion = blue?.venta ?? null
  return { gastos, pagados, cotizacion, pendiente: pendienteDelMes(gastos, pagados, cotizacion) }
}

// Cuánto vale en pesos un gasto fijo: lo descontado este mes si ya se pagó,
// o si no, su monto al dólar de hoy. null si es en dólares y no hay cotización.
export function equivalenteARS(gasto, { descontadoArs, cotizacion } = {}) {
  if (Number.isFinite(descontadoArs)) return descontadoArs
  if ((gasto.moneda || 'ARS') !== 'USD') return Number(gasto.monto) || 0
  return cotizacion ? (Number(gasto.monto) || 0) * cotizacion : null
}

// Cuánto falta pagar este mes. Los dólares van a la última cotización conocida, así
// que el total es estimado si hay alguno.
export function pendienteDelMes(gastos, pagados, cotizacion) {
  const r = { total: 0, cantidad: 0, enDolares: false, sinCotizacion: false }
  for (const g of gastos) {
    if (g.activo === 0 || pagados.has(g.id)) continue
    r.cantidad += 1
    if (g.moneda === 'USD') r.enDolares = true
    const ars = equivalenteARS(g, { cotizacion })
    if (ars == null) r.sinCotizacion = true
    else r.total += ars
  }
  return r
}
