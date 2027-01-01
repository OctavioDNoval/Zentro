import { useState, useEffect, useCallback, useRef } from 'react'
import { Tag, Search, X, TrendingDown, Check, AlertCircle } from 'lucide-react'
import db from '../db/index.js'
import { formatearMonto, formatearARSCompacto } from '../db/moneda.js'
import { calcularReporte } from '../db/ciclo-mensual.js'
import { gastosFijosDelMes, marcarGastoFijoPagado, desmarcarGastoFijoPagado, equivalenteARS } from '../db/gastos-fijos.js'
import GastoDiarioModal from '../components/GastoDiarioModal.jsx'
import GastoFijoModal from '../components/GastoFijoModal.jsx'
import GastoEditModal from '../components/GastoEditModal.jsx'
import GastoFijoEditModal from '../components/GastoFijoEditModal.jsx'
import CategoriaModal from '../components/CategoriaModal.jsx'
import AnimatedNumber from '../components/AnimatedNumber.jsx'
import { EncabezadoPagina, ResumenMes, EncabezadoSeccion, BotonAgregar, EstadoVacio, ListaCard, SkeletonPagina } from '../components/Seccion.jsx'
import SwipeToDelete from '../components/SwipeToDelete.jsx'
import { eliminarGastoDiario, eliminarGastoFijo } from '../db/eliminar.js'
import GrupoFecha, { FilaMovimiento, Chip } from '../components/GrupoFecha.jsx'
import IconoMovimiento from '../components/IconoMovimiento.jsx'
import { estiloTipo } from '../utils/iconos.js'
import { agruparPorFecha } from '../utils/fechas.js'

const meses = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre']

const etiquetaTipo = { suscripcion: 'Suscripción', servicio: 'Servicio', cuotas: 'Cuotas' }

// Tilde de "pagado este mes". Va al lado de la fila, que es otro botón (editar).
function BotonPagado({ pagado, nombre, onClick }) {
  return (
    <button type="button" role="checkbox" aria-checked={pagado} aria-label={`${nombre}: pagado este mes`} onClick={onClick}
      className="shrink-0 w-12 pl-2 flex items-center justify-center cursor-pointer transition-transform duration-150 active:scale-90">
      <span className="flex items-center justify-center w-6 h-6 rounded-full border-2 transition-colors duration-200"
        style={{
          background: pagado ? 'var(--color-positive)' : 'transparent',
          borderColor: pagado ? 'var(--color-positive)' : 'var(--color-text-tertiary)',
        }}>
        {pagado && <Check size={14} strokeWidth={3} color="#fff" />}
      </span>
    </button>
  )
}

function Gastos() {
  const [data, setData] = useState({ gastosDiarios: [], fijos: null, categorias: [] })
  const [loading, setLoading] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [modalDiario, setModalDiario] = useState(false)
  const [modalFijo, setModalFijo] = useState(false)
  const [modalCategoria, setModalCategoria] = useState(false)
  const [editGasto, setEditGasto] = useState(null)
  const [editGastoFijo, setEditGastoFijo] = useState(null)
  const [errorPago, setErrorPago] = useState('')
  const pagandoRef = useRef(false)

  const cargar = useCallback(async () => {
    try {
      const hoy = new Date()
      const m = hoy.getMonth(); const y = hoy.getFullYear()
      const inicioStr = `${y}-${String(m + 1).padStart(2, '0')}-01`
      const finStr = m === 11 ? `${y + 1}-01-01` : `${y}-${String(m + 2).padStart(2, '0')}-01`
      const mes = inicioStr.slice(0, 7)
      const [gastosDiarios, fijos, categorias, reporte] = await Promise.all([
        db.gastos_diarios.where('fecha').between(inicioStr, finStr, true, false).reverse().toArray(),
        gastosFijosDelMes(mes),
        db.categorias.toArray(),
        calcularReporte(mes),
      ])
      setData({ gastosDiarios, fijos, categorias, totalFijos: reporte.total_gastos_fijos, totalDiarios: reporte.total_gastos_diarios })
    } catch (err) {
      console.error('Error cargando gastos:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { cargar() }, [cargar])

  useEffect(() => {
    const handler = () => cargar()
    window.addEventListener('zentro:data-changed', handler)
    return () => window.removeEventListener('zentro:data-changed', handler)
  }, [cargar])

  const alternarPago = async (gasto, pagado) => {
    if (pagandoRef.current) return
    pagandoRef.current = true
    setErrorPago('')
    try {
      await (pagado ? desmarcarGastoFijoPagado : marcarGastoFijoPagado)(gasto.id)
      await cargar()
    } catch (err) {
      console.error(err)
      setErrorPago(err.message || 'No se pudo actualizar el pago')
    } finally {
      pagandoRef.current = false
    }
  }

  const getCat = (id) => data.categorias.find((c) => c.id === id)?.nombre ?? 'Sin categoría'


  const gastosFiltrados = data.gastosDiarios.filter((g) => {
    if (!busqueda.trim()) return true
    const q = busqueda.toLowerCase()
    const cat = getCat(g.categoriaId).toLowerCase()
    return g.concepto.toLowerCase().includes(q) || cat.includes(q)
  })

  const totalFiltrado = gastosFiltrados.reduce((s, g) => s + g.monto, 0)

  // Mismo cálculo que el Dashboard: solo cuenta los fijos ya pagados este mes
  const totalGastosFijosARS = data.totalFijos ?? 0

  const totalDiarios = data.totalDiarios ?? 0
  const mesActual = `${meses[new Date().getMonth()]} ${new Date().getFullYear()}`
  if (loading || !data.fijos) return <SkeletonPagina />

  const { gastos: fijos, pagados, cotizacion, pendiente } = data.fijos

  return (
    <div className="space-y-6 animate-fade-in-up">
      <EncabezadoPagina titulo="Gastos" subtitulo={mesActual} />

      <ResumenMes titulo="Gastos del mes" total={totalGastosFijosARS + totalDiarios}
        color="var(--color-negative)" colorSuave="var(--color-negative-light)" icon={TrendingDown}
        items={[{ label: 'Fijos', value: totalGastosFijosARS }, { label: 'Diarios', value: totalDiarios }]} />

      <section>
        <EncabezadoSeccion titulo="Gastos fijos">
          <BotonAgregar onClick={() => setModalFijo(true)} />
        </EncabezadoSeccion>
        {fijos.length > 0 && (
          <p className="text-xs leading-snug mb-2 px-1 tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
            Pagaste <b style={{ color: 'var(--color-text)' }}>{formatearARSCompacto(Math.round(totalGastosFijosARS))}</b>
            {pendiente.cantidad === 0 ? '. No te queda nada pendiente este mes.' : (
              <>, te faltan <b style={{ color: 'var(--color-text)' }}>{pendiente.enDolares ? '≈ ' : ''}{formatearARSCompacto(Math.round(pendiente.total))}</b> ({pendiente.cantidad} {pendiente.cantidad === 1 ? 'pendiente' : 'pendientes'}).</>
            )}
            {pendiente.sinCotizacion && ' Sin cotización del dólar no se pudieron sumar los gastos en USD.'}
          </p>
        )}
        {errorPago && (
          <div role="alert" className="flex items-center gap-2 text-xs rounded-xl px-4 py-2.5 mb-2" style={{ background: 'var(--color-negative-light)', color: 'var(--color-negative)' }}>
            <AlertCircle size={14} className="shrink-0" /> {errorPago}
          </div>
        )}
        {fijos.length === 0 ? (
          <EstadoVacio>Sin gastos fijos cargados</EstadoVacio>
        ) : (
          <ListaCard>
            {fijos.map((g) => {
              const pagado = pagados.has(g.id)
              const { color } = estiloTipo(g.tipo)
              const enPesos = g.moneda === 'USD'
                ? equivalenteARS(g, { descontadoArs: pagados.get(g.id), cotizacion })
                : null
              return (
                <SwipeToDelete key={g.id} rounded={false} onDelete={() => eliminarGastoFijo(g)}>
                <div className="flex items-stretch" style={{ background: 'var(--color-surface)' }}>
                <BotonPagado pagado={pagado} nombre={g.nombre} onClick={() => alternarPago(g, pagado)} />
                <div className="flex-1 min-w-0">
                <FilaMovimiento onClick={() => setEditGastoFijo(g)}
                  icono={<IconoMovimiento tipo={g.tipo} />}
                  titulo={g.nombre}
                  subtitulo={
                    <div className="flex items-center gap-1.5">
                      <Chip color={color}>{etiquetaTipo[g.tipo] ?? 'Fijo'}</Chip>
                      {pagado ? <Chip color="var(--color-positive)">Pagado</Chip> : <Chip>Pendiente</Chip>}
                    </div>
                  }
                  extra={g.tipo === 'cuotas' && g.total_cuotas > 0 && (
                    <div className="flex items-center gap-2 mt-1.5">
                      <div className="flex-1 h-1 rounded-full overflow-hidden" style={{ background: 'var(--color-bg-secondary)' }}>
                        <div className="h-full rounded-full" style={{ width: `${Math.min((g.cuotas_pagadas / g.total_cuotas) * 100, 100)}%`, background: color }} />
                      </div>
                      <span className="text-[10px] font-medium tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>{g.cuotas_pagadas}/{g.total_cuotas}</span>
                    </div>
                  )}
                  monto={
                    <span className="flex flex-col items-end">
                      <span>−<AnimatedNumber value={g.monto} format={(v) => (g.moneda === 'USD' ? formatearMonto(v, 'USD') : formatearARSCompacto(v))} /></span>
                      {enPesos != null && (
                        <span className="text-[10px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>≈ {formatearARSCompacto(Math.round(enPesos))}</span>
                      )}
                    </span>
                  }
                  color={pagado ? 'var(--color-text-tertiary)' : 'var(--color-negative)'} />
                </div>
                </div>
                </SwipeToDelete>
              )
            })}
          </ListaCard>
        )}
      </section>

      <section>
        <EncabezadoSeccion titulo="Gastos diarios">
          <BotonAgregar secundario icon={Tag} onClick={() => setModalCategoria(true)}>Categoría</BotonAgregar>
          <BotonAgregar onClick={() => setModalDiario(true)} />
        </EncabezadoSeccion>

        {data.gastosDiarios.length > 0 && (
          <div className="relative mb-3">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--color-text-tertiary)' }} />
            <input
              type="text"
              placeholder="Buscar por concepto o categoría..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full pl-9 pr-9 py-2.5 text-sm font-medium rounded-xl border outline-none transition-all duration-200"
              style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border)', color: 'var(--color-text)' }}
            />
            {busqueda && (
              <button onClick={() => setBusqueda('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                style={{ color: 'var(--color-text-tertiary)' }}>
                <X size={14} />
              </button>
            )}
          </div>
        )}

        {busqueda && gastosFiltrados.length > 0 && (
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>
              {gastosFiltrados.length} resultado{gastosFiltrados.length !== 1 ? 's' : ''}
            </span>
            <span className="text-[11px] font-bold" style={{ color: 'var(--color-negative)' }}>
              Total: <AnimatedNumber value={totalFiltrado} />
            </span>
          </div>
        )}

        {data.gastosDiarios.length === 0 ? (
          <EstadoVacio>Sin gastos este mes</EstadoVacio>
        ) : gastosFiltrados.length === 0 ? (
          <EstadoVacio>Sin resultados para "{busqueda}"</EstadoVacio>
        ) : (
          <div className="space-y-4">
            {agruparPorFecha(gastosFiltrados).map((grupo, gi) => (
              <GrupoFecha key={grupo.fecha} etiqueta={grupo.etiqueta} total={grupo.total} delay={gi * 0.05}>
                {grupo.items.map((g) => {
                  const cat = getCat(g.categoriaId)
                  return (
                    <SwipeToDelete key={g.id} rounded={false} onDelete={() => eliminarGastoDiario(g)}>
                      <FilaMovimiento onClick={() => setEditGasto(g)}
                        icono={<IconoMovimiento categoria={cat} />}
                        titulo={g.concepto}
                        subtitulo={<span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{cat}</span>}
                        monto={<>−<AnimatedNumber value={g.monto} /></>}
                        color="var(--color-negative)" />
                    </SwipeToDelete>
                  )
                })}
              </GrupoFecha>
            ))}
          </div>
        )}
      </section>

      <GastoDiarioModal isOpen={modalDiario} onClose={() => setModalDiario(false)} onSaved={cargar} />
      <GastoFijoModal isOpen={modalFijo} onClose={() => setModalFijo(false)} onSaved={cargar} />
      <CategoriaModal isOpen={modalCategoria} onClose={() => setModalCategoria(false)} onSaved={cargar} />
      <GastoEditModal isOpen={!!editGasto} onClose={() => setEditGasto(null)} gasto={editGasto} onSaved={cargar} />
      <GastoFijoEditModal isOpen={!!editGastoFijo} onClose={() => setEditGastoFijo(null)} gasto={editGastoFijo} onSaved={cargar} />
    </div>
  )
}

export default Gastos
