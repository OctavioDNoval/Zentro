# DER — Base de datos de Zentro

Base local en IndexedDB (`ZentroDB`), manejada con Dexie. Esquema **v6**, definido en
[`src/db/index.js`](../src/db/index.js).

```mermaid
erDiagram
    categorias ||--o{ gastos_diarios : "clasifica"
    gastos_fijos ||--o{ movimientos_fijos_mensuales : "se paga (tipo = gasto)"
    ingresos_fijos ||--o{ movimientos_fijos_mensuales : "se cobra (tipo = ingreso)"
    ahorros ||--o{ movimientos_ahorro : "aparta o devuelve"

    categorias {
        number id PK
        string nombre
    }
    gastos_diarios {
        number id PK
        string concepto
        number monto "ARS"
        number categoriaId FK "categorias.id"
        string fecha "YYYY-MM-DD"
        string createdAt "ISO"
    }
    ingresos_efimeros {
        number id PK
        string nombre
        number monto "ARS"
        string fecha "YYYY-MM-DD"
        string createdAt "ISO"
    }
    ingresos_fijos {
        number id PK
        string nombre
        number monto "ARS"
        number dia_cobro
        number activo "0 o 1"
        string mes_aplicado "YYYY-MM o null"
        string createdAt "ISO"
    }
    gastos_fijos {
        number id PK
        string nombre
        number monto
        string moneda "ARS o USD"
        string tipo "suscripcion, servicio o cuotas"
        number total_cuotas "solo cuotas"
        number cuotas_pagadas "solo cuotas"
        number activo "0 = terminado"
        string createdAt "ISO"
    }
    movimientos_fijos_mensuales {
        number id PK
        string mes "YYYY-MM"
        string tipo "ingreso o gasto"
        number referenciaId FK "segun tipo"
        string nombre
        number monto "en su moneda"
        string moneda "ARS o USD"
        number monto_ars "lo que movio el total"
        number cotizacion "1 si es ARS"
        number cuotas_pagadas "numero de cuota o null"
        string origen "alta, manual, cierre o migracion"
        string createdAt "ISO"
    }
    ahorros {
        number id PK
        string nombre
        number monto
        string moneda "ARS o USD"
        boolean descontadoDeTotal
        string createdAt "ISO"
        string updatedAt "ISO"
    }
    movimientos_ahorro {
        number id PK
        string mes "YYYY-MM"
        number ahorroId FK "ahorros.id"
        string nombre
        number monto "positivo aparta, negativo devuelve"
        string origen "alta, edicion, borrado o migracion"
        string createdAt "ISO"
    }
    estado_cuenta {
        number id PK "siempre 1"
        number total_en_mano "ARS"
        string mes_fijos_aplicado "YYYY-MM o null"
        string updatedAt "ISO"
    }
    historial_total {
        number id PK
        string fecha "ISO"
        string dia "YYYY-MM-DD"
        number delta "cuanto cambio"
        number total "en cuanto quedo"
        string descripcion
    }
    resumen_mensual {
        number id PK
        string mes "YYYY-MM"
        number total_ingresos_fijos
        number total_ingresos_efimeros
        number total_gastos_fijos
        number total_gastos_diarios
        number total_ingresos
        number total_gastos
        number diferencia
        number version
        string createdAt "ISO"
    }
    cotizaciones {
        string casa PK "blue, oficial, mep o ccl"
        string nombre
        number compra
        number venta
        string fechaActualizacion
    }
```

## Cómo leerlo

- **Las relaciones son lógicas.** IndexedDB no tiene claves foráneas: las respeta el código.
- **Los registros sobreviven a su origen.** Si se borra un fijo o un ahorro, los registros de meses
  anteriores quedan, con el nombre copiado, para no cambiar meses cerrados.
- **`movimientos_fijos_mensuales.referenciaId`** apunta a `ingresos_fijos` o a `gastos_fijos` según `tipo`.
- **Tablas sin relación:** `estado_cuenta` (una sola fila), `historial_total` (cada cambio del total),
  `resumen_mensual` (reporte de cada mes cerrado, calculado) y `cotizaciones` (caché de la API).

## Dónde está "pagado este mes"

No es un campo de `gastos_fijos`. Un gasto fijo está pagado en un mes si tiene un registro en
`movimientos_fijos_mensuales` con `tipo = gasto`, ese `mes` y su `referenciaId`:

| Acción | Registro del mes | Total en mano | Cuotas |
|---|---|---|---|
| Marcar como pagado | se crea | baja `monto_ars` | avanza una; la última pone `activo = 0` |
| Desmarcar | se borra | sube `monto_ars` | retrocede una; `activo = 1` |
| Empieza otro mes | todavía no existe: pendiente | no cambia | no cambian |

## Índices

| Tabla | Índices |
|---|---|
| `ingresos_fijos` | `++id, activo` |
| `ingresos_efimeros` | `++id, fecha` |
| `gastos_fijos` | `++id, activo, tipo` |
| `gastos_diarios` | `++id, fecha, categoriaId` |
| `categorias` | `++id` |
| `resumen_mensual` | `++id, mes` |
| `estado_cuenta` | `id` |
| `ahorros` | `++id, moneda` |
| `cotizaciones` | `casa` |
| `movimientos_fijos_mensuales` | `++id, mes, tipo, referenciaId` |
| `historial_total` | `++id, fecha` |
| `movimientos_ahorro` | `++id, mes` |
