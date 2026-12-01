import { beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { notification } from 'helpers/feedback'
import { API, servidor } from 'test/servidor'
import { alTerminarSesion, apiClient, conToken, PeticionBase, urlDelApi } from '.'

describe('apiClient y PeticionBase', () => {
  beforeEach(() => {
    vi.spyOn(notification, 'error').mockImplementation(() => {})
  })

  it('envía el token en la cabecera auth', async () => {
    localStorage.setItem('t', 'mi-token')
    let cabecera: string | null = null
    servidor.use(
      http.get(`${API}/area/list-names`, ({ request }) => {
        cabecera = request.headers.get('auth')
        return HttpResponse.json([])
      }),
    )
    await PeticionBase.listadoSimple('area')
    expect(cabecera).toBe('mi-token')
  })

  it('guarda el token renovado que llega en la cabecera t', async () => {
    servidor.use(
      http.get(`${API}/area/list-names`, () =>
        HttpResponse.json([], {
          headers: { t: 'token-renovado', 'Access-Control-Expose-Headers': 't' },
        }),
      ),
    )
    await PeticionBase.listadoSimple('area')
    expect(localStorage.getItem('t')).toBe('token-renovado')
  })

  it('rechaza la promesa y notifica cuando el API responde error (corrige F1)', async () => {
    servidor.use(
      http.post(`${API}/groups/list-antd`, () =>
        HttpResponse.json({ message: 'Sin permiso' }, { status: 403 }),
      ),
    )
    await expect(PeticionBase.listado('groups', {})).rejects.toMatchObject({
      response: { status: 403 },
    })
    expect(notification.error).toHaveBeenCalledWith({ title: 'Sin permiso' })
  })

  describe('sesión terminada', () => {
    const cerrar = vi.fn()
    beforeEach(() => {
      cerrar.mockClear()
      alTerminarSesion(cerrar)
      localStorage.setItem('t', 'mi-token')
    })

    it('un 401 con sesionInvalida cierra la sesión y avisa una sola vez', async () => {
      servidor.use(
        http.get(`${API}/area/list-names`, () =>
          HttpResponse.json({ message: 'Token inválido', sesionInvalida: true }, { status: 401 }),
        ),
      )
      const resultados = await Promise.allSettled([
        PeticionBase.listadoSimple('area'),
        PeticionBase.listadoSimple('area'),
      ])
      expect(resultados.map(r => r.status)).toEqual(['rejected', 'rejected'])
      expect(cerrar).toHaveBeenCalled()
      const avisos = vi.mocked(notification.error).mock.calls.map(([config]) => config)
      expect(avisos).toHaveLength(2)
      // Misma `key`: antd muestra una sola notificación.
      expect(new Set(avisos.map(aviso => aviso.key))).toEqual(new Set(['sesion-terminada']))
      expect(avisos[0]).toMatchObject({ title: 'Tu sesión terminó' })
    })

    it.each(['Token inválido', 'Token requerido', 'Sesión terminada. Inicia sesión de nuevo'])(
      'reconoce por el mensaje a un API sin la bandera: %s',
      async mensaje => {
        servidor.use(
          http.get(`${API}/area/list-names`, () =>
            HttpResponse.json({ message: mensaje }, { status: 401 }),
          ),
        )
        await expect(PeticionBase.listadoSimple('area')).rejects.toBeTruthy()
        expect(cerrar).toHaveBeenCalledOnce()
      },
    )

    it('un 401 por falta de rol o un 403 no cierran la sesión', async () => {
      servidor.use(
        http.get(`${API}/area/list-names`, () =>
          HttpResponse.json({ message: 'Usuario sin autorización' }, { status: 401 }),
        ),
        http.post(`${API}/groups/list-antd`, () =>
          HttpResponse.json({ message: 'Sin permiso' }, { status: 403 }),
        ),
      )
      await expect(PeticionBase.listadoSimple('area')).rejects.toBeTruthy()
      await expect(PeticionBase.listado('groups', {})).rejects.toBeTruthy()
      expect(cerrar).not.toHaveBeenCalled()
      expect(notification.error).toHaveBeenCalledWith({ title: 'Usuario sin autorización' })
    })

    it('sin token (p. ej. contraseña incorrecta en el login) no hay sesión que cerrar', async () => {
      localStorage.removeItem('t')
      servidor.use(
        http.get(`${API}/area/list-names`, () =>
          HttpResponse.json({ message: 'Token requerido', sesionInvalida: true }, { status: 401 }),
        ),
      )
      await expect(PeticionBase.listadoSimple('area')).rejects.toBeTruthy()
      expect(cerrar).not.toHaveBeenCalled()
      expect(notification.error).toHaveBeenCalledWith({ title: 'Token requerido' })
    })

    it('al cerrar sesión a mano con el token ya inválido no se muestra ningún aviso', async () => {
      servidor.use(
        http.post(`${API}/auth/logout`, () =>
          HttpResponse.json({ message: 'Token inválido', sesionInvalida: true }, { status: 401 }),
        ),
      )
      await expect(apiClient.post('auth/logout')).rejects.toBeTruthy()
      expect(cerrar).toHaveBeenCalledOnce()
      expect(notification.error).not.toHaveBeenCalled()
    })
  })

  it('rechaza también ante errores de red', async () => {
    servidor.use(http.get(`${API}/area/list-names`, () => HttpResponse.error()))
    await expect(apiClient.get('/area/list-names')).rejects.toBeTruthy()
    expect(notification.error).toHaveBeenCalledOnce()
  })

  it('devuelve el cuerpo de la respuesta', async () => {
    servidor.use(
      http.post(`${API}/groups/list-antd`, async ({ request }) =>
        HttpResponse.json({
          results: [{ id: 1 }],
          pagination: { current: 1, pageSize: 10, total: 1 },
          eco: await request.json(),
        }),
      ),
    )
    const resultado = await PeticionBase.listado<{ id: number }>('groups', { sortField: 'id' })
    expect(resultado.results).toEqual([{ id: 1 }])
    expect(resultado).toMatchObject({ eco: { sortField: 'id' } })
  })

  it('conToken añade ?auth= o &auth= y respeta URLs vacías o sin sesión', () => {
    expect(conToken('/api/file/1')).toBe('/api/file/1')
    localStorage.setItem('t', 'a b')
    expect(conToken('/api/file/1')).toBe('/api/file/1?auth=a%20b')
    expect(conToken('/api/file/1?x=1')).toBe('/api/file/1?x=1&auth=a%20b')
    expect(conToken(undefined)).toBeUndefined()
  })

  it('urlDelApi une la base y la ruta con una sola barra (Express 5 responde 404 a /api//file)', () => {
    expect(urlDelApi('file/thumbnail/7')).toBe(`${API}/file/thumbnail/7`)
    expect(urlDelApi('/file/file')).toBe(`${API}/file/file`)
    expect(urlDelApi('//file/report/a.xlsx')).toBe(`${API}/file/report/a.xlsx`)
  })
})
