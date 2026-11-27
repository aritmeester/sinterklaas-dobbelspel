import { useEffect, useRef, useState } from 'react'

export type WakeStatus = 'active' | 'unavailable' | 'disabled'
const retryDelay = [500, 1500, 3500]

export function createWakeLock(report: (status: WakeStatus) => void) {
  let wanted = false
  let inFlight = false
  let releasing = false
  let disposed = false
  let away = false
  let held: WakeLockSentinel | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let attempts = 0

  const eligible = () => !disposed && wanted && !away && document.visibilityState === 'visible' && Boolean(navigator.wakeLock)
  const notify = (status: WakeStatus) => { if (!disposed) report(status) }

  function retry() {
    if (!eligible() || timer !== undefined || attempts >= retryDelay.length) return
    timer = setTimeout(() => {
      timer = undefined
      void acquire()
    }, retryDelay[attempts++])
  }

  function released() {
    held = null
    notify(wanted ? 'unavailable' : 'disabled')
    retry()
  }

  async function release() {
    if (!held) return
    const lock = held
    held = null
    releasing = true
    lock.removeEventListener('release', released)
    try { await lock.release() } catch { /* The OS may already have released it. */ }
    finally {
      releasing = false
      if (eligible()) void acquire()
    }
  }

  async function acquire() {
    if (!eligible() || held || inFlight || releasing) return
    inFlight = true
    try {
      const lock = await navigator.wakeLock.request('screen')
      if (!eligible()) {
        try { await lock.release() } catch { /* The OS may already have released it. */ }
        if (eligible()) retry()
      } else if (lock.released) {
        retry()
      } else {
        held = lock
        lock.addEventListener('release', released, { once: true })
        notify('active')
      }
    } catch {
      notify(wanted ? 'unavailable' : 'disabled')
      retry()
    } finally {
      inFlight = false
    }
  }

  function refresh() {
    clearTimeout(timer)
    timer = undefined
    attempts = 0
    if (eligible()) void acquire()
    else {
      notify(wanted ? 'unavailable' : 'disabled')
      void release()
    }
  }

  function hide() { away = true; refresh() }
  function show() { away = false; refresh() }
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('pagehide', hide)
  window.addEventListener('pageshow', show)

  return {
    setWanted(value: boolean) {
      wanted = value
      refresh()
    },
    dispose() {
      disposed = true
      refresh()
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
    },
  }
}

export function useWakeLock(wanted: boolean): WakeStatus {
  const controller = useRef<ReturnType<typeof createWakeLock> | null>(null)
  const [status, setStatus] = useState<WakeStatus>('unavailable')
  useEffect(() => {
    const instance = createWakeLock(setStatus)
    controller.current = instance
    return () => {
      instance.dispose()
      controller.current = null
    }
  }, [])
  useEffect(() => controller.current?.setWanted(wanted), [wanted])
  return wanted && status === 'disabled' ? 'unavailable' : wanted ? status : 'disabled'
}
