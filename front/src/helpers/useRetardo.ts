import { useCallback, useEffect, useRef } from 'react'

/** Espera, en milisegundos, antes de lanzar una búsqueda remota mientras el usuario teclea. */
export const RETARDO_BUSQUEDA_MS = 300

/**
 * Devuelve una función que ejecuta la acción recibida cuando pasan `ms` sin que se vuelva a llamar: cada llamada
 * cancela la anterior. Para los `Select` con búsqueda remota, que si no piden al API en cada tecla:
 * `onSearch={texto => conRetardo(() => buscar(texto))}`. Al desmontar se cancela lo pendiente.
 */
export function useRetardo(ms = RETARDO_BUSQUEDA_MS): (accion: () => void) => void {
  const temporizadorRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(temporizadorRef.current), [])

  return useCallback(
    (accion: () => void) => {
      clearTimeout(temporizadorRef.current)
      temporizadorRef.current = setTimeout(accion, ms)
    },
    [ms],
  )
}
