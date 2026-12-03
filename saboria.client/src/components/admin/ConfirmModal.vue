<script setup>
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { confirmState, settleConfirm } from '../../stores/confirm.js'

// Esc = cancelar, Enter = confirmar (aunque el foco no esté dentro del modal)
function onKey(e) {
  if (!confirmState.value.open) return
  if (e.key === 'Escape') settleConfirm(false)
  else if (e.key === 'Enter') {
    e.preventDefault()
    settleConfirm(true)
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  lockScroll(false)
})

// Mientras el modal está abierto la página no se desplaza y se quita la barra
// de scroll (se compensa su ancho para que nada salte); así el fondo oscuro
// cubre toda la ventana sin franjas blancas en los bordes.
function lockScroll(on) {
  const html = document.documentElement
  if (on) {
    const bar = window.innerWidth - html.clientWidth
    html.style.overflow = 'hidden'
    if (bar > 0) document.body.style.paddingRight = `${bar}px`
  } else {
    html.style.overflow = ''
    document.body.style.paddingRight = ''
  }
}
watch(() => confirmState.value.open, lockScroll)
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="confirmState.open"
        class="fixed inset-0 z-[70] flex h-[100dvh] w-screen items-center justify-center p-5"
        role="dialog"
        aria-modal="true"
        :aria-label="confirmState.title"
      >
        <!-- fondo oscuro sólido (sin backdrop-blur: el blur se desvanece en
             los bordes de la ventana y deja franjas claras) -->
        <div
          class="fixed inset-0 bg-[rgba(24,16,14,0.62)]"
          @click="settleConfirm(false)"
        />
        <div
          class="modal-card relative w-full max-w-sm rounded-3xl border border-ink/10 bg-white p-6 shadow-[0_40px_90px_-30px_rgba(0,0,0,0.6)]"
        >
          <div class="flex items-start gap-3">
            <span
              class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
              :class="confirmState.danger ? 'bg-red-100 text-red-600' : 'bg-brand/12 text-brand'"
            >
              <Icon
                :icon="confirmState.icon || (confirmState.danger ? 'carbon:warning-alt' : 'carbon:information')"
                :width="22"
                :height="22"
              />
            </span>
            <div>
              <h2 class="font-display text-lg font-semibold text-ink">
                {{ confirmState.title }}
              </h2>
              <p class="mt-1 text-sm leading-relaxed text-ink/60">
                {{ confirmState.message }}
              </p>
            </div>
          </div>
          <div class="mt-6 flex justify-end gap-2.5">
            <button
              type="button"
              class="rounded-full border border-ink/15 px-5 py-2.5 text-sm font-semibold text-ink/60 transition-colors hover:bg-cream hover:text-ink"
              @click="settleConfirm(false)"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="rounded-full px-5 py-2.5 text-sm font-bold text-white transition-all"
              :class="
                confirmState.danger
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-ink hover:bg-brand'
              "
              autofocus
              @click="settleConfirm(true)"
            >
              {{ confirmState.confirmLabel }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.22s ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-active .modal-card {
  transition: transform 0.25s cubic-bezier(0.2, 0.9, 0.3, 1.25);
}
.modal-enter-from .modal-card {
  transform: translateY(12px) scale(0.96);
}
</style>
