import db from './index.js'

// Altas y ediciones que mueven el total en mano. Cada función hace todo en una
// sola transacción: o se guarda el movimiento y se ajusta el total, o nada.

const pad = (n) => String(n).padStart(2, '0')
export const hoyStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const mesActualStr = () => hoyStr().slice(0, 7)
const ahoraISO = () => new Date().toISOString()

// Los meses ya cerrados no se tocan: su reporte ya se guardó. Solo se pueden
// editar o borrar movimientos del mes en curso, con fecha hasta hoy.
export const esDelMesEnCurso = (fecha) => String(fecha ?? '').slice(0, 7) === mesActualStr()
export function validarFechaDelMes(fecha) {
  const f = String(fecha ?? '').slice(0, 10)
  if (!esDelMesEnCurso(f) || f > hoyStr()) throw new Error('La fecha tiene que ser de este mes y no puede ser futura')
}
export function validarEditable(mov) {
  if (!esDelMesEnCurso(mov?.fecha)) throw new Error('Es de un mes ya cerrado: no se puede modificar')
}
const numero = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0)

async function moverTotal(delta) {
  if (!Number.isFinite(delta)) throw new Error('Monto inválido')
  if (delta === 0) return
  const estado = await db.estado_cuenta.get(1)
  const actual = Number.isFinite(estado?.total_en_mano) ? estado.total_en_mano : 0
  await db.estado_cuenta.update(1, { total_en_mano: actual + delta, updatedAt: ahoraISO() })
}

// ── Gastos diarios ──────────────────────────────────────────────────────────

export function crearGastoDiario({ concepto, monto, categoriaId }) {
  return db.transaction('rw', db.gastos_diarios, db.estado_cuenta, async () => {
    const id = await db.gastos_diarios.add({ concepto, monto, categoriaId: Number(categoriaId), fecha: hoyStr(), createdAt: ahoraISO() })
    await moverTotal(-monto)
    return id
  })
}

// Cambiar la categoría no mueve plata, así que se permite en cualquier mes
export function cambiarCategoriaGasto(gastoId, categoriaId) {
  return db.gastos_diarios.update(gastoId, { categoriaId: Number(categoriaId) })
}

// ── Ingresos variables (únicos) ─────────────────────────────────────────────

export function crearIngresoEfimero({ nombre, monto }) {
  return db.transaction('rw', db.ingresos_efimeros, db.estado_cuenta, async () => {
    const id = await db.ingresos_efimeros.add({ nombre, monto, fecha: hoyStr(), createdAt: ahoraISO() })
    await moverTotal(monto)
    return id
  })
}

// Editar el monto ajusta el total en mano por la diferencia, al instante.
export async function actualizarIngresoEfimero(ingreso, { nombre, monto, fecha }) {
  validarEditable(ingreso)
  validarFechaDelMes(fecha)
  return db.transaction('rw', db.ingresos_efimeros, db.estado_cuenta, async () => {
    await db.ingresos_efimeros.update(ingreso.id, { nombre, monto, fecha })
    await moverTotal(monto - numero(ingreso.monto))
  })
}

// ── Ingresos fijos ──────────────────────────────────────────────────────────

export function crearIngresoFijo({ nombre, monto, diaCobro }, sumarAhora) {
  const mes = mesActualStr()
  return db.transaction('rw', db.ingresos_fijos, db.movimientos_fijos_mensuales, db.estado_cuenta, async () => {
    const id = await db.ingresos_fijos.add({
      nombre, monto, dia_cobro: diaCobro, activo: 1, mes_aplicado: sumarAhora ? mes : null, createdAt: ahoraISO(),
    })
    if (!sumarAhora) return id
    await moverTotal(monto)
    await db.movimientos_fijos_mensuales.add({
      mes, tipo: 'ingreso', referenciaId: id, nombre, monto, moneda: 'ARS',
      monto_ars: monto, cotizacion: 1, origen: 'alta', createdAt: ahoraISO(),
    })
    return id
  })
}

// El monto nuevo rige desde el próximo mes: si ya se cobró este mes, lo sumado
// queda como está. Solo se actualiza el nombre del registro del mes.
export function actualizarIngresoFijo(ingreso, { nombre, monto, diaCobro }) {
  const mes = mesActualStr()
  return db.transaction('rw', db.ingresos_fijos, db.movimientos_fijos_mensuales, async () => {
    await db.ingresos_fijos.update(ingreso.id, { nombre, monto, dia_cobro: diaCobro })
    if (ingreso.mes_aplicado !== mes) return
    const snapshot = await db.movimientos_fijos_mensuales
      .where('mes').equals(mes)
      .filter((m) => m.tipo === 'ingreso' && m.referenciaId === ingreso.id)
      .first()
    if (snapshot && snapshot.nombre !== nombre) {
      await db.movimientos_fijos_mensuales.update(snapshot.id, { nombre })
    }
  })
}

// ── Ahorros ─────────────────────────────────────────────────────────────────
// Solo los ahorros en pesos pueden descontarse del total en mano.

export function crearAhorro({ nombre, monto, moneda }, descontarDelTotal) {
  const descuenta = moneda === 'ARS' && Boolean(descontarDelTotal)
  return db.transaction('rw', db.ahorros, db.estado_cuenta, async () => {
    const id = await db.ahorros.add({ nombre, monto, moneda, descontadoDeTotal: descuenta, createdAt: ahoraISO(), updatedAt: ahoraISO() })
    if (descuenta) await moverTotal(-monto)
    return id
  })
}

export function actualizarAhorro(ahorro, { nombre, monto, moneda }, descontarDelTotal) {
  const antes = ahorro.descontadoDeTotal ? numero(ahorro.monto) : 0
  const descuenta = moneda === 'ARS' && Boolean(descontarDelTotal)
  const despues = descuenta ? monto : 0
  return db.transaction('rw', db.ahorros, db.estado_cuenta, async () => {
    await db.ahorros.update(ahorro.id, { nombre, monto, moneda, descontadoDeTotal: descuenta, updatedAt: ahoraISO() })
    // Lo que estaba descontado vuelve y se descuenta lo nuevo
    await moverTotal(antes - despues)
  })
}
