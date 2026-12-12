import { useRef } from 'react'
import { formatearMontoInput } from '../db/moneda.js'

function MontoInput({ value, onChange, ...props }) {
  const inputRef = useRef(null)

  const handleChange = (e) => {
    const input = e.target
    let raw = input.value
    const caret = input.selectionStart ?? raw.length
    const alFinal = caret >= raw.length
    const digitosAntes = raw.slice(0, caret).replace(/\D/g, '').length
    const anterior = String(value ?? '')

    // El campo muestra el punto como separador de miles y la coma como decimal.
    // Los puntos que ya estaban son de miles (así, borrar un 0 de "15.000" da
    // "1.500" y no "15,00"). Un punto recién tipeado se toma como coma decimal,
    // para los teclados que no tienen coma. Si se pega un monto, se interpreta
    // con las reglas generales de formatearMontoInput.
    const pegado = raw.length - anterior.length > 1
    if (!pegado && !raw.includes(',')) {
      const tipeoPunto = raw.length === anterior.length + 1 && raw[caret - 1] === '.'
      raw = tipeoPunto
        ? raw.slice(0, caret - 1).replace(/\./g, '') + ',' + raw.slice(caret).replace(/\./g, '')
        : raw.replace(/\./g, '')
    }

    const formateado = formatearMontoInput(raw)

    onChange(formateado)

    requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return

      if (alFinal) {
        const fin = formateado.length
        el.setSelectionRange(fin, fin)
        return
      }

      let pos = 0
      let vistos = 0
      while (pos < formateado.length && vistos < digitosAntes) {
        if (/\d/.test(formateado[pos])) vistos += 1
        pos += 1
      }

      el.setSelectionRange(pos, pos)
    })
  }

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      value={value}
      onChange={handleChange}
      {...props}
    />
  )
}

export default MontoInput
