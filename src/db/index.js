import Dexie from 'dexie'
import { reconstruirMovimientosAhorro } from './movimientos-ahorro.js'

const db = new Dexie('ZentroDB')

db.version(2).stores({
  ingresos_fijos: '++id, activo',
  ingresos_efimeros: '++id, fecha',
  gastos_fijos: '++id, activo, tipo',
  gastos_diarios: '++id, fecha, categoriaId',
  categorias: '++id',
  resumen_mensual: '++id, mes',
  estado_cuenta: 'id',
})

db.version(3).stores({
  ahorros: '++id, moneda',
  cotizaciones: 'casa',
})

db.version(4).stores({
  movimientos_fijos_mensuales: '++id, mes, tipo, referenciaId',
})

// Historial de cada cambio del total en mano (ver estado-cuenta.js)
db.version(5).stores({
  historial_total: '++id, fecha',
})

// Lo ahorrado o retirado cada mes (ver movimientos-ahorro.js)
db.version(6).stores({
  movimientos_ahorro: '++id, mes',
}).upgrade(async (tx) => {
  const ahorros = await tx.table('ahorros').toArray()
  await tx.table('movimientos_ahorro').bulkAdd(reconstruirMovimientosAhorro(ahorros))
})

export default db
