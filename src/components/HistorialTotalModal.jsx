import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import db from '../db/index.js'
import Modal from './Modal.jsx'
import { formatearARSCompacto } from '../db/moneda.js'
import { etiquetaDia } from '../utils/fechas.js'

const LIMITE = 300
const $ = (n) => formatearARSCompacto(Math.round(n))
const conSigno = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + $(Math.abs(n))
const hora = (iso) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })

// Lista de cada cambio del total en mano, del más reciente al más viejo
function HistorialTotalModal({ isOpen, onClose }) {
  const [items, setItems] = useState(null)

  useEffect(() => {
    if (!isOpen) return
    let cancelado = false
    db.historial_total.orderBy('fecha').reverse().limit(LIMITE).toArray()
      .then((rows) => { if (!cancelado) setItems(rows) })
      .catch((err) => { console.error(err); if (!cancelado) setItems([]) })
    return () => { cancelado = true }
  }, [isOpen])

  const grupos = []
  for (const it of items ?? []) {
    const ultimo = grupos[grupos.length - 1]
    if (ultimo?.dia === it.dia) ultimo.items.push(it)
    else grupos.push({ dia: it.dia, items: [it] })
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Historial del total">
      <p className="text-[11px] leading-snug mb-4" style={{ color: 'var(--color-text-tertiary)' }}>
        Cada cambio de tu total en mano: qué lo movió, cuánto y en cuánto quedó.
      </p>
      {items && items.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <History size={22} style={{ color: 'var(--color-text-tertiary)' }} />
          <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Todavía no hay movimientos registrados. A partir de ahora vas a ver acá cada cambio.</p>
        </div>
      )}
      <div className="space-y-4">
        {grupos.map((g) => (
          <div key={g.dia}>
            <p className="text-xs font-bold px-1 mb-1.5" style={{ color: 'var(--color-text-secondary)' }}>{etiquetaDia(g.dia)}</p>
            <div className="rounded-2xl border overflow-hidden [&>*+*]:border-t [&>*+*]:border-[var(--color-border-subtle)]"
              style={{ borderColor: 'var(--color-border)' }}>
              {g.items.map((it) => (
                <div key={it.id} className="px-3 py-2.5 flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold leading-snug" style={{ color: 'var(--color-text)' }}>{it.descripcion}</p>
                    <p className="text-[10px] mt-0.5 tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
                      {hora(it.fecha)} · quedó en {$(it.total)}
                    </p>
                  </div>
                  {it.delta !== 0 && (
                    <span className="text-xs font-bold tabular-nums shrink-0"
                      style={{ color: it.delta > 0 ? 'var(--color-positive)' : 'var(--color-negative)' }}>
                      {conSigno(it.delta)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {items?.length === LIMITE && (
        <p className="text-[10px] text-center mt-3" style={{ color: 'var(--color-text-tertiary)' }}>Se muestran los últimos {LIMITE} movimientos.</p>
      )}
    </Modal>
  )
}

export default HistorialTotalModal
