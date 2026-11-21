import type { ReactNode } from 'react'
import { Breadcrumb, Button, Drawer, Flex, Layout, Menu, Typography, theme } from 'antd'
import { MenuFoldOutlined, MenuOutlined, MenuUnfoldOutlined } from '@ant-design/icons'
import { Link, useLocation } from 'react-router'
import { version } from '../../../package.json'
import ErrorBoundary from 'app/errors/ErrorBoundary'
import { useMenuItems } from 'app/menu/useMenuItems'
import NotificacionesCampana from 'app/notificaciones/NotificacionesCampana'
import { ANCHO_MENU, useUiStore } from 'stores/ui.store'
import { useUsuarioStore } from 'stores/usuario.store'
import Logo from './Logo'
import MenuUsuario from './MenuUsuario'
import PieDePagina from './PieDePagina'
import { useVersionApi } from './useVersionApi'

/**
 * Layout principal con antd puro (plan 01 fase 6): menú lateral (cajón en móvil), cabecera con versiones,
 * usuario y notificaciones, migas de pan desde el menú, contenido con límite de errores y pie.
 *
 * El menú lateral ocupa el alto de la ventana: el logo queda fijo y la lista de opciones se desplaza sola cuando no
 * cabe. Se colapsa con el botón de la cabecera (el disparador de antd va fijo al fondo y tapaba las últimas opciones).
 */
export default function MainLayout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const { items, seleccionadas, abiertas, camino } = useMenuItems(pathname)
  const {
    menuColapsado,
    esMovil,
    menuMovilAbierto,
    fijarMenuColapsado,
    alternarMenuColapsado,
    alternarMenuMovil,
  } = useUiStore()
  const nombre = useUsuarioStore(estado => estado.nombre)
  const versionApi = useVersionApi()
  const { token } = theme.useToken()

  const menu = (
    <Menu
      mode="inline"
      items={items}
      selectedKeys={seleccionadas}
      defaultOpenKeys={abiertas}
      // En móvil, elegir una opción cierra el cajón.
      onClick={() => esMovil && menuMovilAbierto && alternarMenuMovil()}
      style={{ borderInlineEnd: 0, background: 'transparent' }}
    />
  )

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {esMovil ? (
        <Drawer
          placement="left"
          open={menuMovilAbierto}
          onClose={alternarMenuMovil}
          size={ANCHO_MENU}
          closable={false}
          styles={{ body: { padding: 0 } }}
        >
          <Logo />
          {menu}
        </Drawer>
      ) : (
        <Layout.Sider
          width={ANCHO_MENU}
          collapsible
          trigger={null}
          collapsed={menuColapsado}
          onCollapse={fijarMenuColapsado}
          breakpoint="lg"
          theme="light"
          style={{
            position: 'sticky',
            top: 0,
            height: '100vh',
            borderInlineEnd: `1px solid ${token.colorBorderSecondary}`,
          }}
        >
          <Flex vertical style={{ height: '100%' }}>
            <Logo soloIcono={menuColapsado} />
            <div
              data-testid="menu-desplazable"
              style={{ flex: 1, minHeight: 0, overflowX: 'hidden', overflowY: 'auto' }}
            >
              {menu}
            </div>
          </Flex>
        </Layout.Sider>
      )}
      <Layout>
        <Layout.Header
          style={{
            background: token.colorBgContainer,
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            padding: '0 12px',
            position: 'sticky',
            top: 0,
            zIndex: 10,
          }}
        >
          <Flex align="center" justify="space-between" style={{ height: '100%' }} gap={8}>
            <Flex align="center" gap={6} style={{ minWidth: 0 }}>
              {esMovil ? (
                <Button
                  type="text"
                  icon={<MenuOutlined />}
                  onClick={alternarMenuMovil}
                  aria-label="Abrir menú"
                />
              ) : (
                <Button
                  type="text"
                  icon={menuColapsado ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  onClick={alternarMenuColapsado}
                  aria-label={menuColapsado ? 'Expandir menú' : 'Colapsar menú'}
                />
              )}
              <Typography.Text ellipsis>
                <strong>{`Ver. ${version} · API ${versionApi}`}</strong> · {nombre}
              </Typography.Text>
            </Flex>
            <Flex align="center" gap={8}>
              <NotificacionesCampana />
              <MenuUsuario />
            </Flex>
          </Flex>
        </Layout.Header>
        <Layout.Content style={{ padding: '8px 12px' }}>
          {camino.length ? (
            <Breadcrumb
              style={{ marginBottom: 8 }}
              items={[
                { key: 'inicio', title: <Link to="/">Inicio</Link> },
                ...camino.map(entrada => ({
                  key: entrada.key ?? entrada.title,
                  title: entrada.title,
                })),
              ]}
            />
          ) : null}
          {/* La clave reinicia el límite de errores al cambiar de ruta. */}
          <ErrorBoundary key={pathname}>{children}</ErrorBoundary>
        </Layout.Content>
        <Layout.Footer style={{ padding: '12px', background: 'transparent' }}>
          <PieDePagina />
        </Layout.Footer>
      </Layout>
    </Layout>
  )
}
