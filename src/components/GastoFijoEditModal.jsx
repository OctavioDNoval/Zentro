import { useState, useEffect, useRef } from 'react'
import { Trash2, AlertCircle, CheckCircle2 } from 'lucide-react'
import { actualizarGastoFijo, snapshotGastoDelMes, descontarGastoFijoAhora } from '../db/gastos-fijos.js'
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

  // Estado "ya descontado este mes" del gasto abierto (null mientras se consulta)
  const [descontadoDe, setDescontadoDe] = useState({ id: null, valor: null })
  const yaDescontado = descontadoDe.id === gasto?.id ? descontadoDe.valor : null

  useEffect(() => {
    if (!isOpen || !gasto) return
    let cancelado = false
    snapshotGastoDelMes(gasto.id).then((s) => { if (!cancelado) setDescontadoDe({ id: gasto.id, valor: !!s }) })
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

  const handleUpdate = async () => {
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

  const handlePagado = async () => {
    if (!gasto || savingRef.current) return
    setError('')
    savingRef.current = true
    setSaving(true)
    try {
      await descontarGastoFijoAhora(gasto)
      await onSaved?.()
      onClose()
    } catch (err) {
      console.error(err)
      setError(err.message || 'Error al descontar')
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
        {yaDescontado && (
          <p className="text-[11px] px-1" style={{ color: 'var(--color-text-tertiary)' }}>
            Ya se descontó este mes: si cambiás el monto, el nuevo valor se descuenta a partir del mes que viene. Tu total en mano no cambia.
          </p>
        )}
        {yaDescontado === false && (
          <div className="rounded-xl px-3 py-2.5 space-y-2" style={{ background: 'var(--color-bg-secondary)' }}>
            <p className="text-[11px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
              Todavía no se descontó este mes: se descuenta solo al empezar el mes que viene. Si ya lo pagaste este mes, marcalo para descontarlo ahora.
            </p>
            <button type="button" onClick={handlePagado} disabled={saving}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold cursor-pointer transition-all duration-200 active:scale-[0.98] disabled:cursor-default"
              style={{ background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)', opacity: saving ? 0.6 : 1 }}>
              <CheckCircle2 size={14} /> Ya lo pagué este mes{gasto.moneda === 'USD' ? ' (al blue de hoy)' : ''}
            </button>
          </div>
        )}
        {tipo === 'cuotas' && Number(totalCuotas) > 0 && Number(totalCuotas) <= (Number(gasto.cuotas_pagadas) || 0) && (
          <p className="text-[11px] px-1" style={{ color: 'var(--color-text-tertiary)' }}>
            Con {gasto.cuotas_pagadas} cuotas pagadas queda terminado y deja de descontarse.
          </p>
        )}
        {error && (
          <div className="flex items-center gap-2 text-xs rounded-xl px-4 py-2.5" style={{ background: 'var(--color-negative-light)', color: 'var(--color-negative)' }}>
            <AlertCircle size={14} /> {error}
          </div>
        )}
        <div className="flex gap-2 pt-2">
          <button onClick={handleUpdate} disabled={saving}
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
