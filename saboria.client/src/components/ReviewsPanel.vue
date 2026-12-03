<script setup>
import { computed, ref, watch } from 'vue'
import ReviewForm from './ReviewForm.vue'
import StarRating from './StarRating.vue'
import ReviewThread from './ReviewThread.vue'
import { api } from '../services/api.js'
import { notify } from '../stores/toasts.js'
import { askConfirm } from '../stores/confirm.js'

/**
 * Lista de reseñas de un producto + formulario. Se usa tal cual en el modal
 * (resumen) y en la página de producto (lista completa):
 * - `limit` recorta la lista (modal = 3); en la página no se pasa y se ve todo.
 */
const props = defineProps({
  product: { type: Object, required: true },
  /** Máximo de reseñas que se pintan (0 = todas). */
  limit: { type: Number, default: 0 },
  loginRedirect: { type: String, default: '/login' },
  /** Estrellas preelegidas en el formulario (llegó desde la mesa tras pagar). */
  initialRating: { type: Number, default: 0 },
})

const emit = defineEmits(['summary'])

const loading = ref(false)
const editing = ref(null)
const reviews = ref([])
const summary = ref({ avg: 0, count: 0, dist: null })

// --------------------------------------------- resumen por estrellas + orden
const SORTS = [
  { id: 'recientes', label: 'Recientes' },
  { id: 'mejores', label: 'Mejor valoradas' },
  { id: 'peores', label: 'Más bajas' },
  { id: 'fotos', label: 'Con foto', icon: 'carbon:camera' },
]
const sort = ref('recientes')
const starFilter = ref(0) // 0 = todas

const bars = computed(() => {
  const d = summary.value.dist || {}
  const total = summary.value.count || 0
  return [5, 4, 3, 2, 1].map((n) => ({
    n,
    count: d[n] || 0,
    pct: total ? Math.round(((d[n] || 0) / total) * 100) : 0,
  }))
})
const photoCount = computed(() => reviews.value.filter((r) => r.photoUrl).length)

const sorted = computed(() => {
  let list = [...reviews.value]
  if (starFilter.value) list = list.filter((r) => r.rating === starFilter.value)
  if (sort.value === 'fotos') list = list.filter((r) => r.photoUrl)
  if (sort.value === 'mejores') list.sort((a, b) => b.rating - a.rating || new Date(b.createdAt) - new Date(a.createdAt))
  if (sort.value === 'peores') list.sort((a, b) => a.rating - b.rating || new Date(b.createdAt) - new Date(a.createdAt))
  return list
})
function toggleStar(n) {
  starFilter.value = starFilter.value === n ? 0 : n
}

/** El resumen vive en el padre (cabecera del modal / de la página). */
function publishSummary() {
  emit('summary', { ...summary.value })
}

const visible = computed(() =>
  props.limit > 0 ? reviews.value.slice(0, props.limit) : sorted.value,
)

async function load() {
  if (!props.product?.id) return
  loading.value = true
  try {
    const data = await api.get(`/products/${props.product.id}/reviews`)
    // Todas las reseñas visibles, incluidas las del propio usuario (se
    // marcan con "Tu reseña" y traen editar/borrar). Se permiten varias.
    reviews.value = data.reviews || []
    summary.value = {
      avg: data.summary?.avg || 0,
      count: data.summary?.count || 0,
      dist: data.summary?.dist || null,
    }
    cancelEdit()
    publishSummary()
  } catch (e) {
    notify('error', e.message)
  } finally {
    loading.value = false
  }
}

watch(() => props.product?.id, load, { immediate: true })

async function refresh() {
  await load()
}

/** Tras publicar/editar, el resumen llega fresco: se refleja sin recargar. */
function onSaved({ summary: s }) {
  if (s) summary.value = { avg: s.avg ?? 0, count: s.count ?? 0, dist: s.dist ?? null }
  load()
}

function startEdit(r) {
  editing.value = r
}

function cancelEdit() {
  editing.value = null
}

async function removeReview(r) {
  const ok = await askConfirm('¿Eliminar tu reseña? No se puede deshacer.', {
    title: 'Eliminar reseña',
    confirmLabel: 'Eliminar',
  })
  if (!ok) return
  try {
    await api.delete(`/reviews/${r.id}`)
    notify('ok', 'Reseña eliminada')
    await load()
  } catch (e) {
    notify('error', e.message)
  }
}

defineExpose({ summary, refresh })
</script>

<template>
  <div>
    <div v-if="loading" class="flex items-center justify-center gap-2 py-10 text-ink/45">
      <Icon icon="carbon:renew" :width="18" :height="18" class="animate-spin" />
      Cargando reseñas…
    </div>

    <template v-else>
      <ReviewForm
        :product-id="product.id"
        :editing="editing"
        :login-redirect="loginRedirect"
        :initial-rating="initialRating"
        @saved="onSaved"
        @cancel-edit="cancelEdit"
      />

      <!-- resumen: promedio + barras por estrella (solo en la lista completa) -->
      <div
        v-if="!limit && summary.count"
        class="mt-5 grid gap-5 rounded-2xl border border-ink/8 bg-white p-5 sm:grid-cols-[150px_1fr] sm:items-center"
      >
        <div class="text-center sm:border-r sm:border-ink/8 sm:pr-5">
          <p class="font-display text-5xl font-semibold leading-none text-ink">{{ summary.avg.toFixed(1) }}</p>
          <StarRating :value="summary.avg" :size="16" class="mt-2" />
          <p class="mt-1 text-xs text-ink/50">{{ summary.count }} {{ summary.count === 1 ? 'reseña' : 'reseñas' }}</p>
        </div>
        <ul class="space-y-1.5">
          <li v-for="b in bars" :key="b.n">
            <button
              type="button"
              class="group flex w-full items-center gap-2.5 rounded-lg px-1.5 py-0.5 text-left transition-colors hover:bg-cream"
              :class="starFilter === b.n ? 'bg-brand/10' : ''"
              :aria-pressed="starFilter === b.n"
              :title="`Ver solo las de ${b.n} estrellas`"
              :disabled="!b.count"
              @click="toggleStar(b.n)"
            >
              <span class="flex w-7 shrink-0 items-center gap-0.5 text-xs font-bold text-ink/70">
                {{ b.n }}<Icon icon="carbon:star-filled" :width="11" :height="11" class="text-amber-400" />
              </span>
              <span class="h-2.5 flex-1 overflow-hidden rounded-full bg-ink/8">
                <span class="block h-full rounded-full bg-amber-400 transition-[width] duration-500" :style="{ width: b.pct + '%' }" />
              </span>
              <span class="w-8 shrink-0 text-right text-xs tabular-nums text-ink/50">{{ b.count }}</span>
            </button>
          </li>
        </ul>
      </div>

      <!-- orden / filtros -->
      <div v-if="!limit && reviews.length > 1" class="mt-4 flex flex-wrap items-center gap-2">
        <button
          v-for="o in SORTS"
          :key="o.id"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors"
          :class="sort === o.id ? 'border-ink bg-ink text-cream' : 'border-ink/15 bg-white text-ink/65 hover:border-ink/40'"
          :disabled="o.id === 'fotos' && !photoCount"
          @click="sort = o.id"
        >
          <Icon v-if="o.icon" :icon="o.icon" :width="13" :height="13" />
          {{ o.label }}
          <span v-if="o.id === 'fotos'" class="opacity-60">{{ photoCount }}</span>
        </button>
        <button
          v-if="starFilter"
          type="button"
          class="inline-flex items-center gap-1 rounded-full bg-brand/10 px-3 py-1.5 text-xs font-bold text-brand"
          @click="starFilter = 0"
        >
          Solo {{ starFilter }}★
          <Icon icon="carbon:close" :width="12" :height="12" />
        </button>
      </div>

      <section class="mt-5" aria-label="Reseñas">
        <div v-if="!reviews.length" class="py-6 text-center">
          <p class="text-sm text-ink/55">
            Todavía no hay reseñas. ¡Sé el primero en opinar!
          </p>
        </div>
        <p v-else-if="!visible.length" class="py-6 text-center text-sm text-ink/55">
          Ninguna reseña coincide con ese filtro.
        </p>
        <ul v-else class="space-y-3">
          <ReviewThread
            v-for="r in visible"
            :key="r.id"
            :review="r"
            :login-redirect="loginRedirect"
            @edit="startEdit"
            @remove="removeReview"
            @changed="refresh"
          />
        </ul>
      </section>
    </template>
  </div>
</template>