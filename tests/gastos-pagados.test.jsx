import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import db from '../src/db/index.js'
import Gastos from '../src/pages/Gastos.jsx'
import { fijarFecha, prepararCuenta, totalEnMano } from './helpers.js'

beforeEach(async () => {
  fijarFecha('2027-01-05')
  await prepararCuenta({ total: 200000, mesFijosAplicado: '2027-01' })
  await db.gastos_fijos.add({ nombre: 'Reloj', monto: 52000, moneda: 'ARS', tipo: 'cuotas', total_cuotas: 2, cuotas_pagadas: 1, activo: 1 })
})

describe('pantalla de Gastos: tilde de pagado', () => {
  it('tocarlo paga, el gasto queda en 2/2 a la vista, y volver a tocarlo lo deshace', async () => {
    const user = userEvent.setup()
    render(<Gastos />)
    const tilde = await screen.findByRole('checkbox', { name: 'Reloj: pagado este mes' })
    expect(tilde).not.toBeChecked()
    expect(screen.getByText('1/2')).toBeInTheDocument()

    await user.click(tilde)
    await waitFor(() => expect(tilde).toBeChecked())
    expect(screen.getByText('2/2')).toBeInTheDocument()
    expect(await totalEnMano()).toBe(148000)

    await user.click(tilde)
    await waitFor(() => expect(tilde).not.toBeChecked())
    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(await totalEnMano()).toBe(200000)
  })
})
