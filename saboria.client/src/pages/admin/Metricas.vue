<script setup>
/** Panel del dueño: cómo va el negocio. */
import { computed, onMounted, ref } from 'vue'
import { api } from '../../services/api.js'
import { notify } from '../../stores/toasts.js'
import { money } from '../../utils/floor.js'

const days = ref(7)
const m = ref(null)
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    m.value = await api.get(`/admin/metrics?days=${days.value}`)
  } catch (e) {
    notify('error', e.message)
  } finally {
    loading.value = false
  }
}
onMounted(load)

const maxDay = computed(() => Math.max(1, ...(m.value?.salesByDay ?? []).map((d) => d.total)))
const maxHour = computed(() => Math.max(1, ...(m.value?.ordersByHour ?? [])))
const maxTop = computed(() => Math.max(1, ...(m.value?.topProducts ?? []).map((p) => p.qty)))
const busyHours = computed(() =>
  (m.value?.ordersByHour ?? []).map((n, h) => ({ h, n })).filter((x) => x.h >= 6 && x.h <= 23),
)
const dayLabel = (iso) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('es-DO', { weekday: 'short', day: 'numeric' })
const hourLabel = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <span class="grid h-11 w-11 place-items-center rounded-2xl bg-brand/10 text-brand">
          <Icon icon="carbon:chart-line" :width="22" :height="22" />
        </span>
        <div>
          <h2 class="font-display text-xl font-semibold leading-tight">Cómo va el negocio</h2>
          <p class="text-xs text-ink/50">Ventas cobradas por Saboria (mesas y mostrador)</p>
        </div>
      </div>
      <div class="flex gap-1 rounded-full bg-white p-1">
        <button
          v-for="d in [1, 7, 30]"
          :key="d"
          type="button"
          class="rounded-full px-4 py-1.5 text-sm font-bold"
          :class="days === d ? 'bg-ink text-cream' : 'text-ink/60'"
          @click="days = d; load()"
        >
          {{ d === 1 ? 'Hoy' : `${d} días` }}
        </button>
      </div>
    </div>

    <p v-if="!m" class="mt-10 text-center text-ink/45">{{ loading ? 'Cargando…' : 'Sin datos' }}</p>
    <template v-else>
      <div class="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="rounded-3xl bg-white p-5">
          <p class="text-xs font-bold uppercase tracking-wider text-ink/45">Ventas</p>
          <p class="mt-1 font-display text-3xl font-semibold">{{ money(m.sales) }}</p>
          <p class="text-xs text-ink/50">Propinas: {{ money(m.tips) }}</p>
        </div>
        <div class="rounded-3xl bg-white p-5">
          <p class="text-xs font-bold uppercase tracking-wider text-ink/45">Ticket promedio</p>
          <p class="mt-1 font-display text-3xl font-semibold">{{ money(m.avgTicket) }}</p>
          <p class="text-xs text-ink/50">{{ m.tickets }} cobros</p>
        </div>
        <div class="rounded-3xl bg-white p-5">
          <p class="text-xs font-bold uppercase tracking-wider text-ink/45">Pedidos</p>
          <p class="mt-1 font-display text-3xl font-semibold">{{ m.orders }}</p>
          <p class="text-xs text-ink/50">{{ m.tableOrders }} en mesa · {{ m.counterOrders }} mostrador</p>
        </div>
        <div class="rounded-3xl bg-white p-5">
          <p class="text-xs font-bold uppercase tracking-wider text-ink/45">Tiempo de cocina</p>
          <p class="mt-1 font-display text-3xl font-semibold">{{ m.avgPrepMinutes == null ? '—' : `${m.avgPrepMinutes} min` }}</p>
          <p class="text-xs text-ink/50">De aceptado a listo</p>
        </div>
      </div>

      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <section class="rounded-3xl bg-white p-5">
          <h3 class="font-display text-base font-semibold">Ventas por día</h3>
          <div class="mt-4 flex h-44 items-end gap-1.5">
            <div v-for="d in m.salesByDay" :key="d.date" class="flex flex-1 flex-col items-center gap-1" :title="`${dayLabel(d.date)}: ${money(d.total)}`">
              <div class="w-full rounded-t-lg bg-brand/80" :style="{ height: `${(d.total / maxDay) * 140 + 2}px` }" />
              <span v-if="m.salesByDay.length <= 10" class="text-[10px] text-ink/50">{{ dayLabel(d.date) }}</span>
            </div>
          </div>
        </section>

        <section class="rounded-3xl bg-white p-5">
          <h3 class="font-display text-base font-semibold">Horas con más pedidos</h3>
          <div class="mt-4 flex h-44 items-end gap-1">
            <div v-for="x in busyHours" :key="x.h" class="flex flex-1 flex-col items-center gap-1" :title="`${hourLabel(x.h)}: ${x.n} pedidos`">
              <div class="w-full rounded-t-md bg-ink/70" :style="{ height: `${(x.n / maxHour) * 140 + 2}px` }" />
              <span class="text-[9px] text-ink/45">{{ x.h % 3 === 0 ? hourLabel(x.h) : '' }}</span>
            </div>
          </div>
        </section>

        <section class="rounded-3xl bg-white p-5">
          <h3 class="font-display text-base font-semibold">Lo más pedido</h3>
          <p v-if="!m.topProducts.length" class="mt-3 text-sm text-ink/45">Aún no hay pedidos.</p>
          <ul class="mt-3 space-y-2">
            <li v-for="p in m.topProducts" :key="p.name" class="text-sm">
              <div class="flex justify-between"><span>{{ p.name }}</span><span class="text-ink/55">{{ p.qty }} · {{ money(p.revenue) }}</span></div>
              <div class="mt-1 h-2 rounded-full bg-ink/5"><div class="h-2 rounded-full bg-brand" :style="{ width: `${(p.qty / maxTop) * 100}%` }" /></div>
            </li>
          </ul>
        </section>

        <section class="rounded-3xl bg-white p-5">
          <h3 class="font-display text-base font-semibold">Reseñas y menú</h3>
          <dl class="mt-3 space-y-2 text-sm">
            <div class="flex justify-between"><dt>Reseñas nuevas</dt><dd>{{ m.reviews.count }}</dd></div>
            <div class="flex justify-between"><dt>Valoración media</dt><dd>{{ m.reviews.avgRating ? `${m.reviews.avgRating.toFixed(1)} ★` : '—' }}</dd></div>
            <div class="flex justify-between">
              <dt>Sin responder</dt>
              <dd><router-link to="/admin/comentarios" class="font-bold text-brand">{{ m.reviews.unanswered }} →</router-link></dd>
            </div>
            <div class="flex justify-between gap-3">
              <dt>Agotado ahora</dt><dd class="text-right">{{ m.soldOut.length ? m.soldOut.join(', ') : 'Nada' }}</dd>
            </div>
            <div v-for="(v, k) in m.salesByMethod" :key="k" class="flex justify-between capitalize">
              <dt>Cobrado en {{ k }}</dt><dd>{{ money(v) }}</dd>
            </div>
          </dl>
        </section>
      </div>
    </template>
  </div>
</template>
