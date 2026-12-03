import { ref } from 'vue'

/**
 * Confirmación en modal (fondo con blur) en lugar del alert() del
 * navegador. Uso: `if (await askConfirm('¿Eliminar X?')) { ... }`
 */
export const confirmState = ref({
  open: false,
  title: 'Confirmar',
  message: '',
  confirmLabel: 'Confirmar',
  danger: true,
  icon: '',
})

let resolver = null

export function askConfirm(
  message,
  { title = 'Confirmar', confirmLabel = 'Confirmar', danger = true, icon = '' } = {},
) {
  // si ya había una pregunta abierta, se responde "no" antes de abrir la nueva
  if (confirmState.value.open) settleConfirm(false)
  confirmState.value = { open: true, title, message, confirmLabel, danger, icon }
  return new Promise((resolve) => {
    resolver = resolve
  })
}

export function settleConfirm(ok) {
  if (!confirmState.value.open) return
  confirmState.value.open = false
  const r = resolver
  resolver = null
  r?.(ok)
}

/** Atajo para acciones normales (no destructivas): botón oscuro e ícono propio. */
export const confirmAction = (message, title, confirmLabel, icon = 'carbon:checkmark-outline') =>
  askConfirm(message, { title, confirmLabel, danger: false, icon })
