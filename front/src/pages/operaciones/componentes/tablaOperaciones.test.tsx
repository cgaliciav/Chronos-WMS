import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderizar } from 'test/renderizar'
import type { ParametrosTabla } from 'types/api'
import type { MovimientoOperacion, PeticionTabla } from '../tipos'
import TablaOperaciones from './tablaOperaciones'

describe('TablaOperaciones · pie del listado', () => {
  let paginacion: { total: number; totalItems: number; fueraDeAlcance?: number }
  const fnPeticion = vi.fn((parametros: ParametrosTabla) =>
    Promise.resolve({
      results: [{ id: 1547 }],
      filtered: paginacion.total,
      pagination: { ...parametros.pagination, ...paginacion },
    }),
  ) as unknown as PeticionTabla<MovimientoOperacion>

  const pintar = () =>
    renderizar(
      <TablaOperaciones
        columns={[{ title: 'Id', dataIndex: 'id', key: 'id' }]}
        fnPeticion={fnPeticion}
        grupoId={51}
      />,
    )

  beforeEach(() => {
    paginacion = { total: 1, totalItems: 1 }
  })

  it('avisa aparte de los artículos que el usuario no ve por su área o almacén, sin llamarlos «filtrados»', async () => {
    paginacion = { total: 1, totalItems: 1, fueraDeAlcance: 1 }
    pintar()

    expect(
      await screen.findByText(
        'Este listado tiene 1 artículo más, en un área o almacén que no tienes asignado.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(/Registros 1 al 1, de/)).toBeInTheDocument()
    expect(screen.queryByText(/filtrados/)).toBeNull()
  })

  it('solo dice «filtrados» cuando hay un filtro de columna, y no avisa si no hay nada oculto', async () => {
    paginacion = { total: 1, totalItems: 3, fueraDeAlcance: 0 }
    pintar()

    expect(await screen.findByText(/de\s+1\s+filtrados \(3 totales\)/)).toBeInTheDocument()
    expect(screen.queryByText(/Este listado tiene/)).toBeNull()
  })
})
