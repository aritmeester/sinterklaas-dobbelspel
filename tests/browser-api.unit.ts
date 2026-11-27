import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { speak } from '../src/media'
import { createWakeLock } from '../src/wakeLock'

class DocumentStub extends EventTarget {
  visibilityState = 'visible'
  visibility(value: string) {
    this.visibilityState = value
    this.dispatchEvent(new Event('visibilitychange'))
  }
}
class Lock extends EventTarget {
  released = false
  release = vi.fn(async () => {
    this.released = true
    this.dispatchEvent(new Event('release'))
  })
}
let documentStub: DocumentStub
let windowStub: EventTarget
beforeEach(() => {
  vi.useFakeTimers()
  documentStub = new DocumentStub()
  windowStub = new EventTarget()
  vi.stubGlobal('document', documentStub)
  vi.stubGlobal('window', windowStub)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('only reports an acquired lock, releases on backgrounding, and reacquires on return', async () => {
  const locks = [new Lock(), new Lock(), new Lock()]
  const request = vi.fn(async () => locks.shift())
  const first = locks[0]
  const second = locks[1]
  const report = vi.fn()
  vi.stubGlobal('navigator', { wakeLock: { request } })
  const controller = createWakeLock(report)
  controller.setWanted(true)
  expect(report).not.toHaveBeenCalledWith('active')
  await vi.advanceTimersByTimeAsync(0)
  expect(report).toHaveBeenLastCalledWith('active')
  expect(request).toHaveBeenCalledTimes(1)
  documentStub.visibility('hidden')
  await vi.advanceTimersByTimeAsync(0)
  expect(first.release).toHaveBeenCalledOnce()
  expect(report).toHaveBeenLastCalledWith('unavailable')
  documentStub.visibility('visible')
  await vi.advanceTimersByTimeAsync(0)
  expect(request).toHaveBeenCalledTimes(2)
  await second.release()
  await vi.advanceTimersByTimeAsync(500)
  expect(request).toHaveBeenCalledTimes(3)
  expect(report).toHaveBeenLastCalledWith('active')
  controller.setWanted(false)
  expect(report).toHaveBeenLastCalledWith('disabled')
  controller.dispose()
  documentStub.visibility('visible')
  await vi.runAllTimersAsync()
  expect(request).toHaveBeenCalledTimes(3)
})

it('drops a late lock after disable without duplicate in-flight requests', async () => {
  const lock = new Lock()
  let resolve!: (lock: Lock) => void
  const request = vi.fn(() => new Promise<Lock>(done => { resolve = done }))
  const report = vi.fn()
  vi.stubGlobal('navigator', { wakeLock: { request } })
  const controller = createWakeLock(report)
  controller.setWanted(true)
  windowStub.dispatchEvent(new Event('pageshow'))
  documentStub.visibility('visible')
  expect(request).toHaveBeenCalledOnce()
  controller.setWanted(false)
  resolve(lock)
  await vi.runAllTimersAsync()
  expect(lock.release).toHaveBeenCalledOnce()
  expect(report).not.toHaveBeenCalledWith('active')
  controller.dispose()
})

it('waits for release before requesting again after a quick disable and enable', async () => {
  const lock = new Lock()
  let endRelease!: () => void
  lock.release.mockImplementationOnce(() => new Promise<void>(done => { endRelease = done }))
  const request = vi.fn(async () => new Lock()).mockResolvedValueOnce(lock)
  vi.stubGlobal('navigator', { wakeLock: { request } })
  const controller = createWakeLock(vi.fn())
  controller.setWanted(true)
  await vi.advanceTimersByTimeAsync(0)
  controller.setWanted(false)
  controller.setWanted(true)
  expect(request).toHaveBeenCalledOnce()
  endRelease()
  await vi.advanceTimersByTimeAsync(0)
  expect(request).toHaveBeenCalledTimes(2)
  controller.dispose()
})

it('bounds retries when the platform refuses wake lock', async () => {
  const request = vi.fn().mockRejectedValue(new Error('Low battery'))
  const report = vi.fn()
  vi.stubGlobal('navigator', { wakeLock: { request } })
  const controller = createWakeLock(report)
  controller.setWanted(true)
  await vi.runAllTimersAsync()
  expect(request).toHaveBeenCalledTimes(4)
  expect(report).not.toHaveBeenCalledWith('active')
  controller.dispose()
})

it('shows unavailable for unsupported devices and disabled when switched off', () => {
  const report = vi.fn()
  vi.stubGlobal('navigator', {})
  const controller = createWakeLock(report)
  controller.setWanted(true)
  expect(report).toHaveBeenLastCalledWith('unavailable')
  controller.setWanted(false)
  expect(report).toHaveBeenLastCalledWith('disabled')
  controller.dispose()
})

it('uses an available local Dutch voice and cancels previous speech', () => {
  const voices = [
    { lang: 'en-GB', localService: true },
    { lang: 'nl-NL', localService: false },
    { lang: 'nl-BE', localService: true },
  ]
  const synth = { cancel: vi.fn(), speak: vi.fn(), getVoices: () => voices }
  const Utterance = class { constructor(readonly text: string) {} }
  vi.stubGlobal('window', { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance })
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
  expect(speak('Gooi de dobbelsteen')).toBe('spoken')
  expect(synth.cancel).toHaveBeenCalledOnce()
  expect(synth.speak).toHaveBeenCalledWith(expect.objectContaining({ lang: 'nl-BE', voice: voices[2], text: 'Gooi de dobbelsteen' }))
  expect(synth.cancel.mock.invocationCallOrder[0]).toBeLessThan(synth.speak.mock.invocationCallOrder[0])
})

it('keeps instructions available without speech support or an offline voice', () => {
  expect(speak('Instructie')).toBe('unavailable')
  const utterance = () => ({})
  const synth = { cancel: vi.fn(), speak: vi.fn(), getVoices: () => [{ lang: 'nl-NL', localService: false }] }
  vi.stubGlobal('window', { speechSynthesis: synth, SpeechSynthesisUtterance: utterance })
  vi.stubGlobal('navigator', { onLine: false })
  expect(speak('Instructie')).toBe('unavailable')
  expect(synth.speak).not.toHaveBeenCalled()
})
