# Zentro

App de control de gastos personales, offline-first, sin backend.

## Stack

| Tecnología | Uso |
|---|---|
| React 19 | UI |
| Vite 8 | Build tool |
| Tailwind CSS v4 | Estilos mobile-first |
| Dexie.js | Base de datos local (IndexedDB) |
| vite-plugin-pwa | Service worker, manifest, offline |
| React Router DOM 7 | Rutas |
| Lucide React | Iconos |

## UI / UX

- **Tema claro/oscuro** con paleta naranja (`dark` class via CSS custom properties)
- **Toggle de tema** en Configuración (engranaje en header)
- **Bottom tab bar flotante** con backdrop-blur, botón central `+` y animaciones
- **Splash screen** con zoom in/out animado mientras se inicializa la DB
- **Animaciones**: `fade-in-up`, `scale-in`, `slide-up`, shimmer en skeletons
- **Skeletons** de carga por página
- **Swipe to delete** en gastos diarios
- **Iconos Lucide** en toda la interfaz
- **Mobile-first**, responsive

## Estructura

```
src/
  components/
    Layout.jsx                  ← Header + tab bar flotante + modales globales
    Modal.jsx                   ← Modal reutilizable
    SplashScreen.jsx            ← Animación de apertura
    SettingsModal.jsx           ← Tema claro/oscuro + export/import
    InfoModal.jsx               ← Información de la app
    InstallModal.jsx            ← Prompt de instalación PWA
    InstallPWA.jsx              ← Botón flotante de instalación
    AnimatedNumber.jsx          ← Números animados con formato
    Skeleton.jsx                ← Skeletons de carga
    SwipeToDelete.jsx           ← Wrapper de swipe para eliminar
    IngresoFijoModal.jsx        ← Alta de ingreso fijo
    IngresoFijoEditModal.jsx    ← Edición / borrado de ingreso fijo
    IngresoEfimeroModal.jsx     ← Alta de ingreso único
    IngresoEfimeroEditModal.jsx ← Edición / borrado de ingreso único
    GastoDiarioModal.jsx        ← Alta de gasto diario
    GastoEditModal.jsx          ← Edición / borrado de gasto diario
    GastoFijoModal.jsx          ← Alta de gasto fijo (ARS/USD)
    GastoFijoEditModal.jsx      ← Edición / borrado de gasto fijo
    CategoriaModal.jsx          ← Alta de categoría
    AhorroModal.jsx             ← Alta de ahorro (ARS/USD)
    AhorroEditModal.jsx         ← Edición / borrado de ahorro
  pages/
    Plantilla.jsx               ← Ingresos fijos + únicos + resumen
    Gastos.jsx                  ← Gastos fijos + gastos diarios
    Ahorros.jsx                 ← Ahorros + cotizaciones USD
    Dashboard.jsx               ← Historial mensual
  db/
    index.js                    ← Schema Dexie
    seed.js                     ← Categorías + estado inicial
    ciclo-mensual.js            ← Cierre de mes automático
    estado-cuenta.js            ← Único punto que cambia el total + historial de cambios
    movimientos.js              ← Altas/ediciones que mueven el total (gastos, ingresos, ahorros)
    movimientos-ahorro.js       ← Registro de lo ahorrado/retirado por mes
    gastos-fijos.js             ← Alta, edición, borrado y pago del mes de gastos fijos
    eliminar.js                 ← Borrados con confirmación y ajuste del total
    moneda.js                   ← Cotizaciones, conversión y formateo
    exportImport.js             ← Backup / restauración JSON
  App.jsx                       ← Splash + dark mode + rutas
  main.jsx                      ← Entry point + seed + ciclo
```

## Tablas (Dexie.js)

**v2**

| Tabla | Índices | Descripción |
|---|---|---|
| `ingresos_fijos` | `++id, activo` | Sueldos/ingresos recurrentes con día de cobro |
| `ingresos_efimeros` | `++id, fecha` | Ingresos de una sola vez |
| `gastos_fijos` | `++id, activo, tipo` | Suscripciones, servicios, cuotas (ARS/USD) |
| `gastos_diarios` | `++id, fecha, categoriaId` | Gastos del día a día |
| `categorias` | `++id` | Sin categoría, Comida, Ocio, Auto, etc. |
| `resumen_mensual` | `++id, mes` | Snapshot histórico mensual |
| `estado_cuenta` | `id` (singleton) | Total en mano actual |

**v3**

| Tabla | Índices | Descripción |
|---|---|---|
| `ahorros` | `++id, moneda` | Ahorros en ARS/USD (opcionalmente descontados del total) |
| `cotizaciones` | `casa` | Última cotización conocida de cada dólar (caché) |

**v4**

| Tabla | Índices | Descripción |
|---|---|---|
| `movimientos_fijos_mensuales` | `++id, mes, tipo, referenciaId` | Ingresos fijos sumados y gastos fijos pagados en cada mes |

**v5**

| Tabla | Índices | Descripción |
|---|---|---|
| `historial_total` | `++id, fecha` | Cada cambio del total en mano: `delta`, `total` resultante, `descripcion`, `dia` |

**v6**

| Tabla | Índices | Descripción |
|---|---|---|
| `movimientos_ahorro` | `++id, mes` | Lo apartado del total para ahorrar (+) o devuelto al total (−) en cada mes |

El diagrama completo, con campos y relaciones, está en [`Documentacion/DER.md`](Documentacion/DER.md).

> **Versión de esquema:** Dexie v6. Las tablas anteriores se conservan y solo se agrega la nueva.

## Ciclo mensual automático

El cierre se ejecuta al abrir la app, al volver a ella y con un timer si queda abierta pasada la medianoche. Se separa en dos procesos:

1. **Generar reportes pendientes**: calcula y guarda en `resumen_mensual` los ingresos, gastos y diferencia de cada mes faltante, desde el primer dato hasta el mes anterior. No borra movimientos y no modifica el total en mano.
2. **Iniciar el mes actual**: una sola vez por mes, suma los ingresos fijos a `estado_cuenta.total_en_mano` y guarda un registro de cada uno en `movimientos_fijos_mensuales`.

Los **gastos fijos no se descuentan solos**: cada mes arrancan pendientes y bajan del total cuando se marcan como pagados, lo que crea su registro en `movimientos_fijos_mensuales`. "Pagado este mes" es tener registro del mes, así que no hay un campo que resetear.

Los reportes incluyen ingresos/gastos fijos y diarios/únicos. La diferencia mensual es solo informativa: no se suma ni se resta al total. Los gastos e ingresos históricos se conservan en la base; las pantallas de movimientos solo muestran el mes actual.

## Cotizaciones y moneda

- Fuente: [`dolarapi.com/v1/dolares`](https://dolarapi.com/v1/dolares)
- Casas soportadas: `blue`, `oficial`, `mep`, `ccl`
- Se guardan en caché en `cotizaciones`; si el fetch falla se usa la última copia
- La página **Ahorros** refresca cada 5 minutos y permite actualizar manualmente
- Los gastos fijos en USD se convierten a ARS con el **blue venta** del momento en que se marcan como pagados

## Navegación

| Tab | Ruta | Contenido |
|---|---|---|
| Plantilla | `/` | Ingresos fijos + ingresos únicos, cards gastado/total, barra de gastos y alerta al 80% |
| Gastos | `/gastos` | Gastos fijos del mes con su tilde de pagado + gastos diarios con búsqueda y swipe-to-delete |
| Ahorros | `/ahorros` | Cotizaciones USD + ahorros en ARS/USD y totales convertidos |
| Dashboard | `/dashboard` | Reportes mensuales (ingresos, gastos, ahorrado y balance) |

El botón central `+` de la tab bar abre el modal de **gasto diario** desde cualquier pantalla.

## Datos locales

- Toda la información vive en IndexedDB (`ZentroDB`). No hay servidor ni cuenta.
- **Configuración → Exportar datos** descarga `zentro-backup-YYYY-MM-DD.json` con todas las tablas.
- **Configuración → Importar datos** reemplaza el contenido actual (pide confirmación).
- El total en mano se mantiene vía `actualizarTotal(delta)` en `db/estado-cuenta.js` para evitar desincronizaciones.
- Los cambios de datos disparan el evento `zentro:data-changed` para refrescar las vistas.

## Comandos

```bash
npm install      # Instalar dependencias
npm run dev      # Desarrollo
npm run build    # Build producción
npm run preview  # Preview del build
npm run lint     # ESLint
npm test         # Tests (una vez)
npm run test:watch  # Tests en modo watch
```

## Tests

Vitest + fake-indexeddb (la base Dexie corre en memoria) + Testing Library. Están en `tests/` y
corren solos en GitHub Actions en cada push y PR.

| Archivo | Qué cubre |
|---|---|
| `moneda.test.js` | Leer y formatear montos (`$1.500,75`), conversión USD → ARS |
| `fechas.test.js` | Etiquetas Hoy/Ayer, agrupado por día, fechas sin corrimiento de zona horaria |
| `sugerencias.test.js` | Montos sugeridos según el concepto |
| `movimientos.test.js` | Gastos diarios, ingresos variables y fijos, ahorros: cómo mueven el total en mano |
| `gastos-fijos.test.js` | Alta, edición, borrado, marcar y desmarcar como pagado (USD, cuotas), pendiente del mes |
| `gastos-pagados.test.jsx` | El tilde de pagado en la pantalla de Gastos |
| `ciclo-mensual.test.js` | Inicio de mes: ingresos una sola vez, gastos fijos pendientes, cuotas, reportes |
| `balance-ahorros.test.jsx` | Lo ahorrado se resta del balance de su mes; migración y respaldos viejos |
| `historial.test.js` | Historial del total: cada operación deja su línea y la cadena explica el total |
| `eliminar.test.js` | Borrar cada tipo de movimiento devuelve o descuenta lo correcto |
| `MontoInput.test.jsx` | El campo de monto mientras se escribe y se borra |

Reglas de datos que fijan los tests:

- Lo que se carga o borra mueve el total en mano **al instante**.
- Editar un ingreso variable ajusta el total **por la diferencia**.
- Editar el monto de un **fijo ya aplicado este mes** no toca el total: el monto nuevo rige desde el mes que viene.
- Cada fijo se suma o se paga **una sola vez por mes**, aunque el cierre corra varias veces.
- Todo cambio del total en mano deja una línea en `historial_total` (qué lo movió, cuánto, en cuánto
  quedó). La suma de las líneas explica el total peso por peso.
- Un gasto fijo baja del total **solo cuando se marca como pagado**. Desmarcarlo devuelve lo descontado
  y retrocede la cuota. Solo se puede en el mes en curso.
- Lo que no se marcó en el mes no se descuenta, no se acumula y no avanza cuotas.
- La última cuota pagada queda a la vista hasta fin de mes.
- Lo que se aparta del total para ahorrar **se resta del balance del mes** en que se apartó, sin contar
  como gasto. Si vuelve al total, suma en el mes en que vuelve: los meses cerrados no cambian.
- Los ahorros en dólares nunca se descuentan del total en pesos: la cotización de la API puede no
  coincidir con la que consiguió el usuario, así que la app no hace esa conversión.
- Los **meses cerrados no se tocan**: solo se pueden editar o borrar movimientos del mes en curso
  (cambiar la categoría de un gasto sí se permite, porque no mueve plata). Un ingreso variable no
  puede pasarse a otro mes ni a una fecha futura.

Fuera de alcance: si la app no se abre durante uno o más meses completos se considera abandono. Al
volver se suman los ingresos fijos del mes actual, no los de los meses que no se abrió.

