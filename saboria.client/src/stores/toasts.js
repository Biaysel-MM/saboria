import { ref } from 'vue'

/**
 * Avisos globales (éxito / error / aviso / info), mostrados por ToastHost en App.vue.
 * Se cierran solos, al hacer clic o con la X; el tiempo se pausa con el cursor encima.
 */
export const toasts = ref([])
let seq = 0

const DURATION = { ok: 3800, warn: 5000, error: 6000, info: 4000 }

export function dismiss(id) {
  const t = toasts.value.find((x) => x.id === id)
  if (t) clearTimeout(t.timer)
  toasts.value = toasts.value.filter((x) => x.id !== id)
}

function arm(t, ms) {
  clearTimeout(t.timer)
  t.left = ms
  t.startedAt = Date.now()
  t.timer = setTimeout(() => dismiss(t.id), ms)
}

/** Pausa el cierre automático (cursor encima). */
export function pause(id) {
  const t = toasts.value.find((x) => x.id === id)
  if (!t || t.paused) return
  clearTimeout(t.timer)
  t.left = Math.max(800, t.left - (Date.now() - t.startedAt))
  t.paused = true
}
export function resume(id) {
  const t = toasts.value.find((x) => x.id === id)
  if (!t || !t.paused) return
  t.paused = false
  arm(t, t.left)
}

export function notify(type, text) {
  // Si el mismo mensaje ya está visible solo refresca su temporizador:
  // evita apilar copias idénticas cuando algo reintenta en bucle.
  const existing = toasts.value.find((t) => t.type === type && t.text === text)
  if (existing) {
    existing.round = (existing.round || 0) + 1 // reinicia la barra de tiempo
    arm(existing, existing.duration)
    return
  }
  const t = { id: ++seq, type, text, duration: DURATION[type] || 4000, paused: false, round: 0 }
  toasts.value.push(t)
  arm(toasts.value[toasts.value.length - 1], t.duration)
  // como mucho 4 a la vez
  while (toasts.value.length > 4) dismiss(toasts.value[0].id)
}

export const TOAST_STYLE = {
  ok: { title: 'Listo', icon: 'carbon:checkmark', color: '#16a34a', soft: '#dcfce7' },
  error: { title: 'Algo salió mal', icon: 'carbon:close', color: '#dc2626', soft: '#fee2e2' },
  warn: { title: 'Atención', icon: 'carbon:warning-alt', color: '#d97706', soft: '#fef3c7' },
  info: { title: 'Aviso', icon: 'carbon:information', color: '#2563eb', soft: '#dbeafe' },
}
