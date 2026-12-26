import db from './index.js'
import { moverTotal, tablasTotal, $ } from './estado-cuenta.js'
import { nuevoMovimientoAhorro } from './movimientos-ahorro.js'
import { formatearMonto } from './moneda.js'
import { confirmarEliminar } from '../utils/confirmar.js'
import { snapshotGastoDelMes, borrarGastoFijo } from './gastos-fijos.js'
import { validarEditable, mesActualStr } from './movimientos.js'

// Cada función pide confirmación, borra y ajusta el total en mano, todo en una
// sola transacción. Devuelve true si se eliminó. La usan tanto los modales como
// deslizar para borrar.

const numero = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0)

function snapshotIngresoDelMes(ingresoId) {
  return db.movimientos_fijos_mensuales
    .where('mes').equals(mesActualStr())
    .filter((m) => m.tipo === 'ingreso' && m.referenciaId === ingresoId)
    .first()
}

export async function eliminarGastoDiario(gasto) {
  validarEditable(gasto)
  const ok = await confirmarEliminar({ tipo: 'gasto', nombre: gasto.concepto, monto: $(gasto.monto), detalle: 'El monto vuelve a tu total en mano.' })
  if (!ok) return false
  await db.transaction('rw', db.gastos_diarios, ...tablasTotal(), async () => {
    await db.gastos_diarios.delete(gasto.id)
    await moverTotal(numero(gasto.monto), `Borraste el gasto ${gasto.concepto}: vuelve al total`)
  })
  return true
}

export async function eliminarGastoFijo(gasto) {
  const snapshot = await snapshotGastoDelMes(gasto.id)
  const ok = await confirmarEliminar({
    tipo: 'gasto fijo', nombre: gasto.nombre, monto: formatearMonto(gasto.monto, gasto.moneda),
    detalle: snapshot
      ? `Ya se descontó este mes: si lo borrás, ${$(snapshot.monto_ars)} vuelven a tu total en mano. Si solo cambió el precio, no lo borres: editalo y el precio nuevo rige desde el mes que viene.`
      : undefined,
  })
  if (!ok) return false
  await borrarGastoFijo(gasto)
  return true
}

export async function eliminarIngresoEfimero(ingreso) {
  validarEditable(ingreso)
  const ok = await confirmarEliminar({ tipo: 'ingreso', nombre: ingreso.nombre, monto: $(ingreso.monto), detalle: 'El monto se descuenta de tu total en mano.' })
  if (!ok) return false
  await db.transaction('rw', db.ingresos_efimeros, ...tablasTotal(), async () => {
    await db.ingresos_efimeros.delete(ingreso.id)
    await moverTotal(-numero(ingreso.monto), `Borraste el ingreso ${ingreso.nombre}: sale del total`)
  })
  return true
}

// Si ya se cobró este mes, se descuenta lo que realmente se sumó (el registro
// del mes), que puede diferir del monto actual si después se editó.
export async function eliminarIngresoFijo(ingreso) {
  const snapshot = await snapshotIngresoDelMes(ingreso.id)
  const cobrado = snapshot ? numero(snapshot.monto_ars) : 0
  const ok = await confirmarEliminar({
    tipo: 'ingreso fijo', nombre: ingreso.nombre, monto: $(ingreso.monto),
    detalle: snapshot
      ? `Ya se sumó este mes: si lo borrás, ${$(cobrado)} se descuentan de tu total en mano. Si solo cambió el monto, no lo borres: editalo y el monto nuevo rige desde el mes que viene.`
      : undefined,
  })
  if (!ok) return false
  await db.transaction('rw', db.ingresos_fijos, db.movimientos_fijos_mensuales, ...tablasTotal(), async () => {
    await db.ingresos_fijos.delete(ingreso.id)
    if (!snapshot) return
    await db.movimientos_fijos_mensuales.delete(snapshot.id)
    await moverTotal(-cobrado, `Borraste el ingreso fijo ${ingreso.nombre}: sale lo sumado este mes`)
  })
  return true
}

export async function eliminarAhorro(ahorro) {
  const ok = await confirmarEliminar({ tipo: 'ahorro', nombre: ahorro.nombre, monto: formatearMonto(ahorro.monto, ahorro.moneda), detalle: ahorro.descontadoDeTotal ? 'El monto vuelve a tu total en mano.' : undefined })
  if (!ok) return false
  await db.transaction('rw', db.ahorros, db.movimientos_ahorro, ...tablasTotal(), async () => {
    await db.ahorros.delete(ahorro.id)
    if (!ahorro.descontadoDeTotal) return
    await db.movimientos_ahorro.add(nuevoMovimientoAhorro({ ahorroId: ahorro.id, nombre: ahorro.nombre, monto: -numero(ahorro.monto), origen: 'borrado' }))
    await moverTotal(numero(ahorro.monto), `Borraste el ahorro ${ahorro.nombre}: vuelve al total`)
  })
  return true
}
