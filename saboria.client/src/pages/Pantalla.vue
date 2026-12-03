<script setup>
/** Pantalla pública del mostrador (TV/tablet): "Pedido 23 listo". */
import { ref } from 'vue'
import { api } from '../services/api.js'
import { siteTexts } from '../data/products.js'
import { beep, usePolling } from '../utils/floor.js'

const board = ref({ preparing: [], ready: [] })
let lastReady = []
usePolling(async () => {
  try {
    const data = await api.get('/pantalla')
    if (data.ready.some((n) => !lastReady.includes(n))) beep(3)
    lastReady = data.ready
    board.value = data
  } catch {
    /* la pantalla sigue mostrando lo último */
  }
}, 4000)
</script>

<template>
  <div class="grid min-h-screen grid-rows-[auto_1fr] bg-ink text-cream">
    <header class="flex items-center justify-between px-8 py-5">
      <p class="font-display text-3xl font-semibold">{{ siteTexts.businessName || 'Saboria' }}</p>
      <p class="text-sm uppercase tracking-[0.2em] text-cream/50">Pedidos de mostrador</p>
    </header>
    <div class="grid grid-cols-2 gap-6 p-8 pt-0">
      <section class="rounded-3xl bg-white/5 p-6">
        <h2 class="text-xl font-bold uppercase tracking-[0.16em] text-cream/60">Preparando</h2>
        <div class="mt-6 flex flex-wrap gap-4">
          <span v-for="n in board.preparing" :key="n" class="font-display text-6xl font-semibold text-cream/70">{{ n }}</span>
        </div>
      </section>
      <section class="rounded-3xl bg-emerald-500/15 p-6">
        <h2 class="text-xl font-bold uppercase tracking-[0.16em] text-emerald-300">¡Listo! Pasa a recoger</h2>
        <div class="mt-6 flex flex-wrap gap-5">
          <span v-for="n in board.ready" :key="n" class="font-display text-8xl font-semibold text-emerald-300">{{ n }}</span>
        </div>
      </section>
    </div>
  </div>
</template>
