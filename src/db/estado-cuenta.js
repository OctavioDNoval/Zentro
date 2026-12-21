import db from './index.js'
import { formatearARSCompacto } from './moneda.js'

// Único punto de la app que cambia el total en mano. Cada cambio deja una línea
// en historial_total con qué lo movió, cuánto y en cuánto quedó, así siempre se
// puede rastrear de dónde sale el número.
//
// Si se llama dentro de una transacción, esa transacción tiene que incluir
// TABLAS_TOTAL (Dexie avisa con un error si falta alguna).
export const tablasTotal = () => [db.estado_cuenta, db.historial_total]

const pad = (n) => String(n).padStart(2, '0')
const diaLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export function moverTotal(delta, descripcion) {
  if (!Number.isFinite(delta)) throw new Error('Monto inválido')
  if (delta === 0) return Promise.resolve()
  return db.transaction('rw', ...tablasTotal(), async () => {
    const estado = await db.estado_cuenta.get(1)
    const antes = Number.isFinite(estado?.total_en_mano) ? estado.total_en_mano : 0
    const total = antes + delta
    const ahora = new Date()
    await db.estado_cuenta.update(1, { total_en_mano: total, updatedAt: ahora.toISOString() })
    await db.historial_total.add({ fecha: ahora.toISOString(), dia: diaLocal(ahora), delta, total, descripcion })
  })
}

// Deja constancia de un evento que no mueve plata pero cambia el total de golpe
// (por ejemplo, importar un respaldo)
export async function registrarEvento(descripcion) {
  const estado = await db.estado_cuenta.get(1)
  const ahora = new Date()
  await db.historial_total.add({
    fecha: ahora.toISOString(), dia: diaLocal(ahora), delta: 0,
    total: Number.isFinite(estado?.total_en_mano) ? estado.total_en_mano : 0, descripcion,
  })
}

export const $ = (n) => formatearARSCompacto(Math.round(Number(n) || 0))
