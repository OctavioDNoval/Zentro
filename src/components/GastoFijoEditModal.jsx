import { useState, useEffect, useRef } from 'react'
import { Trash2, AlertCircle, CheckCircle2, Undo2 } from 'lucide-react'
import { actualizarGastoFijo, snapshotGastoDelMes, marcarGastoFijoPagado, desmarcarGastoFijoPagado } from '../db/gastos-fijos.js'
import Modal from './Modal.jsx'
import MontoInput from './MontoInput.jsx'
import { esMontoValido, parseMonto, formatearMontoInput } from '../db/moneda.js'
import { eliminarGastoFijo } from '../db/eliminar.js'

function GastoFijoEditModal({ isOpen, onClose, gasto, onSaved }) {
  const [nombre, setNombre] = useState('')
  const [monto, setMonto] = useState('')
  const [moneda, setMoneda] = useState('ARS')
  const [tipo, setTipo] = useState('suscripcion')
  const [totalCuotas, setTotalCuotas] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)

  // Si el gasto abierto ya se pagó este mes (null mientras se consulta)
  const [pagadoDe, setPagadoDe] = useState({ id: null, valor: null })
  const pagado = pagadoDe.id === gasto?.id ? pagadoDe.valor : null

  useEffect(() => {
    if (!isOpen || !gasto) return
    let cancelado = false
    snapshotGastoDelMes(gasto.id).then((s) => { if (!cancelado) setPagadoDe({ id: gasto.id, valor: !!s }) })
    return () => { cancelado = true }
  }, [isOpen, gasto])

  useEffect(() => {
    if (isOpen && gasto) {
      setNombre(gasto.nombre || '')
      setMonto(formatearMontoInput(gasto.monto ?? ''))
      setMoneda(gasto.moneda || 'ARS')
      setTipo(gasto.tipo || 'suscripcion')
      setTotalCuotas(String(gasto.total_cuotas || ''))
      setError('')
      setSaving(false)
      savingRef.current = false
    }
  }, [isOpen, gasto])

  // Guarda los cambios y después, si se pide, marca o desmarca el pago del mes. Así
  // se puede corregir el monto de una boleta y pagarla en un solo paso.
  const guardar = async (despues) => {
    if (!gasto || savingRef.current) return

    const nombreLimpiado = nombre.trim()
    if (!nombreLimpiado) {
      setError('Ingresá un nombre')
      return
    }
    if (!esMontoValido(monto)) {
      setError('Ingresá un monto válido mayor a 0')
      return
    }

    let cuotas = null
    if (tipo === 'cuotas') {
      cuotas = Number(totalCuotas)
      const pagadas = Number(gasto.cuotas_pagadas) || 0
      if (!Number.isInteger(cuotas) || cuotas < 1) {
        setError('Ingresá una cantidad de cuotas válida')
        return
      }
      if (cuotas < pagadas) {
        setError('Las cuotas no pueden ser menores a las ya pagadas')
        return
      }
    }

    setError('')
    try {
      setSaving(true)
      savingRef.current = true
      await actualizarGastoFijo(gasto, { nombre: nombreLimpiado, monto: parseMonto(monto), moneda, tipo, totalCuotas: cuotas })
      await despues?.(gasto.id)
      await onSaved?.()
      onClose()
    } catch (err) {
      console.error(err)
      setError(err.message || 'Error al actualizar')
    } finally {
      setSaving(false)
      savingRef.current = false
    }
  }

  const handleDelete = async () => {
    if (!gasto || savingRef.current) return
    setError('')
    savingRef.current = true
    setSaving(true)
    try {
      if (await eliminarGastoFijo(gasto)) {
        await onSaved?.()
        onClose()
      }
    } catch (err) {
      console.error(err)
      setError(err.message || 'Error al eliminar')
    } finally {
      setSaving(false)
      savingRef.current = false
    }
  }

  if (!gasto) return null

  const inputClass = 'w-full border rounded-xl px-4 py-2.5 text-sm outline-none transition-all duration-200 focus:ring-2 focus:ring-[var(--color-accent)] focus:border-transparent'

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Editar gasto fijo">
      <div className="space-y-4">
        <input type="text" placeholder="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)}
          disabled={saving}
          className={inputClass}
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)', color: 'var(--color-text)', opacity: saving ? 0.6 : 1 }} />
        <MontoInput placeholder="Monto mensual" value={monto} onChange={setMonto}
          disabled={saving}
          className={inputClass}
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)', color: 'var(--color-text)', opacity: saving ? 0.6 : 1 }} />
        <div className="flex gap-2">
          {['ARS', 'USD'].map((m) => (
            <button key={m} type="button" onClick={() => !saving && setMoneda(m)} disabled={saving}
              className="flex-1 rounded-xl py-2.5 text-sm font-semibold transition-all duration-200 active:scale-[0.98] cursor-pointer border disabled:cursor-default"
              style={{
                background: moneda === m ? (m === 'ARS' ? 'var(--color-accent)' : 'var(--color-positive)') : 'var(--color-bg-secondary)',
                color: moneda === m ? '#fff' : 'var(--color-text-secondary)',
                borderColor: moneda === m ? 'transparent' : 'var(--color-border)',
                opacity: saving ? 0.6 : 1,
              }}>
              {m === 'ARS' ? 'ARS $' : 'USD $'}
            </button>
          ))}
        </div>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} disabled={saving}
          className={inputClass}
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)', color: 'var(--color-text)', opacity: saving ? 0.6 : 1 }}>
          <option value="suscripcion">Suscripción</option>
          <option value="servicio">Servicio</option>
          <option value="cuotas">Cuotas</option>
        </select>
        {tipo === 'cuotas' && (
          <div>
            <label className="text-xs font-semibold mb-1.5 block" style={{ color: 'var(--color-text-secondary)' }}>Cantidad de cuotas</label>
            <input type="number" min="1" placeholder="Ej: 9" value={totalCuotas} onChange={(e) => setTotalCuotas(e.target.value)}
              disabled={saving}
              className={inputClass}
              style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-secondary)', color: 'var(--color-text)', opacity: saving ? 0.6 : 1 }} />
          </div>
        )}
        {pagado != null && (
          <div className="rounded-xl px-3 py-2.5 space-y-2" style={{ background: 'var(--color-bg-secondary)' }}>
            <p className="text-[11px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
              {pagado
                ? 'Ya lo pagaste este mes: si cambiás el monto, el nuevo valor rige desde el próximo pago. Si lo desmarcás, lo descontado vuelve a tu total en mano.'
                : 'Pendiente: se descuenta de tu total en mano recién cuando lo marques como pagado. Si este mes vino con otro monto, corregilo arriba antes de marcarlo.'}
            </p>
            <button type="button" onClick={() => guardar(pagado ? desmarcarGastoFijoPagado : marcarGastoFijoPagado)} disabled={saving}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold cursor-pointer transition-all duration-200 active:scale-[0.98] disabled:cursor-default"
              style={{ background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)', opacity: saving ? 0.6 : 1 }}>
              {pagado ? <><Undo2 size={14} /> Desmarcar pago</> : <><CheckCircle2 size={14} /> Ya lo pagué este mes{moneda === 'USD' ? ' (al blue de hoy)' : ''}</>}
            </button>
          </div>
        )}
        {tipo === 'cuotas' && Number(totalCuotas) > 0 && Number(totalCuotas) <= (Number(gasto.cuotas_pagadas) || 0) && (
          <p className="text-[11px] px-1" style={{ color: 'var(--color-text-tertiary)' }}>
            Con {gasto.cuotas_pagadas} cuotas pagadas queda terminado y el mes que viene ya no aparece.
          </p>
        )}
        {error && (
          <div className="flex items-center gap-2 text-xs rounded-xl px-4 py-2.5" style={{ background: 'var(--color-negative-light)', color: 'var(--color-negative)' }}>
            <AlertCircle size={14} /> {error}
          </div>
        )}
        <div className="flex gap-2 pt-2">
          <button onClick={() => guardar()} disabled={saving}
            className="flex-1 btn-primary rounded-xl py-2.5 text-sm font-semibold cursor-pointer disabled:cursor-default">
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
          <button onClick={handleDelete} disabled={saving}
            className="flex items-center gap-1.5 px-4 rounded-xl py-2.5 text-sm font-semibold transition-all duration-200 active:scale-[0.98] cursor-pointer disabled:cursor-default"
            style={{ background: 'var(--color-negative-light)', color: 'var(--color-negative)', border: '1px solid color-mix(in srgb, var(--color-negative) 20%, transparent)' }}>
            <Trash2 size={14} /> Eliminar
          </button>
        </div>
      </div>
    </Modal>
  )
}

export default GastoFijoEditModal
