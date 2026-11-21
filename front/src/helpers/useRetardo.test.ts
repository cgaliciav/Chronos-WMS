import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { RETARDO_BUSQUEDA_MS, useRetardo } from './useRetardo'

describe('useRetardo', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('solo ejecuta la última acción cuando se deja de llamar', () => {
    const buscar = vi.fn()
    const { result } = renderHook(() => useRetardo())

    result.current(() => buscar('c'))
    vi.advanceTimersByTime(RETARDO_BUSQUEDA_MS - 1)
    result.current(() => buscar('ca'))
    result.current(() => buscar('cab'))
    expect(buscar).not.toHaveBeenCalled()

    vi.advanceTimersByTime(RETARDO_BUSQUEDA_MS)
    expect(buscar).toHaveBeenCalledOnce()
    expect(buscar).toHaveBeenCalledWith('cab')
  })

  it('cancela lo pendiente al desmontar', () => {
    const buscar = vi.fn()
    const { result, unmount } = renderHook(() => useRetardo(100))
    result.current(buscar)
    unmount()
    vi.advanceTimersByTime(500)
    expect(buscar).not.toHaveBeenCalled()
  })
})
