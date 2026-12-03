<script setup>
/**
 * Mesas del local: alta/edición, plano 2D (arrastrar para acomodar) y QR
 * imprimible por mesa. El QR lleva un token propio; "Regenerar" invalida el
 * anterior (por si alguien se llevó una foto del QR).
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import QRCode from 'qrcode'
import { api } from '../../services/api.js'
import { notify } from '../../stores/toasts.js'
import { askConfirm, confirmAction } from '../../stores/confirm.js'
import { siteTexts } from '../../data/products.js'
import FloorView from '../../components/FloorView.vue'
import { SIZE_LIMITS, areaOf, areaSummary, fitsOne, overflowOf, setFloorSize, sizeFromSettings } from '../../utils/floorLayout.js'

const tables = ref([])
const waiters = ref([])
const loading = ref(false)
const selectedId = ref(null)
const layoutDirty = ref(false)
const qr = reactive({}) // id → dataURL

const empty = () => ({ id: null, number: null, label: '', seats: 4, shape: 'square', zone: 'Interior', waiterId: null, isActive: true })
const form = ref(empty())

// ------------------------------------------------------ tamaño del local
// Borrador: el plano se ve con estas medidas mientras se ajustan; solo se
// guardan al pulsar "Guardar tamaño".
const size = reactive({ ...defaultsOf(sizeFromSettings(siteTexts)) })
function defaultsOf(s) {
  const out = {}
  for (const k of Object.keys(SIZE_LIMITS)) out[k] = Number(s[k]) || SIZE_LIMITS[k].def
  return out
}
const savedSize = computed(() => defaultsOf(sizeFromSettings(siteTexts)))
const sizeDirty = computed(() => Object.keys(SIZE_LIMITS).some((k) => Math.abs(size[k] - savedSize.value[k]) > 0.01))
// si los ajustes llegan después (carga inicial), el borrador los toma
watch(savedSize, (v, old) => {
  if (!old || !sizeDirty.value) Object.assign(size, v)
})
// el plano se reconstruye un momento después de dejar de mover el control
const viewSize = ref({ ...size })
let sizeTimer = null
watch(
  () => ({ ...size }),
  (v) => {
    clearTimeout(sizeTimer)
    sizeTimer = setTimeout(() => (viewSize.value = v), 250)
  },
)
const SIZE_FIELDS = [
  { k: 'interiorW', label: 'Ancho del salón', icon: 'carbon:arrows-horizontal' },
  { k: 'terraceW', label: 'Ancho de la terraza', icon: 'carbon:arrows-horizontal' },
  { k: 'depth', label: 'Fondo del local', icon: 'carbon:arrows-vertical' },
]
function nudge(k, d) {
  const L = SIZE_LIMITS[k]
  size[k] = Math.round(Math.min(L.max, Math.max(L.min, size[k] + d)) * 10) / 10
}
function resetSize() {
  Object.assign(size, savedSize.value)
}
async function saveSize() {
  const msg = `¿Guardar el tamaño del local? Salón ${size.interiorW} m × ${size.depth} m y terraza ${size.terraceW} m × ${size.depth} m. El plano del mesero y el público se actualizan.`
  if (!(await confirmAction(msg, 'Tamaño del local', 'Guardar tamaño', 'carbon:fit-to-screen'))) return
  try {
    const body = { floorInteriorW: size.interiorW, floorTerraceW: size.terraceW, floorDepth: size.depth }
    await api.put('/admin/settings', body)
    Object.assign(siteTexts, body)
    notify('ok', 'Tamaño del local guardado')
    // si al cambiar el tamaño se acomodaron mesas, falta guardar el plano
    if (layoutDirty.value) notify('info', 'Algunas mesas se reacomodaron: pulsa "Guardar plano" para dejarlas así')
  } catch (e) {
    notify('error', e.message)
  }
}

// --------------------------------------------- capacidad por área
// (se calculan con el tamaño del borrador: el plano también lo usa)
const AREA_NAME = { interior: 'Salón', terraza: 'Terraza' }
const summary = computed(() => {
  setFloorSize(size)
  return areaSummary(tables.value)
})
const overflow = computed(() => {
  setFloorSize(size)
  return overflowOf(tables.value)
})

async function load() {
  loading.value = true
  try {
    const [t, users] = await Promise.all([api.get('/admin/tables'), api.get('/admin/users')])
    tables.value = t
    waiters.value = users.filter((u) => u.role === 'mesero' && u.isActive)
    layoutDirty.value = false
  } catch (e) {
    notify('error', e.message)
  } finally {
    loading.value = false
  }
}
onMounted(load)

const tableUrl = (t) => `${location.origin}/mesa/${t.qrToken}`
watch(
  tables,
  async (list) => {
    for (const t of list) {
      qr[t.id] = await QRCode.toDataURL(tableUrl(t), { width: 360, margin: 1 })
    }
  },
  { deep: true },
)

const selected = computed(() => tables.value.find((t) => t.id === selectedId.value))
function pick(t) {
  selectedId.value = t.id
  form.value = { ...empty(), ...t, label: t.label ?? '' }
}
function newTable() {
  selectedId.value = null
  const next = Math.max(0, ...tables.value.map((t) => t.number)) + 1
  form.value = { ...empty(), number: next }
}

async function save() {
  const f = form.value
  const body = {
    number: Number(f.number),
    label: f.label?.trim() || undefined,
    seats: Number(f.seats),
    shape: f.shape,
    zone: f.zone?.trim() || 'Interior',
    waiterId: f.waiterId || null,
  }
  // límite por área: la mesa (nueva o cambiada) tiene que caber
  const others = tables.value.filter((t) => t.id !== f.id)
  const cand = { ...(f.id ? selected.value : {}), ...body, posX: f.id ? selected.value.posX : 50, posY: f.id ? selected.value.posY : 50 }
  setFloorSize(size)
  const changedFit = !f.id || ['seats', 'shape', 'zone'].some((k) => selected.value?.[k] !== body[k])
  if (changedFit && !fitsOne(others, cand)) {
    const area = AREA_NAME[areaOf(body.zone)]
    notify('error', `No cabe otra mesa así en ${area === 'Salón' ? 'el salón' : 'la terraza'}. Agranda el área en "Tamaño del local", usa una mesa más chica o quita otra.`)
    return
  }
  if (!(await confirmAction(f.id ? `¿Guardar los cambios de la mesa ${body.number}?` : `¿Crear la mesa ${body.number} (${body.seats} personas, ${body.zone})?`, f.id ? 'Guardar mesa' : 'Nueva mesa', f.id ? 'Guardar' : 'Crear mesa', 'carbon:save'))) return
  try {
    if (f.id) {
      await api.put(`/admin/tables/${f.id}`, { ...body, label: f.label?.trim() || null, isActive: f.isActive })
      notify('ok', `Mesa ${body.number} guardada`)
    } else {
      const t = await api.post('/admin/tables', body)
      selectedId.value = t.id
      notify('ok', `Mesa ${body.number} creada`)
    }
    await load()
    if (selected.value) pick(selected.value)
  } catch (e) {
    notify('error', e.message)
  }
}

async function remove() {
  const t = selected.value
  if (!t) return
  const ok = await askConfirm(`¿Eliminar la mesa ${t.number}? Su QR dejará de funcionar.`, {
    title: 'Eliminar mesa',
    confirmLabel: 'Eliminar',
  })
  if (!ok) return
  try {
    await api.delete(`/admin/tables/${t.id}`)
    selectedId.value = null
    form.value = empty()
    await load()
    notify('ok', 'Mesa eliminada')
  } catch (e) {
    notify('error', e.message)
  }
}

async function regenerate() {
  const t = selected.value
  const ok = await askConfirm(`El QR actual de la mesa ${t.number} dejará de funcionar y tendrás que imprimir el nuevo. ¿Seguir?`, {
    title: 'Regenerar QR',
    confirmLabel: 'Regenerar',
  })
  if (!ok) return
  try {
    await api.post(`/admin/tables/${t.id}/regenerate-qr`, {})
    await load()
    notify('ok', 'QR nuevo listo para imprimir')
  } catch (e) {
    notify('error', e.message)
  }
}

// ------------------------------------------------------------- plano
function onMove({ id, posX, posY }) {
  const t = tables.value.find((x) => x.id === id)
  if (!t) return
  t.posX = posX
  t.posY = posY
  layoutDirty.value = true
}
async function saveLayout() {
  if (!(await confirmAction('¿Guardar la nueva distribución? El plano del mesero y el público se actualizan al momento.', 'Guardar plano', 'Guardar plano', 'carbon:save'))) return
  try {
    await api.put('/admin/tables/layout', {
      items: tables.value.map((t) => ({ id: t.id, posX: t.posX, posY: t.posY })),
    })
    layoutDirty.value = false
    notify('ok', 'Plano guardado')
  } catch (e) {
    notify('error', e.message)
  }
}

// --------------------------------------------------------- imprimir
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
function printQrs(list) {
  const name = esc(siteTexts.businessName || 'Saboria')
  const cards = list
    .map(
      (t) => `<div class="card"><p class="b">${name}</p><img src="${qr[t.id]}"/><p class="n">Mesa ${t.number}</p>
      <p class="s">Escanea para ver el menú, pedir y pagar</p></div>`,
    )
    .join('')
  const w = window.open('', '_blank')
  if (!w) return notify('error', 'Permite las ventanas emergentes para imprimir')
  w.document.write(`<!doctype html><html><head><title>QR de mesas</title><style>
    body{font-family:system-ui,sans-serif;margin:0;padding:16px}
    .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
    .card{border:2px dashed #999;border-radius:16px;padding:16px;text-align:center;page-break-inside:avoid}
    .card img{width:220px;height:220px}.b{font-size:20px;font-weight:700;margin:0}
    .n{font-size:28px;font-weight:800;margin:6px 0 0}.s{font-size:12px;color:#555;margin:4px 0 0}
  </style></head><body><div class="grid">${cards}</div></body></html>`)
  w.document.close()
  w.onload = () => w.print()
}
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <span class="grid h-11 w-11 place-items-center rounded-2xl bg-brand/10 text-brand">
          <Icon icon="carbon:table" :width="22" :height="22" />
        </span>
        <div>
          <h2 class="font-display text-xl font-semibold leading-tight">Mesas y QR</h2>
          <p class="text-xs text-ink/50">{{ tables.length }} mesas · arrastra en el plano para acomodarlas</p>
        </div>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="rounded-full border border-ink/15 bg-white px-4 py-2 text-sm font-semibold" :disabled="!tables.length" @click="printQrs(tables.filter((t) => t.isActive))">
          <Icon icon="carbon:printer" :width="15" :height="15" class="mr-1 inline" /> Imprimir todos los QR
        </button>
        <button type="button" class="btn-raise rounded-full bg-ink px-4 py-2 text-sm font-bold text-cream" @click="newTable">
          <Icon icon="carbon:add" :width="15" :height="15" class="mr-1 inline" /> Nueva mesa
        </button>
      </div>
    </div>

    <div class="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
      <section>
        <FloorView
          :tables="tables"
          :size="viewSize"
          editable
          :selected-id="selectedId"
          :status-of="(t) => (t.isActive ? 'libre' : 'inactiva')"
          @select="pick"
          @move="onMove"
        />
        <div class="mt-3 flex items-center justify-between">
          <p class="text-xs text-ink/50">El plano público (/plano) y el del mesero usan estas posiciones.</p>
          <button
            type="button"
            class="rounded-full px-4 py-2 text-sm font-bold"
            :class="layoutDirty ? 'bg-brand text-white' : 'bg-ink/5 text-ink/40'"
            :disabled="!layoutDirty"
            @click="saveLayout"
          >
            Guardar plano
          </button>
        </div>

        <!-- mesas que no caben -->
        <div v-if="overflow.length" class="mt-4 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <Icon icon="carbon:warning-alt-filled" :width="18" :height="18" class="mt-0.5 shrink-0" />
          <p>
            <b>{{ overflow.map((t) => `Mesa ${t.number}`).join(', ') }}</b>
            {{ overflow.length === 1 ? 'no cabe' : 'no caben' }} en su área (en rojo en el plano).
            Agranda el área abajo, cámbiala de zona, usa una mesa más chica o quítala.
          </p>
        </div>

        <!-- capacidad por área -->
        <div class="mt-4 grid gap-3 sm:grid-cols-2">
          <div
            v-for="(a, k) in summary"
            :key="k"
            class="flex items-center gap-3 rounded-2xl border bg-white px-4 py-3"
            :class="a.full ? 'border-amber-300' : 'border-ink/10'"
          >
            <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl" :class="k === 'terraza' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'">
              <Icon :icon="k === 'terraza' ? 'carbon:sun' : 'carbon:home'" :width="19" :height="19" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-bold">{{ AREA_NAME[k] }} <span class="font-normal text-ink/45">· {{ a.m2 }} m²</span></p>
              <p class="text-xs text-ink/55">{{ a.tables }} {{ a.tables === 1 ? 'mesa' : 'mesas' }} · {{ a.seats }} puestos</p>
            </div>
            <span
              class="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold"
              :class="a.full ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'"
            >
              {{ a.full ? 'Lleno' : 'Hay espacio' }}
            </span>
          </div>
        </div>

        <!-- tamaño del local -->
        <div class="mt-4 rounded-3xl border border-ink/10 bg-white p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-display text-lg font-semibold">Tamaño del local</h3>
              <p class="text-xs text-ink/50">Mide tu local en metros. El plano cambia mientras ajustas; nada se guarda hasta que pulses Guardar.</p>
            </div>
            <div class="flex gap-2">
              <button v-if="sizeDirty" type="button" class="rounded-full border border-ink/15 px-4 py-2 text-sm font-semibold text-ink/60" @click="resetSize">Deshacer</button>
              <button
                type="button"
                class="rounded-full px-4 py-2 text-sm font-bold"
                :class="sizeDirty ? 'btn-raise bg-brand text-white' : 'bg-ink/5 text-ink/40'"
                :disabled="!sizeDirty"
                @click="saveSize"
              >
                Guardar tamaño
              </button>
            </div>
          </div>
          <div class="mt-4 grid gap-4 sm:grid-cols-3">
            <div v-for="f in SIZE_FIELDS" :key="f.k">
              <span class="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-ink/45">
                <Icon :icon="f.icon" :width="13" :height="13" /> {{ f.label }}
              </span>
              <div class="mt-1.5 flex items-center gap-1.5">
                <button type="button" class="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-ink/15 bg-white text-ink/70 hover:border-ink/40" :aria-label="`Menos ${f.label}`" @click="nudge(f.k, -0.5)">
                  <Icon icon="carbon:subtract" :width="16" :height="16" />
                </button>
                <label class="relative flex-1">
                  <input
                    v-model.number="size[f.k]"
                    type="number"
                    step="0.1"
                    :min="SIZE_LIMITS[f.k].min"
                    :max="SIZE_LIMITS[f.k].max"
                    class="w-full rounded-xl border border-ink/15 py-2 pl-3 pr-8 text-center font-bold tabular-nums"
                    @change="nudge(f.k, 0)"
                  />
                  <span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink/40">m</span>
                </label>
                <button type="button" class="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-ink/15 bg-white text-ink/70 hover:border-ink/40" :aria-label="`Más ${f.label}`" @click="nudge(f.k, 0.5)">
                  <Icon icon="carbon:add" :width="16" :height="16" />
                </button>
              </div>
              <input
                v-model.number="size[f.k]"
                type="range"
                step="0.5"
                :min="SIZE_LIMITS[f.k].min"
                :max="SIZE_LIMITS[f.k].max"
                class="mt-2 w-full accent-[var(--color-brand)]"
                :aria-label="f.label"
              />
            </div>
          </div>
        </div>
      </section>

      <aside class="rounded-3xl border border-ink/10 bg-white p-5">
        <h3 class="font-display text-lg font-semibold">{{ form.id ? `Mesa ${selected?.number}` : 'Nueva mesa' }}</h3>
        <form class="mt-4 space-y-3 text-sm" @submit.prevent="save">
          <div class="grid grid-cols-2 gap-3">
            <label class="block">
              <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Número</span>
              <input v-model.number="form.number" type="number" min="1" required class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2" />
            </label>
            <label class="block">
              <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Sillas</span>
              <input v-model.number="form.seats" type="number" min="1" max="30" required class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2" />
            </label>
          </div>
          <label class="block">
            <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Nombre (opcional)</span>
            <input v-model="form.label" maxlength="40" placeholder="Ej. Junto a la ventana" class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2" />
          </label>
          <div class="grid grid-cols-2 gap-3">
            <label class="block">
              <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Forma</span>
              <select v-model="form.shape" class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2">
                <option value="round">Redonda</option>
                <option value="square">Cuadrada</option>
                <option value="rect">Rectangular</option>
              </select>
            </label>
            <label class="block">
              <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Zona</span>
              <input v-model="form.zone" maxlength="40" list="zones" class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2" />
              <datalist id="zones"><option v-for="z in [...new Set(tables.map((t) => t.zone))]" :key="z" :value="z" /></datalist>
            </label>
          </div>
          <label class="block">
            <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Mesero asignado</span>
            <select v-model="form.waiterId" class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2">
              <option :value="null">Cualquiera</option>
              <option v-for="w in waiters" :key="w.id" :value="w.id">{{ w.fullName }}</option>
            </select>
          </label>
          <label v-if="form.id" class="inline-flex items-center gap-2">
            <input v-model="form.isActive" type="checkbox" /> Activa (aparece en el plano y acepta pedidos)
          </label>
          <button type="submit" class="btn-raise w-full rounded-full bg-ink py-2.5 font-bold text-cream">Guardar mesa</button>
        </form>

        <div v-if="selected" class="mt-6 border-t border-ink/10 pt-5 text-center">
          <img v-if="qr[selected.id]" :src="qr[selected.id]" alt="QR de la mesa" class="mx-auto w-44" />
          <a :href="tableUrl(selected)" target="_blank" class="mt-1 block break-all text-[11px] text-brand">{{ tableUrl(selected) }}</a>
          <div class="mt-3 flex flex-wrap justify-center gap-2">
            <button type="button" class="rounded-full border border-ink/15 px-3 py-1.5 text-xs font-bold" @click="printQrs([selected])">Imprimir</button>
            <button type="button" class="rounded-full border border-ink/15 px-3 py-1.5 text-xs font-bold" @click="regenerate">Regenerar QR</button>
            <button type="button" class="rounded-full border border-red-200 px-3 py-1.5 text-xs font-bold text-red-700" @click="remove">Eliminar</button>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
