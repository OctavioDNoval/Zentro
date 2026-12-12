import { describe, it, expect } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MontoInput from '../src/components/MontoInput.jsx'
import { parseMonto } from '../src/db/moneda.js'

function Campo({ inicial = '' }) {
  const [valor, setValor] = useState(inicial)
  return <MontoInput placeholder="Monto" value={valor} onChange={setValor} />
}

const preparar = (inicial) => {
  render(<Campo inicial={inicial} />)
  return { user: userEvent.setup(), input: screen.getByPlaceholderText('Monto') }
}

describe('MontoInput', () => {
  it('pone el punto de miles mientras se escribe', async () => {
    const { user, input } = preparar()
    await user.type(input, '15000')
    expect(input).toHaveValue('$15.000')
  })

  it('borrar el último 0 de $15.000 deja $1.500 (no $15,00)', async () => {
    const { user, input } = preparar()
    await user.type(input, '15000{Backspace}')
    expect(input).toHaveValue('$1.500')
    expect(parseMonto(input.value)).toBe(1500)
  })

  it('borrar un dígito del medio mantiene los miles', async () => {
    const { user, input } = preparar('$15.000')
    input.setSelectionRange(3, 3) // después del "5"
    await user.type(input, '{Backspace}', { initialSelectionStart: 3, initialSelectionEnd: 3 })
    expect(input).toHaveValue('$1.000')
  })

  it('la coma es el separador decimal (máximo 2 decimales)', async () => {
    const { user, input } = preparar()
    await user.type(input, '1500,759')
    expect(input).toHaveValue('$1.500,75')
  })

  it('un punto recién tipeado se toma como coma (teclados sin coma)', async () => {
    const { user, input } = preparar()
    await user.type(input, '1500.5')
    expect(input).toHaveValue('$1.500,5')
    expect(parseMonto(input.value)).toBe(1500.5)
  })

  it('ignora letras', async () => {
    const { user, input } = preparar()
    await user.type(input, '1a2b3')
    expect(input).toHaveValue('$123')
  })
})
