<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import StarRating from './StarRating.vue'
import { api } from '../services/api.js'
import { notify } from '../stores/toasts.js'
import { useAuth } from '../stores/auth.js'
import { askConfirm } from '../stores/confirm.js'
import { formatDate, nameInitial } from '../utils/format.js'
import { siteTexts } from '../data/products.js'

/**
 * Una reseña con sus respuestas recogidas: la lista sale cerrada y se
 * despliega al pulsar. Emite `edit`, `remove` y `changed` (tras responder,
 * editar o borrar) para que la vista padre recargue la lista.
 */
const props = defineProps({
  review: { type: Object, required: true },
  loginRedirect: { type: String, default: '/login' },
})

const emit = defineEmits(['edit', 'remove', 'changed'])

const router = useRouter()
const { isAuthenticated, user } = useAuth()

const showReplies = ref(false)
const replying = ref(false)
const replyText = ref('')
const replyBusy = ref(false)

/** Las respuestas del local van siempre a la vista y destacadas; las demás, plegadas. */
const staffReplies = computed(() => (props.review.replies || []).filter((r) => r.user?.isStaff))
const otherReplies = computed(() => (props.review.replies || []).filter((r) => !r.user?.isStaff))
const businessName = computed(() => siteTexts.businessName || 'el local')
const zoom = ref(false)

const isMine = () => !!user.value && props.review.user?.id === user.value.id

function toggleReplies() {
  showReplies.value = !showReplies.value
}

function toggleReply() {
  if (!isAuthenticated.value) {
    router.push({
      path: props.loginRedirect,
      query: { redirect: router.currentRoute.value.fullPath },
    })
    return
  }
  replying.value = !replying.value
  replyText.value = ''
}

async function sendReply() {
  const text = replyText.value.trim()
  if (!text || replyBusy.value) return
  replyBusy.value = true
  try {
    await api.post(`/reviews/${props.review.id}/replies`, { comment: text })
    replying.value = false
    replyText.value = ''
    showReplies.value = true
    notify('ok', 'Respuesta publicada')
    emit('changed')
  } catch (e) {
    notify('error', e.message)
  } finally {
    replyBusy.value = false
  }
}

async function deleteReply(rep) {
  const ok = await askConfirm('¿Eliminar tu respuesta? No se puede deshacer.', {
    title: 'Eliminar respuesta',
    confirmLabel: 'Eliminar',
  })
  if (!ok) return
  try {
    await api.delete(`/reviews/${rep.id}`)
    notify('ok', 'Respuesta eliminada')
    emit('changed')
  } catch (e) {
    notify('error', e.message)
  }
}
</script>

<template>
  <li class="rounded-2xl border border-ink/8 bg-white p-4">
    <div class="flex items-start justify-between gap-2">
      <span class="flex min-w-0 items-center gap-2">
        <span
          class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand/15 text-[11px] font-bold text-brand"
        >
          {{ nameInitial(review.user) }}
        </span>
        <span class="truncate text-sm font-semibold text-ink">
          {{ review.user?.fullName || 'Cliente' }}
        </span>
        <span
          v-if="isMine()"
          class="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-brand"
        >
          Tu reseña
        </span>
        <span
          v-if="review.verified"
          class="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-emerald-700"
          title="Pidió este producto en el local"
        >
          <Icon icon="carbon:checkmark-filled" :width="11" :height="11" />
          Pidió aquí
        </span>
      </span>
      <span class="flex shrink-0 items-center gap-1">
        <span class="mr-1 text-xs text-ink/40">{{ formatDate(review.createdAt) }}</span>
        <template v-if="isMine()">
          <button
            type="button"
            class="grid h-7 w-7 place-items-center rounded-lg text-ink/45 transition-colors hover:bg-cream hover:text-ink"
            aria-label="Editar reseña"
            title="Editar"
            @click="emit('edit', review)"
          >
            <Icon icon="carbon:edit" :width="14" :height="14" />
          </button>
          <button
            type="button"
            class="grid h-7 w-7 place-items-center rounded-lg text-ink/45 transition-colors hover:bg-cream hover:text-red-600"
            aria-label="Eliminar reseña"
            title="Eliminar"
            @click="emit('remove', review)"
          >
            <Icon icon="carbon:trash-can" :width="14" :height="14" />
          </button>
        </template>
      </span>
    </div>

    <div class="mt-1.5 flex items-center gap-2">
      <StarRating :value="review.rating" :size="14" />
    </div>

    <p v-if="review.comment" class="mt-2 text-sm leading-relaxed text-ink/70">
      {{ review.comment }}
    </p>

    <button
      v-if="review.photoUrl"
      type="button"
      class="mt-3 block overflow-hidden rounded-xl ring-1 ring-ink/10 transition hover:ring-brand"
      aria-label="Ver foto en grande"
      @click="zoom = true"
    >
      <img :src="review.photoUrl" alt="Foto del cliente" loading="lazy" class="h-32 w-32 object-cover sm:h-40 sm:w-40" />
    </button>
    <Teleport to="body">
      <div
        v-if="zoom"
        class="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(24,16,14,0.85)] p-5"
        role="dialog"
        aria-label="Foto de la reseña"
        @click="zoom = false"
      >
        <img :src="review.photoUrl" alt="Foto del cliente" class="max-h-[85vh] max-w-full rounded-2xl object-contain shadow-2xl" />
        <button
          type="button"
          class="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white text-ink"
          aria-label="Cerrar foto"
        >
          <Icon icon="carbon:close" :width="20" :height="20" />
        </button>
      </div>
    </Teleport>

    <!-- respuesta del local: siempre visible y destacada -->
    <div
      v-for="rep in staffReplies"
      :key="rep.id"
      class="mt-3 rounded-2xl border-l-4 border-brand bg-brand/8 px-3.5 py-2.5"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="inline-flex items-center gap-1.5 text-xs font-bold text-brand">
          <Icon icon="carbon:store" :width="14" :height="14" />
          Respuesta de {{ businessName }}
        </span>
        <span class="flex items-center gap-1">
          <span class="text-[10px] text-ink/40">{{ formatDate(rep.createdAt) }}</span>
          <button
            v-if="user && rep.user?.id === user.id"
            type="button"
            class="grid h-6 w-6 place-items-center rounded-lg text-ink/35 transition-colors hover:bg-white hover:text-red-600"
            aria-label="Eliminar respuesta"
            title="Eliminar"
            @click="deleteReply(rep)"
          >
            <Icon icon="carbon:trash-can" :width="12" :height="12" />
          </button>
        </span>
      </div>
      <p class="mt-1 break-words text-sm leading-relaxed text-ink/80">{{ rep.comment }}</p>
    </div>

    <!-- respuestas: plegadas por defecto (estilo mensaje, un solo nivel) -->
    <button
      v-if="otherReplies.length"
      type="button"
      class="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-ink/45 transition-colors hover:text-brand mr-2"
      :aria-expanded="showReplies"
      @click="toggleReplies"
    >
      <Icon
        :icon="showReplies ? 'carbon:chevron-up' : 'carbon:chevron-down'"
        :width="14"
        :height="14"
      />
      {{ otherReplies.length }}
      {{ otherReplies.length === 1 ? 'respuesta' : 'respuestas' }}
    </button>

    <ul v-if="otherReplies.length && showReplies" class="mt-3 space-y-2 border-t border-ink/8 pt-3">
      <li v-for="rep in otherReplies" :key="rep.id" class="flex items-start gap-2">
        <span
          class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand/15 text-[11px] font-bold text-brand"
        >
          {{ nameInitial(rep.user) }}
        </span>
        <div class="min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-cream/80 px-3 py-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-bold text-ink">{{ rep.user?.fullName || 'Cliente' }}</span>
            <span class="text-[10px] text-ink/40">{{ formatDate(rep.createdAt) }}</span>
          </div>
          <p class="mt-0.5 break-words text-sm leading-relaxed text-ink/75">{{ rep.comment }}</p>
        </div>
        <button
          v-if="user && rep.user?.id === user.id"
          type="button"
          class="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-ink/35 transition-colors hover:bg-white hover:text-red-600"
          aria-label="Eliminar respuesta"
          title="Eliminar"
          @click="deleteReply(rep)"
        >
          <Icon icon="carbon:trash-can" :width="13" :height="13" />
        </button>
      </li>
    </ul>

    <button
      type="button"
      class="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-ink/45 transition-colors hover:text-brand"
      @click="toggleReply"
    >
      <Icon icon="carbon:reply" :width="14" :height="14" />
      Responder
    </button>

    <div v-if="replying" class="mt-2.5 rounded-xl border border-ink/10 bg-white p-2.5">
      <textarea
        v-model="replyText"
        rows="2"
        maxlength="1000"
        placeholder="Escribe una respuesta…"
        class="w-full resize-none rounded-lg border border-ink/15 px-3 py-2 text-sm outline-none transition-colors focus:border-brand"
      />
      <div class="mt-2 flex items-center justify-between gap-3">
        <span class="text-[11px] text-ink/40">{{ replyText.length }}/1000</span>
        <div class="flex gap-2">
          <button
            type="button"
            class="rounded-full border border-ink/15 px-3.5 py-1.5 text-xs font-semibold text-ink/60 transition-colors hover:text-ink"
            @click="replying = false"
          >
            Cancelar
          </button>
          <button
            type="button"
            :disabled="replyBusy || !replyText.trim()"
            class="btn-raise inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-1.5 text-xs font-bold text-cream transition-colors hover:bg-brand disabled:opacity-50"
            @click="sendReply"
          >
            <Icon
              :icon="replyBusy ? 'carbon:renew' : 'carbon:send'"
              :width="13"
              :height="13"
              :class="replyBusy ? 'animate-spin' : ''"
            />
            {{ replyBusy ? 'Enviando…' : 'Enviar' }}
          </button>
        </div>
      </div>
    </div>
  </li>
</template>