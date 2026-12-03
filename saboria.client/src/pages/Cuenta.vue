<script setup>
/** Parte de la cuenta compartida por WhatsApp. Al pagarse se vuelve recibo. */
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../services/api.js'
import { money, usePolling, PAY_METHODS } from '../utils/floor.js'

const route = useRoute()
const data = ref(null)
const error = ref('')

usePolling(async () => {
  try {
    data.value = await api.get(`/cuenta/${route.params.token}`)
    error.value = ''
  } catch (e) {
    error.value = e.message
  }
}, 6000)

const paid = computed(() => data.value?.status === 'pagada')
const methodLabel = computed(
  () => PAY_METHODS.find((m) => m.value === data.value?.payMethod)?.label ?? data.value?.payMethod,
)
const printPage = () => window.print()
const fmtDate = (iso) =>
  iso
    ? new Date(iso).toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' })
    : ''
</script>

<template>
  <div class="min-h-screen bg-cream px-4 py-10 text-ink">
    <div v-if="error" class="mx-auto max-w-md rounded-3xl bg-white p-8 text-center font-semibold">{{ error }}</div>
    <div v-else-if="!data" class="text-center text-ink/45">Cargando…</div>

    <article v-else class="mx-auto max-w-md rounded-3xl border border-ink/10 bg-white p-6 shadow-sm print:shadow-none">
      <header class="text-center">
        <p class="font-display text-2xl font-semibold">{{ data.business.name }}</p>
        <p v-if="data.business.address" class="text-xs text-ink/50">{{ data.business.address }}</p>
        <p v-if="data.business.phone" class="text-xs text-ink/50">{{ data.business.phone }}</p>
        <p class="mt-4 text-xs font-bold uppercase tracking-[0.16em] text-ink/45">
          {{ paid ? 'Comprobante de consumo' : 'Tu parte de la cuenta' }}
        </p>
        <p class="mt-1 text-sm">
          Mesa {{ data.session.table.number }} · <b>{{ data.label }}</b>
        </p>
      </header>

      <ul class="mt-5 space-y-1.5 border-y border-dashed border-ink/20 py-4 text-sm">
        <li v-for="(i, idx) in data.items" :key="idx" class="flex justify-between gap-2">
          <span>{{ i.qty }}× {{ i.name }}</span><span>{{ money(i.amount) }}</span>
        </li>
      </ul>
      <dl class="mt-3 space-y-1 text-sm">
        <div class="flex justify-between"><dt>Subtotal</dt><dd>{{ money(data.subtotal) }}</dd></div>
        <div v-if="data.service" class="flex justify-between"><dt>Servicio</dt><dd>{{ money(data.service) }}</dd></div>
        <div class="flex justify-between"><dt>Propina</dt><dd>{{ money(data.tip) }}</dd></div>
        <div class="flex justify-between pt-2 font-display text-xl font-semibold"><dt>Total</dt><dd>{{ money(data.total) }}</dd></div>
      </dl>

      <div v-if="paid" class="mt-5 rounded-2xl bg-emerald-50 p-4 text-center text-sm text-emerald-900">
        <p class="font-bold">Pagado · {{ methodLabel }}</p>
        <p class="text-xs">{{ fmtDate(data.paidAt) }}</p>
      </div>
      <div v-else class="mt-5 rounded-2xl bg-amber-50 p-4 text-center text-sm text-amber-900">
        Paga tu parte al mesero (efectivo, tarjeta o transferencia). Esta página se actualiza sola cuando quede pagada.
      </div>

      <p class="mt-5 text-center text-[11px] text-ink/40">
        Este comprobante no sustituye la factura con comprobante fiscal; pídela en caja si la necesitas.
      </p>
      <div class="mt-4 flex justify-center gap-2 print:hidden">
        <button v-if="paid" type="button" class="rounded-full border border-ink/15 px-4 py-2 text-xs font-bold" @click="printPage">
          Imprimir / PDF
        </button>
        <router-link to="/#menu" class="rounded-full bg-ink px-4 py-2 text-xs font-bold text-cream">
          {{ paid ? 'Dejar una reseña' : 'Ver el menú' }}
        </router-link>
      </div>
    </article>
  </div>
</template>
