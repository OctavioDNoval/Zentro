// Lo que se apartó del total en mano para ahorrar (monto > 0) o volvió de un
// ahorro al total (monto < 0), con el mes en que pasó. El Dashboard lo resta en
// el balance de ese mes. Queda aparte de `ahorros` para que usar en enero un
// ahorro de diciembre no cambie el balance de diciembre, que ya está cerrado.
//
// Este archivo no importa la base: lo usa la migración del esquema (index.js).

const pad = (n) => String(n).padStart(2, '0')
const mesLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`

export function nuevoMovimientoAhorro({ ahorroId, nombre, monto, origen }) {
  const ahora = new Date()
  return { mes: mesLocal(ahora), ahorroId, nombre, monto, origen, createdAt: ahora.toISOString() }
}

// Para bases y respaldos anteriores a esta tabla: cada ahorro descontado del
// total cuenta, con su monto actual, en el mes en que se cargó.
export function reconstruirMovimientosAhorro(ahorros) {
  return ahorros.flatMap((a) => {
    const fecha = new Date(a.createdAt)
    const monto = Number(a.monto)
    if (!a.descontadoDeTotal || !(monto > 0) || Number.isNaN(fecha.getTime())) return []
    return [{ mes: mesLocal(fecha), ahorroId: a.id, nombre: a.nombre, monto, origen: 'migracion', createdAt: fecha.toISOString() }]
  })
}
