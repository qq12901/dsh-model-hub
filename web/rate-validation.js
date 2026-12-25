/* Browser-safe rate draft validation. Keep this module inside /assets so the
 * console module graph never imports a filesystem-only plugin source file. */
const MODEL_ID = /^c[a-f0-9]{12}\/[\w.][\w./:@+~-]{0,159}$/

function check(value) {
  if (!value) throw new Error('request')
}

export function validateRateDraft(value, updatedAt = Date.now()) {
  check(value && typeof value === 'object' && !Array.isArray(value))
  const amount = raw => {
    check(typeof raw === 'string' && raw.trim() !== '' && /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim()))
    const number = Number(raw.trim())
    check(Number.isFinite(number) && number >= 0 && number <= 1e9)
    return number
  }
  check(typeof value.model === 'string' && MODEL_ID.test(value.model))
  check(typeof value.currency === 'string' && /^[A-Z]{3}$/.test(value.currency.trim()))
  check(Number.isSafeInteger(updatedAt) && updatedAt >= 0)
  return {
    model: value.model,
    inputPerMillion: amount(value.inputPerMillion),
    outputPerMillion: amount(value.outputPerMillion),
    currency: value.currency.trim(),
    updatedAt,
  }
}
