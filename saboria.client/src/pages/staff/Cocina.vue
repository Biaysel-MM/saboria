<script setup>
/** Pantalla de cocina/barra: pedidos en orden de llegada, por estación. */
import { computed, ref } from 'vue'
import { api } from '../../services/api.js'
import { confirmAction } from '../../stores/confirm.js'
import { notify } from '../../stores/toasts.js'
import { ago, beep, usePolling } from '../../utils/floor.js'

const STATION_KEY = 'saboria_station'
const station = ref(localStorage.getItem(STATION_KEY) || 'todas')
const orders = ref([])
let known = null

async function load() {
  try {
    const data = await api.get(`/staff/kitchen?station=${station.value}`)
    const ids = new Set(data.map((o) => o.id))
    if (known && [...ids].some((id) => !known.has(id))) beep(2)
    known = ids
    orders.value = data
  } catch (e) {
    notify('error', e.message)
  }
}
const { refresh } = usePolling(load, 4000)

function setStation(s) {
  station.value = s
  localStorage.setItem(STATION_KEY, s)
  known = null
  refresh()
}

const columns = computed(() => [
  { id: 'recibido', title: 'Nuevos', list: orders.value.filter((o) => o.status === 'recibido'), next: 'preparando', action: 'Empezar' },
  { id: 'preparando', title: 'Preparando', list: orders.value.filter((o) => o.status === 'preparando'), next: 'listo', action: 'Listo' },
  { id: 'listo', title: 'Listos (últimos 15 min)', list: orders.value.filter((o) => o.status === 'listo'), next: null },
])

const busyId = ref(null)
const STEP = {
  preparando: ['Empezar a preparar', 'Empezar', 'carbon:fire'],
  listo: ['Marcar listo', 'Está listo', 'carbon:checkmark-outline'],
  entregado: ['Marcar entregado', 'Entregado', 'carbon:delivery'],
}
async function advance(o, status) {
  const [title, label, icon] = STEP[status] || ['Cambiar estado', 'Confirmar', 'carbon:checkmark-outline']
  const n = o.items.reduce((a, i) => a + i.qty, 0)
  const msg =
    status === 'preparando'
      ? `¿Empezar el pedido de ${where(o)} (${n} producto${n === 1 ? '' : 's'})?`
      : status === 'listo'
        ? `¿El pedido de ${where(o)} está listo? Se le avisará al mesero${o.channel === 'mostrador' ? ' y saldrá en la pantalla de recogida' : ''}.`
        : `¿Cambiar el pedido de ${where(o)} a "${status}"?`
  if (!(await confirmAction(msg, title, label, icon))) return
  busyId.value = o.id
  try {
    await api.post(`/staff/orders/${o.id}/status`, { status })
    await refresh()
  } catch (e) {
    notify('error', e.message)
  } finally {
    busyId.value = null
  }
}
const where = (o) => (o.channel === 'mostrador' ? `Mostrador #${o.pickupNumber}` : `Mesa ${o.session?.table.number}`)
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="font-display text-2xl font-semibold">Cocina / barra</h1>
      <div class="flex gap-1 rounded-full bg-white p-1">
        <button
          v-for="s in [{ id: 'todas', l: 'Todo' }, { id: 'cocina', l: 'Cocina' }, { id: 'barra', l: 'Barra' }]"
          :key="s.id"
          type="button"
          class="rounded-full px-4 py-1.5 text-sm font-bold"
          :class="station === s.id ? 'bg-ink text-cream' : 'text-ink/60'"
          @click="setStation(s.id)"
        >
          {{ s.l }}
        </button>
      </div>
    </div>

    <div class="mt-5 grid gap-4 md:grid-cols-3">
      <section v-for="c in columns" :key="c.id" class="rounded-3xl bg-white/60 p-3">
        <h2 class="px-2 text-xs font-bold uppercase tracking-wider text-ink/55">{{ c.title }} ({{ c.list.length }})</h2>
        <article
          v-for="o in c.list"
          :key="o.id"
          class="mt-3 rounded-2xl border bg-white p-4 shadow-sm"
          :class="c.id === 'recibido' ? 'border-sky-300' : c.id === 'preparando' ? 'border-violet-300' : 'border-emerald-300 opacity-70'"
        >
          <div class="flex items-center justify-between">
            <b class="font-display text-lg">{{ where(o) }}</b>
            <span class="text-xs text-ink/50">{{ ago(o.acceptedAt || o.createdAt) }}</span>
          </div>
          <ul class="mt-2 space-y-1.5">
            <li v-for="i in o.items" :key="i.id" class="text-base">
              <b>{{ i.qty }}×</b> {{ i.name }}
              <span class="ml-1 rounded bg-ink/5 px-1.5 text-[10px] uppercase text-ink/50">{{ i.station }}</span>
              <p v-if="i.note" class="rounded-lg bg-amber-50 px-2 py-0.5 text-sm font-semibold text-amber-900">⚠ {{ i.note }}</p>
            </li>
          </ul>
          <p v-if="o.note" class="mt-2 text-sm italic text-ink/60">“{{ o.note }}”</p>
          <button
            v-if="c.next"
            type="button"
            class="mt-3 w-full rounded-full py-2.5 text-sm font-bold text-white disabled:opacity-50"
            :class="c.next === 'listo' ? 'bg-emerald-600' : 'bg-ink'"
            :disabled="busyId === o.id"
            @click="advance(o, c.next)"
          >
            {{ c.action }}
          </button>
          <button
            v-if="c.id === 'recibido'"
            type="button"
            class="mt-2 w-full text-xs font-semibold text-ink/50"
            :disabled="busyId === o.id"
            @click="advance(o, 'listo')"
          >
            Ya está listo (saltar preparación)
          </button>
        </article>
        <p v-if="!c.list.length" class="px-2 py-6 text-center text-sm text-ink/35">—</p>
      </section>
    </div>
  </div>
</template>
