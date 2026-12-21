import Dexie from 'dexie'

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

export default db
