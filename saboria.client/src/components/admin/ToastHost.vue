<script setup>
/** Pila de avisos: clic en el aviso o en la X lo cierra; con el cursor encima se pausa. */
import { toasts, dismiss, pause, resume, TOAST_STYLE } from '../../stores/toasts.js'

const styleOf = (t) => TOAST_STYLE[t.type] || TOAST_STYLE.info
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-3 top-3 z-[90] flex flex-col items-end gap-2.5 sm:inset-x-auto sm:right-5 sm:top-5"
    role="status"
    aria-live="polite"
  >
    <TransitionGroup name="toast">
      <div
        v-for="t in toasts"
        :key="t.id"
        class="toast pointer-events-auto relative flex w-full cursor-pointer items-start gap-3 overflow-hidden rounded-2xl border border-ink/10 bg-white/95 py-3 pl-3 pr-2 text-ink shadow-[0_18px_44px_-18px_rgba(36,26,23,0.45)] backdrop-blur sm:w-[360px]"
        :title="'Clic para cerrar'"
        @click="dismiss(t.id)"
        @mouseenter="pause(t.id)"
        @mouseleave="resume(t.id)"
      >
        <!-- franja de color -->
        <span class="absolute inset-y-0 left-0 w-1" :style="{ background: styleOf(t).color }" />

        <span
          class="ml-1 grid h-8 w-8 shrink-0 place-items-center rounded-full"
          :style="{ background: styleOf(t).soft, color: styleOf(t).color }"
        >
          <Icon :icon="styleOf(t).icon" :width="17" :height="17" />
        </span>

        <div class="min-w-0 flex-1 pt-0.5">
          <p class="text-[13px] font-bold leading-tight">{{ styleOf(t).title }}</p>
          <p class="mt-0.5 break-words text-[13px] leading-snug text-ink/70">{{ t.text }}</p>
        </div>

        <button
          type="button"
          class="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink/40 transition hover:bg-ink/5 hover:text-ink"
          aria-label="Cerrar aviso"
          @click.stop="dismiss(t.id)"
        >
          <Icon icon="carbon:close" :width="16" :height="16" />
        </button>

        <!-- barra de tiempo restante (se pausa con el cursor encima) -->
        <span
          :key="t.round"
          class="bar absolute bottom-0 left-0 h-[3px] w-full origin-left"
          :style="{
            background: styleOf(t).color,
            animationDuration: `${t.duration}ms`,
            animationPlayState: t.paused ? 'paused' : 'running',
          }"
        />
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.bar {
  opacity: 0.55;
  animation-name: shrink;
  animation-timing-function: linear;
  animation-fill-mode: forwards;
}
@keyframes shrink {
  from {
    transform: scaleX(1);
  }
  to {
    transform: scaleX(0);
  }
}
.toast {
  transition: transform 0.15s ease;
}
.toast:hover {
  transform: translateY(-1px);
}
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 0.28s ease,
    transform 0.28s cubic-bezier(0.2, 0.9, 0.3, 1.2);
}
.toast-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}
.toast-enter-from {
  opacity: 0;
  transform: translateY(-10px) scale(0.96);
}
.toast-leave-to {
  opacity: 0;
  transform: translateX(32px);
}
.toast-move {
  transition: transform 0.25s ease;
}
</style>
