<script setup>
/** Tarjeta de fidelidad digital + cupones del cliente. */
import { onMounted, ref } from 'vue'
import { api } from '../services/api.js'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import { formatDate } from '../utils/format.js'

const data = ref(null)
const error = ref('')
onMounted(async () => {
  try {
    data.value = await api.get('/me/beneficios')
  } catch (e) {
    error.value = e.message
  }
})

const STATUS = {
  activo: 'bg-emerald-100 text-emerald-800',
  usado: 'bg-ink/8 text-ink/55',
  vencido: 'bg-red-100 text-red-700',
}
</script>

<template>
  <SiteHeader />
  <main class="mx-auto max-w-3xl px-5 pb-16 pt-28">
    <h1 class="font-display text-[clamp(28px,4vw,40px)] font-semibold">Mis beneficios</h1>
    <p v-if="error" class="mt-4 text-sm text-red-700">{{ error }}</p>
    <p v-else-if="!data" class="mt-4 text-sm text-ink/50">Cargando…</p>

    <template v-else>
      <section v-if="data.enabled" class="mt-6 rounded-3xl bg-ink p-6 text-cream">
        <p class="text-xs font-bold uppercase tracking-[0.16em] text-cream/55">Tarjeta de sellos</p>
        <p class="mt-1 font-display text-xl">
          {{ data.stamps }} de {{ data.goal }} — premio: <b>{{ data.reward }}</b>
        </p>
        <div class="mt-5 grid grid-cols-5 gap-3 sm:grid-cols-10">
          <span
            v-for="n in data.goal"
            :key="n"
            class="grid aspect-square place-items-center rounded-full border-2"
            :class="n <= data.stamps ? 'border-brand bg-brand text-white' : 'border-cream/25 text-cream/30'"
          >
            <Icon icon="carbon:cafe" :width="18" :height="18" />
          </span>
        </div>
        <p class="mt-4 text-xs text-cream/60">
          Ganas un sello por cada pedido pagado desde tu mesa con la sesión iniciada.
        </p>
      </section>

      <h2 class="mt-10 font-display text-2xl font-semibold">Cupones</h2>
      <p v-if="!data.coupons.length" class="mt-2 text-sm text-ink/55">
        Aún no tienes cupones. ¡Sigue juntando sellos!
      </p>
      <ul class="mt-4 space-y-3">
        <li v-for="c in data.coupons" :key="c.id" class="rounded-3xl border border-dashed border-ink/25 bg-white p-5">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="font-display text-lg font-semibold">{{ c.title }}</p>
              <p v-if="c.description" class="text-sm text-ink/60">{{ c.description }}</p>
            </div>
            <span class="rounded-full px-2.5 py-1 text-[11px] font-bold capitalize" :class="STATUS[c.status]">{{ c.status }}</span>
          </div>
          <p class="mt-3 font-mono text-lg font-bold tracking-wider">{{ c.code }}</p>
          <p class="text-xs text-ink/50">
            Muéstralo en caja.
            <span v-if="c.expiresAt">Vence el {{ formatDate(c.expiresAt) }}.</span>
          </p>
        </li>
      </ul>
    </template>
  </main>
  <SiteFooter />
</template>
