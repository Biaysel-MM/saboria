<script setup>
/**
 * Mostrador / para llevar: caja arma el pedido, recibe número, cobra y
 * entrega. La pantalla pública /pantalla muestra los números listos.
 */
import { computed, defineAsyncComponent, reactive, ref } from 'vue'
import { api } from '../../services/api.js'
import { confirmAction } from '../../stores/confirm.js'
import { notify } from '../../stores/toasts.js'
import { resolveImage } from '../../data/products.js'
import { ORDER_STATUS, PAY_METHODS, money, timeOf, usePolling } from '../../utils/floor.js'

const menu = ref([])
const orders = ref([])
const query = ref('')

usePolling(async () => {
  try {
    const [m, o] = await Promise.all([api.get('/staff/products'), api.get('/staff/counter')])
    menu.value = m
    orders.value = o
  } catch (e) {
    notify('error', e.message)
  }
}, 6000)

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return menu.value.filter((p) => !q || p.name.toLowerCase().includes(q))
})


// ---- vista del menú: lista o vitrina 3D (se recuerda)
const Vitrina3D = defineAsyncComponent(() => import('../../components/Vitrina3D.vue'))
const menuView = ref(localStorage.getItem('saboria_menu_view') || 'lista')
function setMenuView(v) {
  menuView.value = v
  localStorage.setItem('saboria_menu_view', v)
}
const vitrinaItems = computed(() =>
  filtered.value.map((p) => ({
    id: p.id,
    name: p.name,
    price: p.price,
    img: resolveImage(p.imageUrl),
    group: p.category?.name || '',
    isAvailable: p.isAvailable,
    raw: p,
  })),
)

const cart = reactive([])
const customer = ref('')
const note = ref('')
const total = computed(() => cart.reduce((a, l) => a + l.qty * l.price, 0))
function add(p) {
  if (!p.isAvailable) return
  const l = cart.find((x) => x.productId === p.id)
  if (l) l.qty++
  else cart.push({ productId: p.id, name: p.name, price: p.price, qty: 1 })
  const qty = cart.find((x) => x.productId === p.id).qty
  notify('ok', qty > 1 ? `${p.name} agregado (van ${qty})` : `${p.name} agregado al pedido`)
}
function dec(l) {
  l.qty--
  if (l.qty <= 0) cart.splice(cart.indexOf(l), 1)
}

const busy = ref(false)
async function send() {
  const n = cart.reduce((a, l) => a + l.qty, 0)
  const ok = await confirmAction(
    `¿Enviar a cocina ${n} producto${n === 1 ? '' : 's'}${customer.value ? ` a nombre de ${customer.value}` : ''}?`,
    'Enviar pedido',
    'Enviar a cocina',
    'carbon:send-alt',
  )
  if (!ok) return
  busy.value = true
  try {
    const o = await api.post('/staff/counter/orders', {
      items: cart.map((l) => ({ productId: l.productId, qty: l.qty })),
      customerName: customer.value || undefined,
      note: note.value || undefined,
    })
    cart.splice(0)
    customer.value = ''
    note.value = ''
    orders.value = [o, ...orders.value]
    notify('ok', `Pedido #${o.pickupNumber} enviado a cocina`)
  } catch (e) {
    notify('error', e.message)
  } finally {
    busy.value = false
  }
}

const method = ref('efectivo')
async function pay(o) {
  if (!(await confirmAction(`¿Cobrar ${money(sumOf(o))} del pedido #${o.pickupNumber} en ${method.value}?`, 'Cobrar pedido', 'Cobrar', 'carbon:wallet'))) return
  try {
    const r = await api.post(`/staff/counter/orders/${o.id}/pay`, { method: method.value })
    Object.assign(o, r)
    notify('ok', `#${o.pickupNumber} cobrado`)
  } catch (e) {
    notify('error', e.message)
  }
}
async function deliver(o) {
  if (!(await confirmAction(`¿Ya entregaste el pedido #${o.pickupNumber}${o.customerName ? ` de ${o.customerName}` : ''}?`, 'Marcar entregado', 'Sí, entregado', 'carbon:delivery'))) return
  try {
    const r = await api.post(`/staff/orders/${o.id}/status`, { status: 'entregado' })
    Object.assign(o, r)
  } catch (e) {
    notify('error', e.message)
  }
}
const sumOf = (o) => o.items.reduce((a, i) => a + i.qty * i.unitPrice, 0)

// ---------------------------------------------------------- cupones
const code = ref('')
async function redeem() {
  if (!(await confirmAction(`¿Canjear el cupón ${code.value.trim().toUpperCase()}? Quedará marcado como usado y no se podrá volver a usar.`, 'Canjear cupón', 'Canjear', 'carbon:ticket'))) return
  try {
    const c = await api.post('/staff/coupons/redeem', { code: code.value })
    notify('ok', `Cupón válido: ${c.title} (${c.user.fullName}). Marcado como usado.`)
    code.value = ''
  } catch (e) {
    notify('error', e.message)
  }
}
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-[1fr_380px]">
    <section>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="font-display text-2xl font-semibold">Mostrador</h1>
        <a href="/pantalla" target="_blank" class="text-sm font-bold text-brand">Abrir pantalla de pedidos →</a>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-2">
        <input v-model="query" type="search" placeholder="Buscar producto…" class="min-w-0 flex-1 rounded-full border border-ink/15 bg-white px-4 py-2.5 text-sm" />
        <div class="inline-flex gap-1 rounded-full border border-ink/10 bg-white p-1 text-xs font-bold shadow-[0_2px_0_rgba(36,26,23,.06)]">
        <button type="button" class="inline-flex items-center gap-1 rounded-full px-3 py-1.5" :class="menuView === 'lista' ? 'bg-ink text-cream' : 'text-ink/60 hover:bg-cream'" @click="setMenuView('lista')">
          <Icon icon="carbon:list" :width="13" :height="13" /> Lista
        </button>
        <button type="button" class="inline-flex items-center gap-1 rounded-full px-3 py-1.5" :class="menuView === 'vitrina' ? 'bg-ink text-cream' : 'text-ink/60 hover:bg-cream'" @click="setMenuView('vitrina')">
          <Icon icon="carbon:cube" :width="13" :height="13" /> Vitrina 3D
        </button>
      </div>
      </div>
      <Vitrina3D
        v-if="menuView === 'vitrina'"
        class="mt-4"
        :items="vitrinaItems"
        :format-price="money"
        @pick="add"
        @unsupported="setMenuView('lista')"
      />
      <div v-else class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        <button
          v-for="p in filtered"
          :key="p.id"
          type="button"
          class="card-tap relative flex flex-col items-center rounded-2xl border border-ink/10 bg-white p-3 text-center disabled:opacity-40"
          :disabled="!p.isAvailable"
          @click="add(p)"
        >
          <img v-if="resolveImage(p.imageUrl)" :src="resolveImage(p.imageUrl)" alt="" class="h-14 object-contain" />
          <span v-else class="text-3xl">{{ p.emoji }}</span>
          <span class="mt-1 text-sm font-semibold leading-tight">{{ p.name }}</span>
          <span class="text-xs text-ink/55">{{ p.isAvailable ? money(p.price) : 'Agotado' }}</span>
          <span v-if="p.isAvailable" class="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-brand text-white shadow-[0_2px_0_rgba(36,26,23,.2)]" aria-hidden="true">
            <Icon icon="carbon:add" :width="16" :height="16" />
          </span>
        </button>
      </div>

      <h2 class="mt-8 text-xs font-bold uppercase tracking-wider text-ink/55">Pedidos de hoy</h2>
      <div class="mt-2 flex flex-wrap gap-2">
        <button
          v-for="m in PAY_METHODS"
          :key="m.value"
          type="button"
          class="rounded-full px-3 py-1 text-xs font-bold"
          :class="method === m.value ? 'bg-ink text-cream' : 'border border-ink/15 bg-white'"
          @click="method = m.value"
        >
          Cobrar en {{ m.label.toLowerCase() }}
        </button>
      </div>
      <ul class="mt-3 space-y-2">
        <li v-for="o in orders" :key="o.id" class="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 text-sm">
          <b class="font-display text-2xl">#{{ o.pickupNumber }}</b>
          <div class="min-w-0 flex-1">
            <p class="truncate">{{ o.items.map((i) => `${i.qty}× ${i.name}`).join(', ') }}</p>
            <p class="text-xs text-ink/50">{{ o.customerName || 'Sin nombre' }} · {{ timeOf(o.createdAt) }} · {{ money(sumOf(o)) }}</p>
          </div>
          <span class="rounded-full px-2 py-0.5 text-[10px] font-bold" :class="ORDER_STATUS[o.status].cls">{{ ORDER_STATUS[o.status].short }}</span>
          <span v-if="o.paidAt" class="text-xs font-bold text-emerald-700">✓ {{ o.payMethod }}</span>
          <button v-else type="button" class="btn-raise rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white" @click="pay(o)">Cobrar</button>
          <button v-if="o.status === 'listo'" type="button" class="rounded-full bg-violet-700 px-3 py-1 text-xs font-bold text-white" @click="deliver(o)">
            Entregado
          </button>
        </li>
        <li v-if="!orders.length" class="text-sm text-ink/40">Sin pedidos de mostrador hoy.</li>
      </ul>
    </section>

    <aside class="space-y-5">
      <div class="rounded-3xl border border-ink/10 bg-white p-5">
        <h2 class="font-display text-lg font-semibold">Nuevo pedido</h2>
        <p v-if="!cart.length" class="mt-2 text-sm text-ink/45">Toca los productos para agregarlos.</p>
        <ul class="mt-3 space-y-2 text-sm">
          <li v-for="l in cart" :key="l.productId" class="flex items-center gap-2">
            <button type="button" class="h-7 w-7 rounded-full border border-ink/15" @click="dec(l)">−</button>
            <b>{{ l.qty }}</b>
            <span class="flex-1">{{ l.name }}</span>
            <span>{{ money(l.qty * l.price) }}</span>
          </li>
        </ul>
        <input v-model="customer" maxlength="60" placeholder="Nombre del cliente (opcional)" class="mt-4 w-full rounded-xl border border-ink/15 px-3 py-2 text-sm" />
        <input v-model="note" maxlength="300" placeholder="Nota (opcional)" class="mt-2 w-full rounded-xl border border-ink/15 px-3 py-2 text-sm" />
        <button
          type="button"
          class="btn-raise mt-4 flex w-full justify-between rounded-full bg-ink px-5 py-3 text-sm font-bold text-cream disabled:opacity-40"
          :disabled="!cart.length || busy"
          @click="send"
        >
          <span>Enviar a cocina</span><span>{{ money(total) }}</span>
        </button>
      </div>

      <form class="rounded-3xl border border-ink/10 bg-white p-5" @submit.prevent="redeem">
        <h2 class="font-display text-lg font-semibold">Canjear cupón</h2>
        <input v-model="code" required placeholder="SAB-XXXX-XXXX" class="mt-3 w-full rounded-xl border border-ink/15 px-3 py-2 font-mono text-sm uppercase" />
        <button type="submit" class="mt-2 w-full rounded-full border border-ink/15 py-2 text-sm font-bold">Validar y marcar usado</button>
      </form>
    </aside>
  </div>
</template>
