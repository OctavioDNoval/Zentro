import db from './index.js'
import { obtenerCotizacionBlue, convertirARS } from './moneda.js'
import { moverTotal, tablasTotal } from './estado-cuenta.js'

function pad(n) {
  return String(n).padStart(2, '0')
}

function mesActualStr() {
  const hoy = new Date()
  return `${hoy.getFullYear()}-${pad(hoy.getMonth() + 1)}`
}

function mesAnteriorStr(mes) {
  const [y, m] = mes.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`
}

function mesSiguienteStr(mes) {
  const [y, m] = mes.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`
}

function primerDiaMes(mes) {
  return `${mes}-01`
}

function finMesExclusivo(mes) {
  return `${mesSiguienteStr(mes)}-01`
}

function numero(valor) {
  const n = Number(valor)
  return Number.isFinite(n) ? n : 0
}

function mesDeCreatedAt(valor) {
  if (valor instanceof Date) return `${valor.getFullYear()}-${pad(valor.getMonth() + 1)}`
  const mes = String(valor || '').slice(0, 7)
  return /^\d{4}-\d{2}$/.test(mes) ? mes : null
}

function fechaISO(valor) {
  if (valor instanceof Date) return valor.toISOString()
  return String(valor || '')
}

function listarMeses(desde, hasta) {
  const meses = []
  let actual = desde
  let seguridad = 0

  while (actual <= hasta && seguridad < 600) {
    meses.push(actual)
    actual = mesSiguienteStr(actual)
    seguridad += 1
  }

  return meses
}

async function primerMesConDatos() {
  const [gasto, ingreso, fijo, ingresosFijos, gastosFijos, reporte] = await Promise.all([
    db.gastos_diarios.orderBy('fecha').first(),
    db.ingresos_efimeros.orderBy('fecha').first(),
    db.movimientos_fijos_mensuales.orderBy('mes').first(),
    db.ingresos_fijos.toArray(),
    db.gastos_fijos.toArray(),
    db.resumen_mensual.orderBy('mes').first(),
  ])

  const meses = []

  if (gasto?.fecha) meses.push(String(gasto.fecha).slice(0, 7))
  if (ingreso?.fecha) meses.push(String(ingreso.fecha).slice(0, 7))
  if (fijo?.mes) meses.push(String(fijo.mes).slice(0, 7))
  if (reporte?.mes) meses.push(String(reporte.mes).slice(0, 7))

  for (const row of [...ingresosFijos, ...gastosFijos]) {
    const mes = mesDeCreatedAt(row?.createdAt)
    if (mes) meses.push(mes)
  }

  const validos = meses.filter((mes) => /^\d{4}-\d{2}$/.test(mes)).sort()
  return validos[0] || mesActualStr()
}

// Lo ahorrado neto de cada mes: { '2026-12': 100000 }. Negativo si se retiró más
// de lo que se apartó.
export async function ahorradoPorMes() {
  const porMes = {}
  for (const m of await db.movimientos_ahorro.toArray()) {
    porMes[m.mes] = (porMes[m.mes] ?? 0) + numero(m.monto)
  }
  return porMes
}

// Calcula ingresos, gastos y diferencia de un mes. Lo ahorrado no es un gasto: se
// resta aparte, en el balance del Dashboard (ver ahorradoPorMes). Es SOLO un cálculo: no toca el
// total en mano ni los ahorros. Se usa para guardar el reporte de cada mes
// cerrado y para mostrar el mes en curso en vivo en el Dashboard.
export async function calcularReporte(mes) {
  const [gastosDiarios, ingresosEfimeros, fijos] = await Promise.all([
    db.gastos_diarios.where('fecha').between(primerDiaMes(mes), finMesExclusivo(mes), true, false).toArray(),
    db.ingresos_efimeros.where('fecha').between(primerDiaMes(mes), finMesExclusivo(mes), true, false).toArray(),
    db.movimientos_fijos_mensuales.where('mes').equals(mes).toArray(),
  ])

  const totalGastosDiarios = gastosDiarios.reduce((s, g) => s + numero(g.monto), 0)
  const totalIngresosEfimeros = ingresosEfimeros.reduce((s, i) => s + numero(i.monto), 0)
  const totalIngresosFijos = fijos
    .filter((f) => f.tipo === 'ingreso')
    .reduce((s, f) => s + numero(f.monto_ars), 0)
  const totalGastosFijos = fijos
    .filter((f) => f.tipo === 'gasto')
    .reduce((s, f) => s + numero(f.monto_ars), 0)

  const totalIngresos = totalIngresosFijos + totalIngresosEfimeros
  const totalGastos = totalGastosFijos + totalGastosDiarios
  const diferencia = totalIngresos - totalGastos

  return {
    mes,
    total_ingresos_fijos: totalIngresosFijos,
    total_ingresos_efimeros: totalIngresosEfimeros,
    total_gastos_fijos: totalGastosFijos,
    total_gastos_diarios: totalGastosDiarios,
    total_ingresos: totalIngresos,
    total_gastos: totalGastos,
    diferencia,
    version: 2,
    createdAt: new Date().toISOString(),
  }
}

async function generarReportesPendientes() {
  const mesActual = mesActualStr()
  const hasta = mesAnteriorStr(mesActual)
  const desde = await primerMesConDatos()

  if (desde > hasta) return 0

  let generados = 0

  for (const mes of listarMeses(desde, hasta)) {
    const existente = await db.resumen_mensual.where('mes').equals(mes).first()
    if (existente) continue

    await db.resumen_mensual.add(await calcularReporte(mes))
    generados += 1
  }

  return generados
}

async function crearSnapshotsTransicion(mes, fechaCiclo) {
  const fechaCicloStr = fechaISO(fechaCiclo)

  const [ingresos, gastos, cotizacion] = await Promise.all([
    db.ingresos_fijos.where('activo').equals(1).toArray(),
    db.gastos_fijos.toArray(),
    obtenerCotizacionBlue(),
  ])

  const ahora = new Date().toISOString()
  const snapshots = []

  for (const ingreso of ingresos) {
    if (ingreso.mes_aplicado !== mes) continue
    const monto = numero(ingreso.monto)
    if (monto <= 0) continue

    snapshots.push({
      mes,
      tipo: 'ingreso',
      referenciaId: ingreso.id,
      nombre: ingreso.nombre || 'Ingreso fijo',
      monto,
      moneda: 'ARS',
      monto_ars: monto,
      cotizacion: 1,
      origen: 'migracion',
      createdAt: ahora,
    })
  }

  for (const gasto of gastos) {
    if (fechaCicloStr && gasto.createdAt && fechaISO(gasto.createdAt) > fechaCicloStr) continue
    if (gasto.tipo === 'cuotas' && (gasto.activo !== 1 || numero(gasto.cuotas_pagadas) <= 0)) continue
    if (gasto.tipo !== 'cuotas' && gasto.activo === 0) continue

    const monto = numero(gasto.monto)
    if (monto <= 0) continue

    const moneda = gasto.moneda || 'ARS'
    if (moneda === 'USD' && !cotizacion) continue

    const montoArs = convertirARS(monto, moneda, cotizacion)

    snapshots.push({
      mes,
      tipo: 'gasto',
      referenciaId: gasto.id,
      nombre: gasto.nombre || 'Gasto fijo',
      monto,
      moneda,
      monto_ars: montoArs,
      cotizacion: moneda === 'USD' ? cotizacion : 1,
      cuotas_pagadas: gasto.tipo === 'cuotas' ? numero(gasto.cuotas_pagadas) : null,
      origen: 'migracion',
      createdAt: ahora,
    })
  }

  if (snapshots.length > 0) {
    await db.movimientos_fijos_mensuales.bulkAdd(snapshots)
  }
}

async function migrarEstadoCierre() {
  const estado = await db.estado_cuenta.get(1)
  if (!estado || estado.mes_fijos_aplicado) return

  const mes = mesActualStr()
  const mesPrev = mesAnteriorStr(mes)

  const [snapshotsCount, reporteAnterior, ingresos] = await Promise.all([
    db.movimientos_fijos_mensuales.where('mes').equals(mes).count(),
    db.resumen_mensual.where('mes').equals(mesPrev).first(),
    db.ingresos_fijos.where('activo').equals(1).toArray(),
  ])

  const ingresosAplicados = ingresos.some((ingreso) => ingreso.mes_aplicado === mes)
  const yaAplicado = snapshotsCount > 0 || ingresosAplicados || Boolean(reporteAnterior)

  if (!yaAplicado) return

  if (snapshotsCount === 0) {
    await crearSnapshotsTransicion(mes, reporteAnterior?.createdAt || estado.updatedAt)
  }

  await db.estado_cuenta.update(1, {
    mes_fijos_aplicado: mes,
    updatedAt: new Date().toISOString(),
  })
}

// Empieza el mes: suma los ingresos fijos. Los gastos fijos no se descuentan acá,
// quedan pendientes hasta que se marcan como pagados (ver gastos-fijos.js).
async function iniciarMes() {
  const mes = mesActualStr()

  return db.transaction('rw', db.ingresos_fijos, db.gastos_fijos, db.movimientos_fijos_mensuales, ...tablasTotal(), async () => {
    const estado = await db.estado_cuenta.get(1)
    if (!estado || estado.mes_fijos_aplicado === mes) return { aplicado: false, delta: 0 }

    const ahora = new Date().toISOString()
    let delta = 0

    for (const ingreso of await db.ingresos_fijos.where('activo').equals(1).toArray()) {
      const monto = numero(ingreso.monto)
      if (ingreso.mes_aplicado === mes || monto <= 0) continue
      const nombre = ingreso.nombre || 'Ingreso fijo'

      await db.ingresos_fijos.update(ingreso.id, { mes_aplicado: mes })
      await db.movimientos_fijos_mensuales.add({
        mes, tipo: 'ingreso', referenciaId: ingreso.id, nombre, monto, moneda: 'ARS',
        monto_ars: monto, cotizacion: 1, origen: 'cierre', createdAt: ahora,
      })
      await moverTotal(monto, `Inicio de mes: ingreso fijo ${nombre}`)
      delta += monto
    }

    // Cuotas ya completas que quedaron activas: se dan por terminadas
    await db.gastos_fijos
      .where('tipo').equals('cuotas')
      .filter((g) => g.activo === 1 && numero(g.cuotas_pagadas) >= numero(g.total_cuotas))
      .modify({ activo: 0 })

    await db.estado_cuenta.update(1, { mes_fijos_aplicado: mes, updatedAt: ahora })
    return { aplicado: true, delta }
  })
}

async function ejecutarCierre() {
  const estado = await db.estado_cuenta.get(1)
  if (!estado) return { reportesGenerados: 0, mesIniciado: false, delta: 0 }

  await migrarEstadoCierre()

  const reportesGenerados = await generarReportesPendientes()
  const inicio = await iniciarMes()

  return {
    reportesGenerados,
    mesIniciado: inicio.aplicado,
    delta: inicio.delta,
  }
}

let ejecucion = null

export function ejecutarCierreMensual() {
  if (ejecucion) return ejecucion

  ejecucion = ejecutarCierre().finally(() => {
    ejecucion = null
  })

  return ejecucion
}
