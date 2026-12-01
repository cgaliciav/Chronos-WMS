import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderizar } from 'test/renderizar'
import { API, servidor } from 'test/servidor'
import FormaEdicionArticulo from './formaEdicionArticulo'

describe('FormaEdicionArticulo · áreas', () => {
  beforeEach(() => {
    servidor.use(
      http.get(`${API}/warehouse/list-names`, () =>
        HttpResponse.json([{ id: 1, nombre: 'BODEGA CEDRO' }]),
      ),
      // El usuario tiene dos de las tres áreas que existen.
      http.get(`${API}/user/get-areas`, () =>
        HttpResponse.json([
          { id: 3, nombre: 'UTILERÍA' },
          { id: 4, nombre: 'DECORACIÓN' },
        ]),
      ),
      http.get(`${API}/area/list-names`, () =>
        HttpResponse.json([
          { id: 3, nombre: 'UTILERÍA' },
          { id: 4, nombre: 'DECORACIÓN' },
          { id: 5, nombre: 'VESTUARIO' },
        ]),
      ),
    )
  })

  const opcionesDeArea = async () => {
    const usuario = userEvent.setup({ pointerEventsCheck: 0 })
    await usuario.click(await screen.findByRole('combobox', { name: 'Area' }))
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0))
    return [...document.querySelectorAll('.ant-select-item-option-content')].map(opcion =>
      opcion.textContent?.trim(),
    )
  }

  it('en un artículo nuevo solo ofrece las áreas asignadas al usuario', async () => {
    renderizar(<FormaEdicionArticulo guardando={false} habilitado esNuevo handleFinish={vi.fn()} />)

    expect(await opcionesDeArea()).toEqual(['UTILERÍA', 'DECORACIÓN'])
  })

  it('al editar conserva el área actual del artículo aunque el usuario no la tenga', async () => {
    renderizar(
      <FormaEdicionArticulo
        guardando={false}
        habilitado
        handleFinish={vi.fn()}
        valoresIniciales={{ id: 9, titulo: 'SACO', descripcion: 'Azul', area: 5, bodega: 1 }}
      />,
    )

    expect(await opcionesDeArea()).toEqual(['UTILERÍA', 'DECORACIÓN', 'VESTUARIO'])
  })
})
