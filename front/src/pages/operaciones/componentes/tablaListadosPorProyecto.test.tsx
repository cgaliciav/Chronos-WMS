import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App, ConfigProvider } from 'antd'
import esES from 'antd/es/locale/es_ES'
import { SESION_VACIA, useUsuarioStore } from 'stores/usuario.store'
import { renderizar } from 'test/renderizar'
import { configuracionTag, tema } from 'tema'
import type { ParametrosTabla } from 'types/api'
import type { PeticionTabla } from '../tipos'
import TablaListadosPorProyecto from './tablaListadosPorProyecto'

describe('TablaListadosPorProyecto · paginación', () => {
  const fnPeticion = vi.fn((parametros: ParametrosTabla) =>
    Promise.resolve({
      results: [{ id: parametros.pagination?.current ?? 0 }],
      filtered: 50,
      pagination: { ...parametros.pagination, total: 50, totalItems: 50 },
    }),
  ) as unknown as PeticionTabla & ReturnType<typeof vi.fn>

  const tabla = (conteoRefresh: number, proyectoId: number) => (
    <TablaListadosPorProyecto
      columns={[{ title: 'Id', dataIndex: 'id', key: 'id' }]}
      fnPeticion={fnPeticion}
      proyectoId={proyectoId}
      conteoRefresh={conteoRefresh}
    />
  )

  beforeEach(() => {
    fnPeticion.mockClear()
    useUsuarioStore.setState({ ...SESION_VACIA, autorizado: true, permisos: [] })
  })

  it('una búsqueda nueva vuelve a la página 1', async () => {
    const usuario = userEvent.setup({ pointerEventsCheck: 0 })
    const { rerender } = renderizar(tabla(1, 7))
    await waitFor(() => expect(fnPeticion).toHaveBeenCalledTimes(1))

    await usuario.click(await screen.findByRole('button', { name: 'Página 3' }))
    await waitFor(() => expect(fnPeticion).toHaveBeenCalledTimes(2))
    expect(fnPeticion.mock.calls[1][0]).toMatchObject({ pagination: { current: 3 }, proyectoId: 7 })

    // El formulario de búsqueda cambia los filtros y sube `conteoRefresh`.
    rerender(
      <ConfigProvider locale={esES} theme={tema} tag={configuracionTag}>
        <App>{tabla(2, 8)}</App>
      </ConfigProvider>,
    )
    await waitFor(() => expect(fnPeticion).toHaveBeenCalledTimes(3))
    expect(fnPeticion.mock.calls[2][0]).toMatchObject({
      pagination: { current: 1, pageSize: 10 },
      proyectoId: 8,
    })
  })
})
