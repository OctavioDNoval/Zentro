import { vi } from 'vitest'
import db from '../src/db/index.js'

// Fija la fecha "de hoy" (solo Date: los timers de Dexie siguen siendo reales)
export function fijarFecha(isoLocal) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${isoLocal}T12:00:00`))
}

// Estado inicial de la cuenta. mesFijosAplicado = mes en que ya corrió el cierre.
export async function prepararCuenta({ total = 0, mesFijosAplicado = null, cotizacionBlue = 1000 } = {}) {
  await db.estado_cuenta.put({ id: 1, total_en_mano: total, mes_fijos_aplicado: mesFijosAplicado, updatedAt: new Date().toISOString() })
  if (cotizacionBlue) await db.cotizaciones.put({ casa: 'blue', compra: cotizacionBlue - 20, venta: cotizacionBlue })
}

export async function totalEnMano() {
  return (await db.estado_cuenta.get(1)).total_en_mano
}

export function registrosDelMes(mes, tipo) {
  return db.movimientos_fijos_mensuales.where('mes').equals(mes).filter((m) => !tipo || m.tipo === tipo).toArray()
}
