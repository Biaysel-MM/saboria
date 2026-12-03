<script setup>
/** Plano público: el cliente ve qué mesas están libres antes de ir. */
import { computed, ref } from 'vue'
import { api } from '../services/api.js'
import { siteTexts } from '../data/products.js'
import FloorView from '../components/FloorView.vue'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import { usePolling } from '../utils/floor.js'

const tables = ref([])
const error = ref('')
const selected = ref(null)
usePolling(async () => {
  try {
    tables.value = await api.get('/plano')
    error.value = ''
  } catch (e) {
    error.value = e.message
  }
}, 15000)

const free = computed(() => tables.value.filter((t) => !t.occupied))
const freeSeats = computed(() => free.value.reduce((a, t) => a + t.seats, 0))
</script>

<template>
  <SiteHeader />
  <main class="mx-auto max-w-5xl px-5 pb-16 pt-28">
    <span class="inline-flex rounded-full bg-brand/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-brand">
      En vivo
    </span>
    <h1 class="mt-3 font-display text-[clamp(28px,4vw,40px)] font-semibold leading-tight">
      ¿Hay mesa en {{ siteTexts.businessName || 'Saboria' }}?
    </h1>
    <p class="mt-2 text-sm text-ink/60">
      <template v-if="tables.length">
        <b class="text-emerald-700">{{ free.length }} de {{ tables.length }} mesas libres</b>
        ({{ freeSeats }} puestos). Se actualiza solo.
      </template>
      <template v-else-if="error">{{ error }}</template>
      <template v-else>Cargando el plano…</template>
    </p>

    <div class="mt-4 flex flex-wrap gap-3 text-xs font-semibold text-ink/60">
      <span class="inline-flex items-center gap-1.5"><span class="h-3 w-3 rounded-full border-2 border-emerald-400 bg-emerald-50" /> Libre</span>
      <span class="inline-flex items-center gap-1.5"><span class="h-3 w-3 rounded-full border-2 border-rose-400 bg-rose-50" /> Ocupada</span>
      <span class="inline-flex items-center gap-1.5"><span class="h-3 w-3 rounded-full border border-ink/25 bg-white" /> Silla</span>
    </div>

    <FloorView class="mt-5" :tables="tables" :selected-id="selected?.id ?? null" @select="selected = $event" />

    <div v-if="selected" class="mt-4 rounded-3xl border border-ink/10 bg-white p-4 text-sm">
      <b>Mesa {{ selected.number }}</b><span v-if="selected.label"> · {{ selected.label }}</span> ·
      {{ selected.zone }} · {{ selected.seats }} personas ·
      {{ { round: 'redonda', square: 'cuadrada', rect: 'rectangular' }[selected.shape] }} ·
      <b :class="selected.occupied ? 'text-rose-700' : 'text-emerald-700'">
        {{ selected.occupied ? 'Ocupada' : 'Libre' }}
      </b>
    </div>

    <section v-if="siteTexts.showcaseImageUrl" class="mt-10">
      <h2 class="font-display text-2xl font-semibold">La vitrina de hoy</h2>
      <img :src="siteTexts.showcaseImageUrl" alt="Vitrina del día" class="mt-3 w-full rounded-3xl object-cover" />
      <p v-if="siteTexts.showcaseNote" class="mt-2 text-sm text-ink/60">{{ siteTexts.showcaseNote }}</p>
    </section>
  </main>
  <SiteFooter />
</template>
