type SpokenResult = 'spoken' | 'unavailable'

export function speak(text: string, onUnavailable?: () => void): SpokenResult {
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window) || !window.speechSynthesis) return 'unavailable'
  try {
    const synth = window.speechSynthesis
    const voices = synth.getVoices()
    const dutch = voices.filter(voice => /^nl(?:[-_]|$)/i.test(voice.lang))
    const voice = dutch.find(item => item.localService) ?? (navigator.onLine ? dutch[0] : undefined)
    synth.cancel()
    // Some engines expose voices asynchronously but can already choose by language.
    if (!voice && voices.length > 0) return 'unavailable'
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = voice?.lang ?? 'nl-NL'
    if (voice) utterance.voice = voice
    utterance.onerror = event => {
      if (event.error !== 'canceled' && event.error !== 'interrupted') onUnavailable?.()
    }
    synth.speak(utterance)
    return 'spoken'
  } catch {
    return 'unavailable'
  }
}

export function stopSpeech() {
  window.speechSynthesis?.cancel()
}

let audio: AudioContext | undefined
const notes = { roll: [220, 290, 390], round: [392, 494, 588], finale: [392, 494, 588, 784] }

export function playSound(kind: keyof typeof notes) {
  try {
    audio ??= new AudioContext()
    const context = audio
    void context.resume().then(() => {
      const start = context.currentTime + 0.01
      notes[kind].forEach((frequency, index) => {
        const when = start + index * 0.075
        const oscillator = context.createOscillator()
        const volume = context.createGain()
        oscillator.type = 'sine'
        oscillator.frequency.value = frequency
        volume.gain.setValueAtTime(0.0001, when)
        volume.gain.exponentialRampToValueAtTime(0.12, when + 0.012)
        volume.gain.exponentialRampToValueAtTime(0.0001, when + 0.17)
        oscillator.connect(volume).connect(context.destination)
        oscillator.start(when)
        oscillator.stop(when + 0.18)
      })
    }).catch(() => {})
  } catch { /* Audio may be disabled by the device or browser. */ }
}
