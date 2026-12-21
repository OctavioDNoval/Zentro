import db from './index.js'
import { obtenerCotizacionBlue, convertirARS } from './moneda.js'
import { moverTotal, tablasTotal } from './estado-cuenta.js'

// Lógica de gastos fijos, en espejo de la de ingresos fijos.
// La fuente de verdad de "ya se descontó este mes" es el registro del mes en
// movimientos_fijos_mensuales (el mismo que usa el cierre y el Dashboard).

export const mesActualStr = () => `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`

export function snapshotGastoDelMes(gastoId, mes = mesActualStr()) {
  return db.movimientos_fijos_mensuales
    .where('mes').equals(mes)
    .filter((m) => m.tipo === 'gasto' && m.referenciaId === gastoId)
    .first()
}

async function cotizacionPara(moneda) {
  if (moneda !== 'USD') return 1
  const cot = await obtenerCotizacionBlue()
  if (!cot) throw new Error('No hay cotización del dólar disponible. Conectate a internet e intentá de nuevo.')
  return cot
}

// Crea un gasto fijo. Con descontarAhora se descuenta ya del total y cuenta como
// cobrado este mes (en cuotas, como primera cuota pagada).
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
    await moverTotal(-montoArs, `Gasto fijo: ${nombre} (descontado al cargarlo)`)
  })
}

// Edita un gasto fijo. Los cambios de monto o moneda rigen desde el próximo
// mes: si ya se descontó este mes, lo descontado queda como está (no se toca el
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

// Borra un gasto fijo. Si ya se descontó este mes, devuelve ese monto al total.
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

// Descuenta ahora un gasto fijo que figura como pendiente este mes (por ejemplo,
// uno cargado a mitad de mes que ya se pagó). Cuenta igual que si se hubiera
// cargado con "descontar ahora": en cuotas, suma una cuota pagada.
export async function descontarGastoFijoAhora(gasto) {
  const mes = mesActualStr()
  if (await snapshotGastoDelMes(gasto.id, mes)) throw new Error('Este gasto fijo ya se descontó este mes')
  const moneda = gasto.moneda || 'ARS'
  const cotizacion = await cotizacionPara(moneda)
  const montoArs = convertirARS(gasto.monto, moneda, cotizacion)
  const pagadas = (Number(gasto.cuotas_pagadas) || 0) + 1

  await db.transaction('rw', db.gastos_fijos, db.movimientos_fijos_mensuales, ...tablasTotal(), async () => {
    if (await snapshotGastoDelMes(gasto.id, mes)) throw new Error('Este gasto fijo ya se descontó este mes')
    await db.movimientos_fijos_mensuales.add({
      mes, tipo: 'gasto', referenciaId: gasto.id, nombre: gasto.nombre, monto: gasto.monto, moneda,
      monto_ars: montoArs, cotizacion,
      cuotas_pagadas: gasto.tipo === 'cuotas' ? pagadas : null,
      origen: 'manual', createdAt: new Date().toISOString(),
    })
    if (gasto.tipo === 'cuotas') {
      await db.gastos_fijos.update(gasto.id, { cuotas_pagadas: pagadas, ...(pagadas >= Number(gasto.total_cuotas) ? { activo: 0 } : {}) })
    }
    await moverTotal(-montoArs, `Gasto fijo: ${gasto.nombre} (marcado como pagado este mes)`)
  })
}

// Cuánto vale en pesos un gasto fijo: lo descontado este mes si ya se descontó,
// o si no, su monto al dólar de hoy. null si es en dólares y no hay cotización.
export function equivalenteARS(gasto, { descontadoArs, cotizacion } = {}) {
  if (Number.isFinite(descontadoArs)) return descontadoArs
  if ((gasto.moneda || 'ARS') !== 'USD') return Number(gasto.monto) || 0
  return cotizacion ? (Number(gasto.monto) || 0) * cotizacion : null
}

// Qué se va a descontar al empezar el mes que viene, con los gastos fijos activos
// de hoy (las cuotas ya completas no cuentan). Los dólares van al dólar de hoy, así
// que el total es estimado si hay alguno.
export function proyeccionProximoMes(gastos, cotizacion) {
  let total = 0
  let cantidad = 0
  let enDolares = false
  let sinCotizacion = false
  for (const g of gastos) {
    if (g.activo === 0) continue
    if (g.tipo === 'cuotas' && (Number(g.cuotas_pagadas) || 0) >= (Number(g.total_cuotas) || 0)) continue
    const ars = equivalenteARS(g, { cotizacion })
    if ((g.moneda || 'ARS') === 'USD') enDolares = true
    if (ars == null) { sinCotizacion = true; continue }
    total += ars
    cantidad += 1
  }
  return { total, cantidad, enDolares, sinCotizacion }
}
