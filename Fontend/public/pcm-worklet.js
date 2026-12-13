// AudioWorklet : capture micro -> PCM16 LE mono rééchantillonné (16 kHz par défaut),
// envoyé au thread principal par trames fixes (~40 ms).
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()
    const o = (options && options.processorOptions) || {}
    this.targetRate = o.targetRate || 16000
    this.ratio = sampleRate / this.targetRate
    this.frameSize = Math.round((this.targetRate * (o.frameMs || 40)) / 1000)
    this.frame = new Int16Array(this.frameSize)
    this.filled = 0
    this.pos = 0 // position de lecture fractionnaire dans le bloc courant (-1 = dernier échantillon du bloc précédent)
    this.last = 0
    // Passe-bas à un pôle avant décimation pour limiter le repliement.
    const fc = Math.min(this.targetRate * 0.45, sampleRate / 2)
    this.alpha = this.ratio > 1 ? 1 - Math.exp((-2 * Math.PI * fc) / sampleRate) : 1
    this.lp = 0
  }

  push(sample) {
    const s = Math.max(-1, Math.min(1, sample))
    this.frame[this.filled++] = s < 0 ? s * 0x8000 : s * 0x7fff
    if (this.filled === this.frameSize) {
      const out = this.frame
      this.port.postMessage(out.buffer, [out.buffer])
      this.frame = new Int16Array(this.frameSize)
      this.filled = 0
    }
  }

  process(inputs) {
    const input = inputs[0]
    const raw = input && input[0]
    if (!raw || raw.length === 0) return true
    const n = raw.length
    const ch = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      this.lp += this.alpha * (raw[i] - this.lp)
      ch[i] = this.lp
    }
    while (this.pos <= n - 1) {
      const i0 = Math.floor(this.pos)
      const f = this.pos - i0
      const s0 = i0 < 0 ? this.last : ch[i0]
      const s1 = f > 0 ? ch[i0 + 1] : s0
      this.push(s0 + (s1 - s0) * f)
      this.pos += this.ratio
    }
    this.pos -= n
    this.last = ch[n - 1]
    return true
  }
}

registerProcessor('pcm-capture', PcmCaptureProcessor)
