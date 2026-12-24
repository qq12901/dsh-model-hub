import { HubError } from './models.js'

/** FIFO byte budget for one local request family. It performs no I/O. */
export class BodyBudget {
  constructor({ maxQueued = 64, now = Date.now } = {}) {
    this.maxQueued = Math.max(0, Math.min(1024, Number.isSafeInteger(maxQueued) ? maxQueued : 64))
    this.now = now
    this.usedBytes = 0
    this.queue = []
  }

  async acquire(bytes, budgetBytes, signal, waitMs = 5000) {
    if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
    if (!Number.isSafeInteger(bytes) || bytes < 0 || !Number.isSafeInteger(budgetBytes)) throw new HubError('busy', 503)
    if (budgetBytes <= 0) return () => {}
    if (bytes > budgetBytes) throw new HubError('busy', 503)

    const amount = bytes
    let released = false
    const makeRelease = () => () => {
      if (released) return
      released = true
      this.usedBytes = Math.max(0, this.usedBytes - amount)
      this.#drain()
    }
    if (this.queue.length === 0 && this.usedBytes + amount <= budgetBytes) {
      this.usedBytes += amount
      return makeRelease()
    }
    if (this.queue.length >= this.maxQueued || !(Number(waitMs) > 0)) throw new HubError('busy', 503)

    return await new Promise((resolve, reject) => {
      const entry = { amount, budgetBytes, signal, resolve, reject, timer: null, onAbort: null, settled: false }
      const remove = () => {
        const index = this.queue.indexOf(entry)
        if (index >= 0) this.queue.splice(index, 1)
        clearTimeout(entry.timer)
        if (entry.onAbort) signal?.removeEventListener('abort', entry.onAbort)
      }
      const fail = error => {
        if (entry.settled) return
        entry.settled = true
        remove()
        reject(error)
        this.#drain()
      }
      entry.onAbort = () => fail(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      entry.deadline = Date.now() + Math.max(1, Number(waitMs))
      const expire = () => {
        const remaining = entry.deadline - Date.now()
        if (remaining > 0) { entry.timer = setTimeout(expire, Math.min(0x7fffffff, remaining)); return }
        fail(new HubError('busy', 503))
      }
      entry.timer = setTimeout(expire, Math.min(0x7fffffff, Math.max(1, Number(waitMs))))
      signal?.addEventListener('abort', entry.onAbort, { once: true })
      this.queue.push(entry)
    })
  }

  #drain() {
    while (this.queue.length) {
      const entry = this.queue[0]
      if (entry.settled) { this.queue.shift(); continue }
      if (this.usedBytes + entry.amount > entry.budgetBytes) return
      this.queue.shift()
      entry.settled = true
      clearTimeout(entry.timer)
      // Abort that arrived on the same turn as admission must win.
      if (entry.onAbort) {
        const signal = entry.signal
        if (signal?.aborted) {
          if (entry.onAbort) signal.removeEventListener('abort', entry.onAbort)
          entry.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
          continue
        }
        signal?.removeEventListener('abort', entry.onAbort)
      }
      this.usedBytes += entry.amount
      let released = false
      entry.resolve(() => {
        if (released) return
        released = true
        this.usedBytes = Math.max(0, this.usedBytes - entry.amount)
        this.#drain()
      })
    }
  }
}
