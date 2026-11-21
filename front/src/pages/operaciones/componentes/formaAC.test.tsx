import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderizar } from 'test/renderizar'
import { API, servidor } from 'test/servidor'
import FormaNuevoItemAC from './formaAC'

// El formulario de datos generales tiene sus propias pruebas; aquí basta con que entregue los valores.
vi.mock('pages/catalogos/articulos/editarDetalle/componentes/formaEdicionArticulo', () => ({
  default: ({ handleFinish }: { handleFinish: (valores: Record<string, unknown>) => void }) => (
    <button
      type="button"
      onClick={() =>
        handleFinish({ titulo: 'SILLA', descripcion: 'Plegable', cantidad: 1, precio: 100, area: 1 })
      }
    >
      Guardar y siguiente
    </button>
  ),
}))

describe('FormaNuevoItemAC (artículo nuevo de compra o alta)', () => {
  const fichasPedidas: unknown[] = []

  beforeEach(() => {
    fichasPedidas.length = 0
    servidor.use(
      // Como el API: la respuesta de crear el artículo trae el producto SIN `archivos`.
      http.put(`${API}/groups/activity-purchase`, () =>
        HttpResponse.json({
          id: 90,
          inventarioActual: { id: 77, producto: { id: 5, titulo: 'SILLA', descripcion: 'Plegable' } },
        }),
      ),
      http.post(`${API}/file/get-response-interface`, async ({ request }) => {
        fichasPedidas.push(await request.json())
        return HttpResponse.json([])
      }),
    )
  })

  it('tras guardar los datos generales, el paso de fotos permite subir imágenes', async () => {
    const usuario = userEvent.setup({ pointerEventsCheck: 0 })
    const { container } = renderizar(
      <FormaNuevoItemAC handleFinish={vi.fn()} grupoId={8} movimientoTipoId={15} />,
    )

    await usuario.click(screen.getByRole('button', { name: 'Guardar y siguiente' }))

    await waitFor(() => expect(fichasPedidas).toEqual([{ ids: [] }]))
    await waitFor(() => {
      const subida = container.querySelector('.ant-upload input[type="file"]')
      expect(subida).not.toBeNull()
      expect(subida).toBeEnabled()
    })
    expect(container.querySelector('.ant-upload-disabled')).toBeNull()
  })
})
