<script setup>
/**
 * Apertura del día: qué hay y qué no ("Agotado"). Cualquiera del personal
 * puede marcarlo, también durante el día. Incluye la foto de la vitrina.
 */
import { computed, onMounted, ref } from 'vue'
import { api } from '../../services/api.js'
import { notify } from '../../stores/toasts.js'
import { askConfirm, confirmAction } from '../../stores/confirm.js'
import { loadCatalog, resolveImage, siteTexts } from '../../data/products.js'
import { money } from '../../utils/floor.js'

const rows = ref([])
const query = ref('')
const busyId = ref(null)

async function load() {
  try {
    rows.value = await api.get('/staff/products')
  } catch (e) {
    notify('error', e.message)
  }
}
onMounted(load)

const groups = computed(() => {
  const q = query.value.trim().toLowerCase()
  const map = new Map()
  for (const p of rows.value) {
    if (q && !p.name.toLowerCase().includes(q)) continue
    const k = p.category?.name || 'Sin categoría'
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(p)
  }
  return [...map.entries()]
})
const soldOut = computed(() => rows.value.filter((p) => !p.isAvailable).length)

async function toggle(p) {
  const ok = p.isAvailable
    ? await confirmAction(`¿Marcar "${p.name}" como agotado por hoy? Los clientes no podrán pedirlo.`, 'Marcar agotado', 'Agotado', 'carbon:error-outline')
    : await confirmAction(`¿Volver a ofrecer "${p.name}"?`, 'Marcar disponible', 'Disponible', 'carbon:checkmark-outline')
  if (!ok) return
  busyId.value = p.id
  try {
    const r = await api.put(`/staff/products/${p.id}/availability`, { isAvailable: !p.isAvailable })
    p.isAvailable = r.isAvailable
    notify('ok', `${p.name}: ${p.isAvailable ? 'disponible' : 'agotado'}`)
    loadCatalog()
  } catch (e) {
    notify('error', e.message)
  } finally {
    busyId.value = null
  }
}

async function resetAll() {
  const ok = await askConfirm('¿Marcar todo el menú como disponible para empezar el día?', {
    title: 'Abrir el día',
    confirmLabel: 'Todo disponible',
    danger: false,
    icon: 'carbon:sun',
  })
  if (!ok) return
  try {
    await api.post('/staff/products/reset-availability', {})
    await load()
    loadCatalog()
    notify('ok', 'Todo el menú está disponible')
  } catch (e) {
    notify('error', e.message)
  }
}

// ------------------------------------------------------------ vitrina
const showNote = ref('')
const uploading = ref(false)
onMounted(() => {
  showNote.value = siteTexts.showcaseNote || ''
})
async function uploadShowcase(e) {
  const file = e.target.files?.[0]
  if (!file) return
  if (!(await confirmAction('¿Publicar esta foto como la vitrina de hoy? La verán los clientes en el sitio.', 'Publicar vitrina', 'Publicar', 'carbon:camera'))) {
    e.target.value = ''
    return
  }
  uploading.value = true
  try {
    const fd = new FormData()
    fd.append('file', file)
    const { url } = await api.post('/staff/upload/image', fd)
    await api.put('/staff/showcase', { imageUrl: url, note: showNote.value })
    await loadCatalog()
    notify('ok', 'Foto de la vitrina publicada')
  } catch (err) {
    notify('error', err.message)
  } finally {
    uploading.value = false
    e.target.value = ''
  }
}
async function saveNote() {
  if (!(await confirmAction('¿Guardar la nota de la vitrina?', 'Guardar nota', 'Guardar', 'carbon:save'))) return
  try {
    await api.put('/staff/showcase', { note: showNote.value })
    await loadCatalog()
    notify('ok', 'Nota guardada')
  } catch (err) {
    notify('error', err.message)
  }
}
async function removeShowcase() {
  if (!(await askConfirm('¿Quitar la foto de la vitrina del sitio?', { title: 'Quitar vitrina', confirmLabel: 'Quitar' }))) return
  try {
    await api.put('/staff/showcase', { imageUrl: null })
    await loadCatalog()
    notify('ok', 'Vitrina quitada')
  } catch (err) {
    notify('error', err.message)
  }
}
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-[1fr_340px]">
    <section>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="font-display text-2xl font-semibold">Disponible hoy</h1>
          <p class="text-xs text-ink/50">{{ soldOut }} agotado(s). Los clientes los ven marcados y no los pueden pedir.</p>
        </div>
        <button type="button" class="btn-raise inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-bold text-cream" @click="resetAll">
          <Icon icon="carbon:sun" :width="16" :height="16" />
          Abrir el día: todo disponible
        </button>
      </div>
      <input
        v-model="query"
        type="search"
        placeholder="Buscar producto…"
        class="mt-4 w-full rounded-full border border-ink/15 bg-white px-4 py-2.5 text-sm"
      />
      <div v-for="[cat, list] in groups" :key="cat" class="mt-5">
        <h2 class="text-xs font-bold uppercase tracking-wider text-ink/50">{{ cat }}</h2>
        <ul class="mt-2 grid gap-2 sm:grid-cols-2">
          <li
            v-for="p in list"
            :key="p.id"
            class="flex items-center gap-3 rounded-2xl border bg-white p-3"
            :class="p.isAvailable ? 'border-ink/8' : 'border-red-200 bg-red-50/50'"
          >
            <img v-if="resolveImage(p.imageUrl)" :src="resolveImage(p.imageUrl)" alt="" class="h-11 w-11 object-contain" :class="p.isAvailable ? '' : 'grayscale'" />
            <span v-else class="text-2xl">{{ p.emoji }}</span>
            <div class="min-w-0 flex-1">
              <p class="truncate font-semibold">{{ p.name }}</p>
              <p class="text-xs text-ink/50">{{ money(p.price) }} · {{ p.station }}</p>
            </div>
            <!-- interruptor: se ve como algo que se acciona, no como una etiqueta -->
            <button
              type="button"
              role="switch"
              :aria-checked="p.isAvailable"
              :aria-label="`${p.name}: ${p.isAvailable ? 'disponible, toca para marcar agotado' : 'agotado, toca para volver a ofrecer'}`"
              class="group flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs font-bold shadow-[0_2px_0_rgba(36,26,23,.08)]"
              :class="p.isAvailable ? 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50' : 'border-red-300 bg-white text-red-700 hover:bg-red-50'"
              :disabled="busyId === p.id"
              @click="toggle(p)"
            >
              <span
                class="relative h-6 w-11 rounded-full transition-colors"
                :class="p.isAvailable ? 'bg-emerald-500' : 'bg-red-500'"
              >
                <span
                  class="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
                  :class="p.isAvailable ? 'left-[22px]' : 'left-0.5'"
                />
              </span>
              {{ p.isAvailable ? 'Hay' : 'Agotado' }}
            </button>
          </li>
        </ul>
      </div>
    </section>

    <aside class="rounded-3xl border border-ink/10 bg-white p-5">
      <h2 class="font-display text-lg font-semibold">Vitrina del día</h2>
      <p class="text-xs text-ink/55">Una foto de lo que hay hoy en la vitrina o la nevera. Aparece en el sitio y en el plano.</p>
      <img v-if="siteTexts.showcaseImageUrl" :src="siteTexts.showcaseImageUrl" alt="Vitrina" class="mt-3 w-full rounded-2xl object-cover" />
      <label class="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-full bg-brand px-4 py-2.5 text-sm font-bold text-white">
        <Icon icon="carbon:camera" :width="16" :height="16" />
        {{ uploading ? 'Subiendo…' : siteTexts.showcaseImageUrl ? 'Cambiar foto' : 'Tomar / subir foto' }}
        <input type="file" accept="image/*" capture="environment" class="hidden" :disabled="uploading" @change="uploadShowcase" />
      </label>
      <textarea
        v-model="showNote"
        maxlength="160"
        rows="2"
        placeholder="Ej. Hoy: tres leches de coco y cheesecake de chinola"
        class="mt-3 w-full rounded-xl border border-ink/15 px-3 py-2 text-sm"
      />
      <div class="mt-2 flex gap-2">
        <button type="button" class="flex-1 rounded-full border border-ink/15 py-2 text-xs font-bold" @click="saveNote">Guardar nota</button>
        <button v-if="siteTexts.showcaseImageUrl" type="button" class="rounded-full border border-red-200 px-3 py-2 text-xs font-bold text-red-700" @click="removeShowcase">
          Quitar
        </button>
      </div>
    </aside>
  </div>
</template>
