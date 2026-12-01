import axios, { AxiosError, type AxiosRequestConfig } from 'axios'
import { notification } from 'helpers/feedback'
import { guardarToken, obtenerToken } from 'helpers/storage'
import type { NombreEstatus, ParametrosTabla, RespuestaMensaje, ResultadoTabla } from 'types/api'

/** URL base del API: dominio actual + `VITE_API_URL` (por defecto `/api/`). */
function configuracionApi() {
  const { protocol, hostname, port } = window.location
  const dominio =
    port && port !== '80' && port !== '443'
      ? `${protocol}//${hostname}:${port}`
      : `${protocol}//${hostname}`
  const ruta = import.meta.env.VITE_API_URL || '/api/'
  const rutaNormalizada = ruta.startsWith('/') ? ruta : `/${ruta}`
  return { dominio, ruta: rutaNormalizada, url: `${dominio}${rutaNormalizada}` }
}

export const apiURLBase = configuracionApi().url

/**
 * URL absoluta de un recurso del API para el navegador (`<img src>`, `Upload action`, `EventSource`). `apiURLBase` ya
 * termina en `/`: `${apiURLBase}/file/...` daba `/api//file/...`, que Express 5 no reconoce (404).
 */
export const urlDelApi = (ruta: string) => `${apiURLBase}${ruta.replace(/^\/+/, '')}`

if (import.meta.env.DEV) console.log(import.meta.env.MODE, apiURLBase)

export const apiClient = axios.create({
  baseURL: apiURLBase,
  timeout: 25000,
})

apiClient.interceptors.request.use(peticion => {
  const token = obtenerToken()
  if (token) peticion.headers.set('auth', token)
  return peticion
})

interface CuerpoError {
  message?: string
  /** El API (v2.96+) marca así los 401 de sesión: token ausente, inválido o expirado, y sesión cerrada. */
  sesionInvalida?: boolean
}

/** Los mismos 401 de sesión en un API anterior a la bandera `sesionInvalida`. */
const MENSAJES_SESION = /^(Token inválido|Token requerido|Sesión terminada)/

const CLAVE_AVISO_SESION = 'sesion-terminada'

let cerrarSesion: (() => void) | null = null

/**
 * Registra qué hacer cuando el API dice que la sesión ya no vale. Lo registra `stores/usuario.store` (que importa
 * este módulo; al revés habría un ciclo de importaciones).
 */
export function alTerminarSesion(manejador: () => void): void {
  cerrarSesion = manejador
}

/**
 * ¿El API rechazó la petición porque la sesión ya no vale? Solo cuenta si la petición llevaba token: los demás 401
 * (falta de un rol, contraseña incorrecta en el login) no cierran la sesión.
 */
function esSesionTerminada(error: AxiosError<CuerpoError>): boolean {
  if (error.response?.status !== 401) return false
  if (!error.config?.headers.get('auth')) return false
  const { sesionInvalida, message } = error.response.data ?? {}
  return sesionInvalida === true || MENSAJES_SESION.test(message ?? '')
}

apiClient.interceptors.response.use(
  respuesta => {
    // El API renueva el token en la cabecera `t`.
    const tokenNuevo = respuesta.headers.t as string | undefined
    if (tokenNuevo) guardarToken(tokenNuevo)
    return respuesta
  },
  (error: AxiosError<CuerpoError>) => {
    if (import.meta.env.DEV) console.log('error ApiClient', { error })
    if (esSesionTerminada(error)) {
      // Token inválido o caducado: se cierra la sesión local (el layout manda al login) con un solo aviso, aunque
      // fallen varias peticiones a la vez. Al cerrar sesión a mano no hace falta avisar.
      cerrarSesion?.()
      if (!error.config?.url?.includes('auth/logout')) {
        notification.error({
          key: CLAVE_AVISO_SESION,
          title: 'Tu sesión terminó',
          description: 'Inicia sesión de nuevo para continuar.',
        })
      }
      return Promise.reject(error)
    }
    notification.error({ title: error.response?.data?.message ?? error.message })
    // Antes devolvía el error y la promesa se resolvía con él (hallazgo F1): ahora se rechaza y quien llama
    // decide con try/catch (la notificación ya se mostró aquí).
    return Promise.reject(error)
  },
)

/**
 * Añade el token como `?auth=` a una URL del API que el navegador carga directamente (imágenes, miniaturas,
 * descargas): los `GET /file/*` exigen token (plan 02, fase 2).
 */
export function conToken<T extends string | undefined>(url: T): T {
  const token = obtenerToken()
  if (!url || !token) return url
  const separador = url.includes('?') ? '&' : '?'
  return `${url}${separador}auth=${encodeURIComponent(token)}` as T
}

/** Elemento de los endpoints `list-names`. */
export type ElementoListado = Pick<NombreEstatus, 'id' | 'nombre'> & Record<string, unknown>

async function pedir<T>(configuracion: AxiosRequestConfig): Promise<T> {
  const { data } = await apiClient.request<T>(configuracion)
  return data
}

function registrar(etiqueta: string, parametros: unknown) {
  if (import.meta.env.DEV) console.log(`---PARAMETROS ${etiqueta}`, parametros)
}

/**
 * Operaciones genéricas sobre `/<recurso>/…`. Cada servicio (`services/axios/<recurso>`) las fija a su recurso.
 * Todas rechazan la promesa si el API responde con error.
 */
export class PeticionBase {
  static listadoSimple = <T = ElementoListado>(recurso: string) =>
    pedir<T[]>({ method: 'get', url: `/${recurso}/list-names` })

  static listado = <T>(recurso: string, parametros: ParametrosTabla = {}) => {
    registrar('listado', parametros)
    return pedir<ResultadoTabla<T>>({
      method: 'post',
      url: `/${recurso}/list-antd`,
      data: { ...parametros },
    })
  }

  static obtenerId = <T>(recurso: string, id: number | string) =>
    pedir<T>({ method: 'get', url: `/${recurso}/${id}` })

  static editar = <T = RespuestaMensaje>(recurso: string, parametros: object = {}) => {
    registrar('editar', parametros)
    return pedir<T>({ method: 'put', url: `/${recurso}/edit`, data: { ...parametros } })
  }

  static nuevo = <T = RespuestaMensaje>(recurso: string, parametros: object = {}) => {
    registrar('nuevo', parametros)
    return pedir<T>({ method: 'post', url: `/${recurso}/new`, data: { ...parametros } })
  }

  static habilitar = <T = RespuestaMensaje>(recurso: string, id: number | string) =>
    pedir<T>({ method: 'put', url: `/${recurso}/enable/${id}` })

  static inhabilitar = <T = RespuestaMensaje>(recurso: string, id: number | string) =>
    pedir<T>({ method: 'put', url: `/${recurso}/disable/${id}` })

  static finalizar = <T = RespuestaMensaje>(recurso: string, id: number | string) =>
    pedir<T>({ method: 'put', url: `/${recurso}/closure/${id}` })

  static generalPut = <T = RespuestaMensaje>(
    recurso: string,
    ruta: string,
    parametros: object = {},
  ) => {
    registrar('PUT', parametros)
    return pedir<T>({ method: 'put', url: `/${recurso}/${ruta}`, data: { ...parametros } })
  }

  static generalPost = <T = RespuestaMensaje>(
    recurso: string,
    ruta: string,
    parametros: object = {},
  ) => {
    registrar('POST', parametros)
    return pedir<T>({ method: 'post', url: `/${recurso}/${ruta}`, data: { ...parametros } })
  }

  static generalPostBlob = (recurso: string, ruta: string, parametros: object = {}) => {
    registrar('POST blob', parametros)
    return pedir<Blob>({
      method: 'post',
      url: `/${recurso}/${ruta}`,
      data: { ...parametros },
      responseType: 'blob',
    })
  }

  static generalGet = <T>(recurso: string, ruta: string, parametro: number | string) =>
    pedir<T>({ method: 'get', url: `/${recurso}/${ruta}/${parametro}` })

  static generalGetNoParam = <T>(recurso: string, ruta: string) =>
    pedir<T>({ method: 'get', url: `/${recurso}/${ruta}` })

  static generalDelete = <T = RespuestaMensaje>(
    recurso: string,
    ruta: string,
    parametros: object = {},
  ) => pedir<T>({ method: 'delete', url: `/${recurso}/${ruta}`, data: { ...parametros } })
}

export { AxiosError }
