import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { SESION_VACIA, useUsuarioStore } from 'stores/usuario.store'
import { renderizarEnRuta } from 'test/conRouter'
import { API, servidor } from 'test/servidor'
import type { ParametrosCatalogo } from '../tipos'
import CatalogoGeneral from './index'

describe('Catálogo General · paginación', () => {
  const peticiones: ParametrosCatalogo[] = []

  beforeEach(() => {
    peticiones.length = 0
    useUsuarioStore.setState({ ...SESION_VACIA, autorizado: true, permisos: ['ADMINISTRADOR'] })
    servidor.use(
      http.get(`${API}/user/get-areas`, () => HttpResponse.json([{ id: 1, nombre: 'AREA UNO' }])),
      http.get(`${API}/user/get-warehouses`, () =>
        HttpResponse.json([{ id: 1, nombre: 'PRINCIPAL' }]),
      ),
      http.post(`${API}/current-inventory/list-catalog-general`, async ({ request }) => {
        const cuerpo = (await request.json()) as ParametrosCatalogo
        peticiones.push(cuerpo)
        return HttpResponse.json({
          results: [],
          filtered: 100,
          pagination: { ...cuerpo.pagination, total: 100, totalItems: 100 },
        })
      }),
    )
    localStorage.setItem(
      'catalogoGeneral.busqueda',
      JSON.stringify({ textoBusqueda: 'cable', areas: [1], bodegas: [1], estado: ['disponible'] }),
    )
    localStorage.setItem(
      'catalogoGeneral.pagination',
      JSON.stringify({ current: 3, pageSize: 12, total: 100 }),
    )
  })

  it('recupera la búsqueda guardada con su página y vuelve a la 1 al buscar otra cosa', async () => {
    const usuario = userEvent.setup({ pointerEventsCheck: 0 })
    renderizarEnRuta(<CatalogoGeneral />, '/catalogos/general')

    // Al montar (F5 o volver de un detalle) repite la última búsqueda en la página donde estaba.
    await waitFor(() => expect(peticiones).toHaveLength(1))
    expect(peticiones[0]).toMatchObject({
      textoBusqueda: 'cable',
      pagination: { current: 3, pageSize: 12 },
    })

    const texto = screen.getByPlaceholderText(/Texto de búsqueda/)
    await waitFor(() => expect(texto).toHaveValue('cable'))
    await waitFor(() => expect(texto).toBeEnabled())
    await usuario.clear(texto)
    await usuario.type(texto, 'monitor')
    await usuario.click(screen.getByRole('button', { name: /Buscar/ }))

    await waitFor(() => expect(peticiones).toHaveLength(2))
    expect(peticiones[1]).toMatchObject({
      textoBusqueda: 'monitor',
      pagination: { current: 1, pageSize: 12 },
    })
  })
})
