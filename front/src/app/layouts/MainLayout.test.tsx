import { beforeEach, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SESION_VACIA, useUsuarioStore } from 'stores/usuario.store'
import { useUiStore } from 'stores/ui.store'
import { renderizarEnRuta } from 'test/conRouter'
import MainLayout from './MainLayout'

describe('MainLayout', () => {
  beforeEach(() => {
    useUsuarioStore.setState({
      ...SESION_VACIA,
      autorizado: true,
      nombre: 'Ana Pruebas',
      permisos: ['V-CATALOGOS-TITULO', 'V-CATALOGO-MENU', 'V-CATALOGO-GENERAL'],
    })
    useUiStore.setState({ menuColapsado: false, esMovil: false, menuMovilAbierto: false })
  })

  it('muestra el nombre del usuario, el menú permitido, las migas y el contenido', () => {
    renderizarEnRuta(<MainLayout>contenido de la página</MainLayout>, '/catalogo/general')
    expect(screen.getByText('Ana Pruebas', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('contenido de la página')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Inicio' })).toBeInTheDocument()
    expect(screen.getAllByText('Búsqueda General').length).toBeGreaterThan(0)
    expect(screen.queryByText('Préstamos')).toBeNull()
  })

  it('colapsa y expande el menú lateral con el botón de la cabecera', async () => {
    const { container } = renderizarEnRuta(<MainLayout>x</MainLayout>, '/catalogo/general')
    // Sin el disparador de antd, que va fijo al fondo de la ventana y tapaba las últimas opciones.
    expect(container.querySelector('.ant-layout-sider-trigger')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Colapsar menú' }))
    expect(useUiStore.getState().menuColapsado).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Expandir menú' }))
    expect(useUiStore.getState().menuColapsado).toBe(false)
  })

  it('la lista de opciones se desplaza dentro del menú, con el logo fijo arriba', () => {
    renderizarEnRuta(<MainLayout>x</MainLayout>, '/catalogo/general')
    const lista = screen.getByTestId('menu-desplazable')
    expect(lista).toHaveStyle({ overflowY: 'auto', minHeight: '0' })
    expect(lista.querySelector('.ant-menu')).not.toBeNull()
    expect(lista.querySelector('img')).toBeNull()
  })

  it('en móvil el botón de la cabecera abre el cajón del menú', async () => {
    useUiStore.setState({ esMovil: true })
    renderizarEnRuta(<MainLayout>x</MainLayout>, '/catalogo/general')
    await userEvent.click(screen.getByRole('button', { name: 'Abrir menú' }))
    expect(useUiStore.getState().menuMovilAbierto).toBe(true)
    // El cajón se monta al abrirse: se espera a que aparezca su menú para no dejar trabajo de React pendiente.
    expect((await screen.findAllByRole('menu')).length).toBeGreaterThan(0)
  })
})
