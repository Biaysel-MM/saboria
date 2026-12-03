import { onBeforeUnmount, onMounted } from 'vue'

/** 1234 → 'RD$1,234' */
export function money(n) {
  return `RD$${Number(n || 0).toLocaleString('es-DO')}`
}

/** Hace hace cuánto: 'hace 3 min' */
export function ago(iso) {
  if (!iso) return ''
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.floor(min / 60)
  return `hace ${h} h ${min % 60} min`
}

export function timeOf(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' })
}

/** Estados del pedido: etiqueta + clases de color (Tailwind). */
export const ORDER_STATUS = {
  pendiente: { label: 'Esperando al mesero', short: 'Pendiente', cls: 'bg-amber-100 text-amber-800' },
  recibido: { label: 'Recibido en cocina', short: 'Recibido', cls: 'bg-sky-100 text-sky-800' },
  preparando: { label: 'En preparación', short: 'Preparando', cls: 'bg-violet-100 text-violet-800' },
  listo: { label: '¡Listo! Ya te lo llevan', short: 'Listo', cls: 'bg-emerald-100 text-emerald-800' },
  entregado: { label: 'Entregado', short: 'Entregado', cls: 'bg-ink/8 text-ink/60' },
  cancelado: { label: 'Cancelado', short: 'Cancelado', cls: 'bg-red-100 text-red-700' },
}

export const PAY_METHODS = [
  { value: 'efectivo', label: 'Efectivo', icon: 'carbon:money' },
  { value: 'tarjeta', label: 'Tarjeta', icon: 'carbon:purchase' },
  { value: 'transferencia', label: 'Transferencia', icon: 'carbon:arrows-horizontal' },
]

export const ROLE_LABELS = {
  cliente: 'Cliente',
  admin: 'Administrador',
  mesero: 'Mesero',
  cocina: 'Cocina / barra',
  caja: 'Caja',
}

export const STAFF_ROLES = ['mesero', 'cocina', 'caja']
export const isStaffRole = (role) => role === 'admin' || STAFF_ROLES.includes(role)

/**
 * Llama `fn` ahora y cada `ms` mientras el componente esté montado. Pausa
 * cuando la pestaña está oculta y refresca al volver.
 */
export function usePolling(fn, ms = 5000) {
  let timer = null
  let running = false
  const tick = async () => {
    if (running || document.hidden) return
    running = true
    try {
      await fn()
    } finally {
      running = false
    }
  }
  const onVisible = () => {
    if (!document.hidden) tick()
  }
  onMounted(() => {
    tick()
    timer = setInterval(tick, ms)
    document.addEventListener('visibilitychange', onVisible)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisible)
  })
  return { refresh: tick }
}

/** Aviso sonoro corto (sin archivos de audio). */
let ctx = null
export function beep(times = 2) {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
    for (let i = 0; i < times; i++) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'sine'
      o.frequency.value = i % 2 ? 660 : 880
      const t = ctx.currentTime + i * 0.22
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
      o.connect(g).connect(ctx.destination)
      o.start(t)
      o.stop(t + 0.2)
    }
    navigator.vibrate?.(200)
  } catch {
    /* sin audio disponible */
  }
}

/** Enlace de WhatsApp con texto (sin número: el usuario elige el contacto). */
export function whatsappLink(text, phone = '') {
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
}

/** Página de inicio según el rol tras iniciar sesión. */
export function homeFor(role) {
  if (role === 'admin') return '/admin/productos'
  if (role === 'mesero') return '/personal/salon'
  if (role === 'cocina') return '/personal/cocina'
  if (role === 'caja') return '/personal/mostrador'
  return '/'
}
