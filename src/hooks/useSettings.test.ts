import { createElement, type ReactNode } from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { ClockProvider } from '../clock/clockContext'
import { createFakeClock } from '../clock/fakeClock'
import { useSettings } from './useSettings'

const KEY = 'c123-penalty-check-settings'

describe('useSettings save debounce on the Clock', () => {
  beforeEach(() => localStorage.clear())

  it('writes the settings 300 ms after the last change and not before', () => {
    const clock = createFakeClock(0)
    const { result } = renderHook(() => useSettings(), {
      wrapper: ({ children }: { children: ReactNode }) => createElement(ClockProvider, { clock, children }),
    })
    act(() => result.current.updateSettings({ theme: 'dark' }))

    act(() => clock.advance(299))
    expect(localStorage.getItem(KEY)).toBeNull()
    act(() => clock.advance(1))
    expect(JSON.parse(localStorage.getItem(KEY)!).theme).toBe('dark')
  })
})
