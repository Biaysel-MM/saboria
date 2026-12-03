<script setup>
/**
 * Pantalla del mesero: plano con el estado de cada mesa + bandeja de avisos
 * (llamados, pedidos por confirmar, listos para llevar, cuentas) + detalle de
 * la mesa seleccionada (abrir, cobrar, dividir, cerrar).
 */
import { computed, reactive, ref } from 'vue'
import { api } from '../../services/api.js'
import { notify } from '../../stores/toasts.js'
import { askConfirm, confirmAction } from '../../stores/confirm.js'
import FloorView from '../../components/FloorView.vue'
import { ORDER_STATUS, PAY_METHODS, ago, beep, money, timeOf, usePolling } from '../../utils/floor.js'

const floor = ref(null)
const onlyMine = ref(false)
const sound = ref(true)
let lastAlerts = -1

async function load() {
  try {
    const data = await api.get('/staff/floor')
    const alerts =
      data.pending.length +
      data.ready.length +
      data.tables.filter((t) => t.session?.waiterCalledAt || t.session?.billRequestedAt).length
    if (sound.value && lastAlerts >= 0 && alerts > lastAlerts) beep(2)
    lastAlerts = alerts
    floor.value = data
    if (selected.value) refreshSelected()
  } catch (e) {
    notify('error', e.message)
  }
}
const { refresh } = usePolling(load, 4000)

const tables = computed(() => {
  const all = floor.value?.tables ?? []
  return onlyMine.value ? all.filter((t) => t.mine || !t.waiter) : all
})
const calls = computed(() => tables.value.filter((t) => t.session?.waiterCalledAt))
const bills = computed(() => tables.value.filter((t) => t.session?.billRequestedAt))
const pending = computed(() => floor.value?.pending ?? [])
const ready = computed(() => (floor.value?.ready ?? []).filter((o) => o.channel === 'mesa'))

function statusOf(t) {
  const s = t.session
  if (!s) return 'libre'
  if (s.waiterCalledAt || s.pending) return 'alerta'
  if (s.ready) return 'listo'
  if (s.billRequestedAt) return 'cuenta'
  return 'ocupada'
}
function captionOf(t) {
  const s = t.session
  if (!s) return `${t.seats} pers. · libre`
  if (s.waiterCalledAt) return 'Llamando'
  if (s.pending) return `${s.pending} por confirmar`
  if (s.ready) return `${s.ready} listo(s)`
  if (s.billRequestedAt) return 'Pide cuenta'
  return money(s.total)
}

// --------------------------------------------------------- acciones
const busy = ref(false)
/** Ejecuta una acción; si trae `ask` ([mensaje, título, botón, ícono]) primero pide confirmación. */
async function run(fn, ok, ask) {
  if (ask && !(await confirmAction(...ask))) return
  busy.value = true
  try {
    const r = await fn()
    if (ok) notify('ok', ok)
    await refresh()
    return r
  } catch (e) {
    notify('error', e.message)
  } finally {
    busy.value = false
  }
}

const noteEdits = reactive({}) // itemId → nota editada
const rejectReason = reactive({}) // orderId → motivo
const REASONS = ['No se puede hacer ese cambio', 'Se agotó', 'Pedido duplicado', 'Mesa no está ocupada']

function accept(o) {
  const items = o.items
    .filter((i) => noteEdits[i.id] !== undefined && noteEdits[i.id] !== (i.note ?? ''))
    .map((i) => ({ id: i.id, note: noteEdits[i.id] }))
  const n = o.session?.table.number
  return run(() => api.post(`/staff/orders/${o.id}/accept`, { items }), `Pedido de mesa ${n} enviado a cocina`, [
    `¿Aprobar el pedido de la mesa ${n} y enviarlo a cocina/barra?${items.length ? ' Se guardarán las notas que editaste.' : ''}`,
    'Aprobar pedido',
    'Enviar a cocina',
    'carbon:send-alt',
  ])
}
function reject(o) {
  return run(
    () => api.post(`/staff/orders/${o.id}/cancel`, { reason: rejectReason[o.id] || REASONS[0] }),
    'Pedido rechazado',
    [
      `¿Rechazar el pedido de la mesa ${o.session?.table.number}? Motivo: "${rejectReason[o.id] || REASONS[0]}". El cliente lo verá en su pantalla.`,
      'Rechazar pedido',
      'Rechazar',
      'carbon:close-outline',
    ],
  )
}
const deliver = (o) =>
  run(() => api.post(`/staff/orders/${o.id}/status`, { status: 'entregado' }), 'Entregado', [
    `¿Confirmas que ya llevaste el pedido a la mesa ${o.session?.table.number ?? ''}?`,
    'Marcar entregado',
    'Sí, entregado',
    'carbon:delivery',
  ])
const attend = (t) =>
  run(() => api.post(`/staff/sessions/${t.session.id}/attend`, {}), `Mesa ${t.number} atendida`, [
    `¿Ya atendiste el llamado de la mesa ${t.number}?`,
    'Llamado atendido',
    'Sí, atendida',
    'carbon:notification-off',
  ])

// -------------------------------------------------- mesa seleccionada
const selected = ref(null) // mesa del plano
const detail = ref(null) // /staff/sessions/:id
const guests = ref(2)
const payMethod = ref('efectivo')
const splitMode = ref('unica')
const parts = ref(2)

async function select(t) {
  selected.value = t
  detail.value = null
  guests.value = Math.min(t.seats, 2)
  await refreshSelected()
}
async function refreshSelected() {
  const t = floor.value?.tables.find((x) => x.id === selected.value?.id)
  if (!t) return
  selected.value = t
  if (t.session) {
    try {
      detail.value = await api.get(`/staff/sessions/${t.session.id}`)
    } catch {
      detail.value = null
    }
  } else detail.value = null
}

const openTable = () =>
  run(() => api.post(`/staff/tables/${selected.value.id}/open`, { guests: guests.value }), `Mesa ${selected.value.number} abierta`, [
    `¿Abrir la mesa ${selected.value.number} para ${guests.value} persona${guests.value === 1 ? '' : 's'}? Desde ese momento pueden pedir con el QR.`,
    'Abrir mesa',
    'Abrir mesa',
    'carbon:restaurant',
  ])
const confirmTable = () =>
  run(() => api.post(`/staff/tables/${selected.value.id}/open`, {}), 'Mesa confirmada', [
    `¿Confirmas que hay clientes sentados en la mesa ${selected.value.number}? Sus pedidos irán directo a cocina.`,
    'Confirmar mesa',
    'Confirmar',
    'carbon:user-follow',
  ])

const unpaid = computed(() => (detail.value ? detail.value.totals.total - detail.value.totals.paid : 0))

const split = () =>
  run(
    () => api.post(`/staff/sessions/${detail.value.session.id}/split`, { mode: splitMode.value, parts: parts.value }),
    'Cuenta dividida',
    [
      `¿Dividir la cuenta de la mesa ${selected.value.number}${splitMode.value === 'iguales' ? ` en ${parts.value} partes iguales` : ''}? Reemplaza cualquier división anterior que no esté pagada.`,
      'Dividir cuenta',
      'Dividir',
      'carbon:split',
    ],
  )
const paySplit = (s) =>
  run(() => api.post(`/staff/splits/${s.id}/pay`, { method: payMethod.value }), `${s.label}: pagada`, [
    `¿Cobrar ${money(s.total)} a "${s.label}" en ${payMethod.value}?`,
    'Cobrar parte',
    'Cobrar',
    'carbon:wallet',
  ])
async function payAll() {
  const ok = await askConfirm(`¿Cobrar ${money(unpaid.value)} en ${payMethod.value} y cerrar la mesa ${selected.value.number}?`, {
    title: 'Cobrar mesa',
    confirmLabel: 'Cobrar',
    danger: false,
    icon: 'carbon:wallet',
  })
  if (ok) await run(() => api.post(`/staff/sessions/${detail.value.session.id}/pay`, { method: payMethod.value }), 'Mesa cobrada y cerrada')
}
async function closeTable() {
  const force = unpaid.value > 0
  const ok = await askConfirm(
    force
      ? `La mesa ${selected.value.number} tiene ${money(unpaid.value)} sin cobrar. ¿Cerrarla igual?`
      : `¿Cerrar la mesa ${selected.value.number}?`,
    { title: 'Cerrar mesa', confirmLabel: 'Cerrar mesa' },
  )
  if (ok) await run(() => api.post(`/staff/sessions/${detail.value.session.id}/close`, { force }), 'Mesa cerrada')
}
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-[1fr_380px]">
    <!-- plano -->
    <section>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="font-display text-2xl font-semibold">Salón</h1>
        <div class="flex items-center gap-3 text-xs font-semibold text-ink/60">
          <label class="inline-flex items-center gap-1.5"><input v-model="onlyMine" type="checkbox" /> Solo mis mesas</label>
          <label class="inline-flex items-center gap-1.5"><input v-model="sound" type="checkbox" @change="sound && beep(1)" /> Sonido</label>
        </div>
      </div>
      <div class="mt-3 flex flex-wrap gap-3 text-[11px] font-semibold text-ink/60">
        <span v-for="[c, l] in [['#10b981', 'Libre'], ['#f43f5e', 'Ocupada'], ['#f59e0b', 'Necesita atención'], ['#8b5cf6', 'Pedido listo'], ['#0ea5e9', 'Pide cuenta']]" :key="l" class="inline-flex items-center gap-1.5">
          <span class="h-2.5 w-2.5 rounded-full" :style="{ background: c }" />{{ l }}
        </span>
      </div>
      <FloorView
        class="mt-3"
        :tables="tables"
        :status-of="statusOf"
        :caption-of="captionOf"
        :selected-id="selected?.id ?? null"
        @select="select"
      />

      <!-- detalle de la mesa -->
      <article v-if="selected" class="mt-5 rounded-3xl border border-ink/10 bg-white p-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="font-display text-xl font-semibold">Mesa {{ selected.number }}</h2>
            <p class="text-xs text-ink/50">
              {{ selected.zone }} · {{ selected.seats }} personas
              <span v-if="selected.waiter"> · {{ selected.waiter.fullName }}</span>
            </p>
          </div>
          <button type="button" aria-label="Cerrar detalle" @click="selected = null"><Icon icon="carbon:close" :width="20" :height="20" /></button>
        </div>

        <!-- libre -->
        <div v-if="!selected.session" class="mt-4 flex flex-wrap items-center gap-3">
          <span class="text-sm">Personas:</span>
          <input v-model.number="guests" type="number" min="1" max="40" class="w-20 rounded-xl border border-ink/15 px-3 py-2 text-sm" />
          <button type="button" class="btn-raise rounded-full bg-ink px-5 py-2.5 text-sm font-bold text-cream" :disabled="busy" @click="openTable">
            Abrir mesa (sentar clientes)
          </button>
        </div>

        <!-- ocupada -->
        <template v-else-if="detail">
          <p v-if="!detail.session.confirmed" class="mt-3 rounded-2xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Esta mesa la abrió un QR sin que la abrieras tú. ¿Hay clientes sentados?
            <button type="button" class="ml-2 font-bold underline" :disabled="busy" @click="confirmTable">Sí, confirmar</button>
          </p>
          <p class="mt-3 text-xs text-ink/50">Abierta {{ ago(detail.session.openedAt) }}</p>

          <ul class="mt-3 divide-y divide-ink/8 text-sm">
            <li v-for="o in detail.orders" :key="o.id" class="py-2">
              <div class="flex items-center justify-between">
                <span class="text-xs text-ink/50">#{{ o.id }} · {{ timeOf(o.createdAt) }}</span>
                <span class="rounded-full px-2 py-0.5 text-[10px] font-bold" :class="ORDER_STATUS[o.status].cls">{{ ORDER_STATUS[o.status].short }}</span>
              </div>
              <p v-for="i in o.items" :key="i.id" :class="o.status === 'cancelado' ? 'line-through opacity-50' : ''">
                {{ i.qty }}× {{ i.name }} <span v-if="i.diner" class="text-xs text-ink/45">· {{ i.diner }}</span>
                <span v-if="i.note" class="text-xs italic text-ink/55"> “{{ i.note }}”</span>
              </p>
            </li>
          </ul>

          <dl class="mt-3 space-y-1 border-t border-ink/10 pt-3 text-sm">
            <div class="flex justify-between"><dt>Consumo</dt><dd>{{ money(detail.totals.subtotal) }}</dd></div>
            <div v-if="detail.totals.service" class="flex justify-between"><dt>Servicio</dt><dd>{{ money(detail.totals.service) }}</dd></div>
            <div class="flex justify-between"><dt>Propina ({{ detail.totals.tipPct }}%)</dt><dd>{{ money(detail.totals.tip) }}</dd></div>
            <div class="flex justify-between font-display text-lg font-semibold"><dt>Total</dt><dd>{{ money(detail.totals.total) }}</dd></div>
            <div v-if="detail.totals.paid" class="flex justify-between text-emerald-700"><dt>Pagado</dt><dd>{{ money(detail.totals.paid) }}</dd></div>
          </dl>

          <!-- cobro -->
          <div class="mt-4 rounded-2xl bg-cream p-3">
            <p class="text-xs font-bold uppercase tracking-wider text-ink/50">Método de pago</p>
            <div class="mt-2 flex flex-wrap gap-2">
              <button
                v-for="m in PAY_METHODS"
                :key="m.value"
                type="button"
                class="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
                :class="payMethod === m.value ? 'bg-ink text-cream' : 'bg-white border border-ink/15'"
                @click="payMethod = m.value"
              >
                <Icon :icon="m.icon" :width="13" :height="13" /> {{ m.label }}
              </button>
            </div>

            <ul v-if="detail.splits.length" class="mt-3 space-y-2">
              <li v-for="s in detail.splits" :key="s.id" class="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-sm">
                <span><b>{{ s.label }}</b> · {{ money(s.total) }}</span>
                <span v-if="s.status === 'pagada'" class="text-xs font-bold text-emerald-700">✓ {{ s.payMethod }}</span>
                <button v-else type="button" class="btn-raise rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white" :disabled="busy" @click="paySplit(s)">
                  Marcar pagada
                </button>
              </li>
            </ul>
            <div v-else-if="detail.totals.subtotal" class="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <select v-model="splitMode" class="rounded-full border border-ink/15 bg-white px-3 py-1.5">
                <option value="unica">Una cuenta</option>
                <option value="persona">Por persona</option>
                <option value="iguales">Partes iguales</option>
              </select>
              <input v-if="splitMode === 'iguales'" v-model.number="parts" type="number" min="2" max="20" class="w-16 rounded-full border border-ink/15 px-3 py-1.5" />
              <button type="button" class="rounded-full border border-ink/15 bg-white px-3 py-1.5 font-bold" :disabled="busy" @click="split">Dividir</button>
            </div>

            <div class="mt-3 flex flex-wrap gap-2">
              <button
                v-if="unpaid > 0"
                type="button"
                class="flex-1 rounded-full bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white"
                :disabled="busy"
                @click="payAll"
              >
                Cobrar {{ money(unpaid) }}
              </button>
              <button type="button" class="rounded-full border border-ink/15 bg-white px-4 py-2.5 text-sm font-bold" :disabled="busy" @click="closeTable">
                Cerrar mesa
              </button>
            </div>
          </div>
        </template>
      </article>
    </section>

    <!-- bandeja de avisos -->
    <aside class="space-y-5">
      <section v-if="calls.length">
        <h3 class="text-xs font-bold uppercase tracking-wider text-amber-700">Te llaman ({{ calls.length }})</h3>
        <div v-for="t in calls" :key="t.id" class="mt-2 flex items-center justify-between rounded-2xl bg-amber-100 px-4 py-3">
          <span class="font-semibold">Mesa {{ t.number }} · {{ ago(t.session.waiterCalledAt) }}</span>
          <button type="button" class="rounded-full bg-amber-700 px-3 py-1.5 text-xs font-bold text-white" @click="attend(t)">Atendido</button>
        </div>
      </section>

      <section>
        <h3 class="text-xs font-bold uppercase tracking-wider text-ink/55">Por confirmar ({{ pending.length }})</h3>
        <p v-if="!pending.length" class="mt-2 text-sm text-ink/40">Nada pendiente.</p>
        <article v-for="o in pending" :key="o.id" class="mt-2 rounded-2xl border border-amber-300 bg-white p-4">
          <div class="flex items-center justify-between">
            <b>Mesa {{ o.session?.table.number }}</b>
            <span class="text-xs text-ink/50">{{ ago(o.createdAt) }}</span>
          </div>
          <ul class="mt-2 space-y-2 text-sm">
            <li v-for="i in o.items" :key="i.id">
              {{ i.qty }}× {{ i.name }} <span v-if="i.diner" class="text-xs text-ink/45">· {{ i.diner }}</span>
              <input
                v-if="i.note"
                :value="noteEdits[i.id] ?? i.note"
                class="mt-1 w-full rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xs italic"
                title="Puedes ajustar la nota antes de enviarla a cocina"
                @input="noteEdits[i.id] = $event.target.value"
              />
            </li>
          </ul>
          <p v-if="o.note" class="mt-2 text-xs italic text-ink/60">Nota: “{{ o.note }}”</p>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" class="btn-raise rounded-full bg-ink px-4 py-1.5 text-xs font-bold text-cream" :disabled="busy" @click="accept(o)">
              Aceptar → cocina
            </button>
            <select v-model="rejectReason[o.id]" class="min-w-0 flex-1 rounded-full border border-ink/15 px-2 py-1.5 text-xs">
              <option :value="undefined" disabled>Motivo de rechazo…</option>
              <option v-for="r in REASONS" :key="r" :value="r">{{ r }}</option>
            </select>
            <button type="button" class="rounded-full border border-red-300 px-3 py-1.5 text-xs font-bold text-red-700" :disabled="busy" @click="reject(o)">
              Rechazar
            </button>
          </div>
        </article>
      </section>

      <section>
        <h3 class="text-xs font-bold uppercase tracking-wider text-violet-700">Listos para llevar ({{ ready.length }})</h3>
        <p v-if="!ready.length" class="mt-2 text-sm text-ink/40">Nada listo todavía.</p>
        <div v-for="o in ready" :key="o.id" class="mt-2 rounded-2xl bg-violet-50 p-3">
          <div class="flex items-center justify-between">
            <b>Mesa {{ o.session?.table.number }}</b>
            <button type="button" class="rounded-full bg-violet-700 px-3 py-1.5 text-xs font-bold text-white" :disabled="busy" @click="deliver(o)">
              Entregado
            </button>
          </div>
          <p class="mt-1 text-xs text-violet-900">{{ o.items.map((i) => `${i.qty}× ${i.name}`).join(', ') }}</p>
        </div>
      </section>

      <section v-if="bills.length">
        <h3 class="text-xs font-bold uppercase tracking-wider text-sky-700">Piden la cuenta ({{ bills.length }})</h3>
        <button
          v-for="t in bills"
          :key="t.id"
          type="button"
          class="mt-2 flex w-full items-center justify-between rounded-2xl bg-sky-50 px-4 py-3 text-left"
          @click="select(t)"
        >
          <b>Mesa {{ t.number }}</b><span class="text-sm">{{ money(t.session.total) }} →</span>
        </button>
      </section>
    </aside>
  </div>
</template>
