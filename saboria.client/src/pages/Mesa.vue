<script setup>
/**
 * Experiencia del cliente en su mesa (se abre con el QR de la mesa).
 * Menú → carrito → pedido → seguimiento → cuenta dividida → recibo.
 * Se refresca solo cada pocos segundos (polling).
 */
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../services/api.js'
import { products, categories, siteTexts, resolveImage, loadCatalog } from '../data/products.js'
import { useAuth } from '../stores/auth.js'
import { confirmAction } from '../stores/confirm.js'
import { notify } from '../stores/toasts.js'
import StarRating from '../components/StarRating.vue'
import { ORDER_STATUS, money, timeOf, usePolling, whatsappLink, beep } from '../utils/floor.js'

const route = useRoute()
const token = computed(() => route.params.token)
const { isAuthenticated, user } = useAuth()

const state = ref(null) // respuesta de /mesa/:token
const error = ref('')
const tab = ref('menu') // menu | pedidos | cuenta
const sending = ref(false)
const hadSession = ref(false)
const finished = ref(false) // la cuenta se pagó y la mesa se cerró
const orderedIds = ref([]) // productos pedidos en esta visita (para "¿Qué tal estuvo?")
const toRate = computed(() =>
  orderedIds.value
    .map((id) => products.find((p) => String(p.id) === String(id)))
    .filter(Boolean)
    .slice(0, 6),
)

// ------------------------------------------------------------- comensal
const DINER_KEY = 'saboria_diner'
const diner = ref(localStorage.getItem(DINER_KEY) || '')
const dinerDraft = ref(diner.value || user.value?.fullName?.split(' ')[0] || '')
const askName = ref(!diner.value)
function saveName() {
  const n = dinerDraft.value.trim().slice(0, 40)
  if (!n) return
  diner.value = n
  localStorage.setItem(DINER_KEY, n)
  askName.value = false
}

// --------------------------------------------------------------- carga
let lastReady = 0
async function load() {
  try {
    const data = await api.get(`/mesa/${token.value}`)
    if (data.session) hadSession.value = true
    // lo que pidió esta mesa: se guarda para pedir la reseña cuando ya pagó
    const got = (data.orders || [])
      .filter((o) => o.status !== 'cancelado' && o.status !== 'pendiente')
      .flatMap((o) => o.items)
      .map((i) => i.productId)
      .filter(Boolean)
    if (got.length) orderedIds.value = [...new Set(got)]
    else if (hadSession.value) finished.value = true
    // aviso cuando algún pedido pasa a "listo"
    const ready = (data.orders || []).filter((o) => o.status === 'listo').length
    if (ready > lastReady) beep(1)
    lastReady = ready
    state.value = data
    error.value = ''
  } catch (e) {
    error.value = e.message
  }
}
const { refresh } = usePolling(load, 5000)
// disponibilidad ("Agotado") puede cambiar durante el día
usePolling(() => loadCatalog(), 45000)

const session = computed(() => state.value?.session)
const orders = computed(() => state.value?.orders ?? [])
const activeOrders = computed(() => orders.value.filter((o) => o.status !== 'cancelado'))
const totals = computed(() => state.value?.totals)
const splits = computed(() => state.value?.splits ?? [])
const businessName = computed(() => siteTexts.businessName || 'Saboria')
const tipOptions = computed(() =>
  String(siteTexts.tipOptions || '0,10,15,20')
    .split(',')
    .map((n) => parseInt(n, 10))
    .filter((n) => !Number.isNaN(n)),
)

// ---------------------------------------------------------------- menú
const catFilter = ref('todas')
const search = ref('')
const menu = computed(() => {
  const q = search.value.trim().toLowerCase()
  return products.filter(
    (p) =>
      typeof p.id === 'number' &&
      (catFilter.value === 'todas' || p.tag === catFilter.value) &&
      (!q || `${p.name} ${p.description}`.toLowerCase().includes(q)),
  )
})
const catNames = computed(() => categories.map((c) => c.name))
// ---- vista del menú: lista o vitrina 3D (se recuerda)
const Vitrina3D = defineAsyncComponent(() => import('../components/Vitrina3D.vue'))
const menuView = ref(localStorage.getItem('saboria_menu_view') || 'lista')
function setMenuView(v) {
  menuView.value = v
  localStorage.setItem('saboria_menu_view', v)
}
const vitrinaItems = computed(() =>
  menu.value.map((p) => ({
    id: p.id,
    name: p.name,
    price: p.price,
    img: resolveImage(p.image),
    group: p.tag,
    isAvailable: p.isAvailable,
    raw: p,
  })),
)

// ------------------------------------------------------------- carrito
const cart = reactive([]) // { productId, name, price, qty, note }
const cartCount = computed(() => cart.reduce((a, l) => a + l.qty, 0))
const cartTotal = computed(() => cart.reduce((a, l) => a + l.qty * l.price, 0))
const cartOpen = ref(false)
const orderNote = ref('')

const picker = ref(null) // producto que se está agregando
const pickQty = ref(1)
const pickNote = ref('')
function openPicker(p) {
  if (!p.isAvailable) return
  picker.value = p
  pickQty.value = 1
  pickNote.value = ''
}
function addToCart() {
  const p = picker.value
  const note = pickNote.value.trim()
  const same = cart.find((l) => l.productId === p.id && l.note === note)
  if (same) same.qty = Math.min(20, same.qty + pickQty.value)
  else cart.push({ productId: p.id, name: p.name, price: p.price, qty: pickQty.value, note })
  picker.value = null
  const qty = cart.filter((l) => l.productId === p.id).reduce((n, l) => n + l.qty, 0)
  notify('ok', qty > 1 ? `${p.name} agregado (van ${qty} en tu pedido)` : `${p.name} agregado a tu pedido`)
}
function changeQty(l, d) {
  l.qty += d
  if (l.qty <= 0) cart.splice(cart.indexOf(l), 1)
}

async function sendOrder() {
  if (!cart.length || sending.value) return
  if (!diner.value) {
    askName.value = true
    return
  }
  const n = cart.reduce((a, l) => a + l.qty, 0)
  const total = cart.reduce((a, l) => a + l.qty * l.price, 0)
  const ok = await confirmAction(
    `¿Enviar tu pedido? ${n} producto${n === 1 ? '' : 's'} por ${money(total)}. Después de enviarlo solo el mesero puede cambiarlo.`,
    'Enviar pedido',
    'Sí, pedir',
    'carbon:send-alt',
  )
  if (!ok) return
  sending.value = true
  try {
    const order = await api.post(`/mesa/${token.value}/orders`, {
      items: cart.map((l) => ({
        productId: l.productId,
        qty: l.qty,
        note: l.note || undefined,
        diner: diner.value,
      })),
      note: orderNote.value.trim() || undefined,
    })
    cart.splice(0)
    orderNote.value = ''
    cartOpen.value = false
    tab.value = 'pedidos'
    notify(
      'ok',
      order.status === 'pendiente'
        ? 'Pedido enviado. El mesero lo confirmará en un momento.'
        : '¡Pedido enviado a cocina!',
    )
    await refresh()
  } catch (e) {
    notify('error', e.message)
    loadCatalog()
  } finally {
    sending.value = false
  }
}

// ---------------------------------------------------- llamar al mesero
const calling = ref(false)
async function callWaiter() {
  if (!(await confirmAction('¿Llamar al mesero a tu mesa?', 'Llamar al mesero', 'Llamar', 'carbon:notification'))) return
  calling.value = true
  try {
    await api.post(`/mesa/${token.value}/call`, {})
    notify('ok', 'Avisamos al mesero. Ya viene.')
    await refresh()
  } catch (e) {
    notify('error', e.message)
  } finally {
    calling.value = false
  }
}

// --------------------------------------------------------------- cuenta
const tipPct = ref(10)
watch(
  () => session.value?.tipPct,
  (v) => {
    if (v !== undefined && session.value?.status === 'billing') tipPct.value = v
  },
)
const tipAmount = computed(() => Math.round(((totals.value?.subtotal ?? 0) * tipPct.value) / 100))
const grandTotal = computed(
  () => (totals.value?.subtotal ?? 0) + (totals.value?.service ?? 0) + tipAmount.value,
)
const pendingCount = computed(() => orders.value.filter((o) => o.status === 'pendiente').length)

const splitMode = ref('persona')
const equalParts = ref(2)
const amounts = reactive([
  { label: '', amount: 0 },
  { label: '', amount: 0 },
])
const amountsSum = computed(() => amounts.reduce((a, x) => a + (Number(x.amount) || 0), 0))
const diners = computed(() => [
  ...new Set(activeOrders.value.flatMap((o) => o.items.map((i) => i.diner || 'Mesa'))),
])
const working = ref(false)

async function requestBill() {
  const ok = await confirmAction(
    `¿Pedir la cuenta? Total ${money(grandTotal.value)}${tipPct.value ? ` con ${tipPct.value}% de propina` : ''}. Ya no podrás hacer más pedidos desde el QR.`,
    'Pedir la cuenta',
    'Pedir cuenta',
    'carbon:receipt',
  )
  if (!ok) return
  working.value = true
  try {
    state.value = { ...state.value, ...(await api.post(`/mesa/${token.value}/bill`, { tipPct: tipPct.value })) }
    notify('ok', 'Pediste la cuenta. El mesero ya fue avisado.')
  } catch (e) {
    notify('error', e.message)
  } finally {
    working.value = false
  }
}

async function makeSplit() {
  const body = { mode: splitMode.value, tipPct: tipPct.value }
  if (splitMode.value === 'iguales') body.parts = equalParts.value
  if (splitMode.value === 'montos') {
    body.amounts = amounts
      .filter((a) => Number(a.amount) > 0)
      .map((a, i) => ({ label: a.label.trim() || `Parte ${i + 1}`, amount: Math.round(Number(a.amount)) }))
  }
  const how = { unica: 'en una sola cuenta', persona: 'por persona', iguales: `en ${equalParts.value} partes iguales`, montos: 'por montos' }[splitMode.value] || ''
  if (!(await confirmAction(`¿Preparar la cuenta ${how}? Después podrás compartir cada parte por WhatsApp.`, 'Dividir la cuenta', 'Preparar cuenta', 'carbon:split'))) return
  working.value = true
  try {
    if (session.value?.status !== 'billing') {
      await api.post(`/mesa/${token.value}/bill`, { tipPct: tipPct.value })
    }
    const data = await api.post(`/mesa/${token.value}/split`, body)
    state.value = { ...state.value, ...data }
    notify('ok', 'Cuenta lista. Comparte cada parte por WhatsApp.')
  } catch (e) {
    notify('error', e.message)
  } finally {
    working.value = false
  }
}

function shareUrl(s) {
  return `${location.origin}/cuenta/${s.shareToken}`
}
function shareText(s) {
  return `Hola ${s.label}! Tu parte de la cuenta en ${businessName.value} (mesa ${state.value.table.number}) es ${money(s.total)}. Mírala aquí: ${shareUrl(s)}`
}
async function copyLink(s) {
  try {
    await navigator.clipboard.writeText(shareUrl(s))
    notify('ok', 'Enlace copiado')
  } catch {
    notify('error', 'No se pudo copiar')
  }
}
</script>

<template>
  <div class="min-h-screen bg-cream pb-32 text-ink">

    <!-- encabezado -->
    <header class="sticky top-0 z-30 border-b border-ink/8 bg-white/95 backdrop-blur">
      <div class="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
        <div class="min-w-0">
          <p class="truncate font-display text-lg font-semibold leading-tight">{{ businessName }}</p>
          <p v-if="state" class="text-xs text-ink/55">
            Mesa {{ state.table.number }}<span v-if="state.table.label"> · {{ state.table.label }}</span>
            · {{ state.table.zone }}
            <button v-if="diner" type="button" class="ml-1 font-semibold text-brand" @click="askName = true">
              · {{ diner }}
            </button>
          </p>
        </div>
        <button
          v-if="state && !finished"
          type="button"
          class="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ink/15 px-3 py-2 text-xs font-bold transition-colors hover:bg-cream disabled:opacity-50"
          :disabled="calling"
          @click="callWaiter"
        >
          <Icon icon="carbon:notification" :width="15" :height="15" />
          Llamar al mesero
        </button>
      </div>

      <nav v-if="state && !finished" class="mx-auto flex max-w-2xl gap-1 px-4 pb-2">
        <button
          v-for="t in [
            { id: 'menu', label: 'Menú', icon: 'carbon:restaurant' },
            { id: 'pedidos', label: activeOrders.length ? `Pedidos · ${activeOrders.length}` : 'Pedidos', icon: 'carbon:list-checked' },
            { id: 'cuenta', label: 'Cuenta', icon: 'carbon:receipt' },
          ]"
          :key="t.id"
          type="button"
          class="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-2 text-[13px] font-semibold transition-colors sm:text-sm"
          :class="tab === t.id ? 'bg-ink text-cream' : 'text-ink/60 hover:bg-cream'"
          @click="tab = t.id"
        >
          <Icon :icon="t.icon" :width="15" :height="15" />
          {{ t.label }}
        </button>
      </nav>
    </header>

    <main class="mx-auto max-w-2xl px-4 pt-4">
      <!-- QR inválido / sin conexión -->
      <div v-if="error && !state" class="mt-16 rounded-3xl border border-ink/10 bg-white p-8 text-center">
        <Icon icon="carbon:qr-code" :width="40" :height="40" class="mx-auto text-ink/30" />
        <p class="mt-3 font-semibold">{{ error }}</p>
        <router-link to="/" class="mt-4 inline-block text-sm font-bold text-brand">Ver el menú del local →</router-link>
      </div>

      <div v-else-if="!state" class="mt-16 flex items-center justify-center gap-2 text-ink/45">
        <Icon icon="carbon:renew" :width="18" :height="18" class="animate-spin" /> Cargando tu mesa…
      </div>

      <!-- mesa cerrada: gracias -->
      <section v-else-if="finished" class="mt-10 rounded-3xl border border-ink/10 bg-white p-8 text-center">
        <span class="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-emerald-700">
          <Icon icon="carbon:checkmark" :width="32" :height="32" />
        </span>
        <h1 class="mt-4 font-display text-2xl font-semibold">¡Gracias por venir!</h1>
        <p class="mt-2 text-sm text-ink/60">Tu cuenta quedó pagada. Nos encantaría saber qué te pareció.</p>

        <!-- ¿Qué tal estuvo? Un toque en las estrellas abre la reseña ya calificada -->
        <div v-if="toRate.length" class="mt-6 text-left">
          <p class="text-center text-xs font-bold uppercase tracking-[0.14em] text-ink/45">¿Qué tal estuvo?</p>
          <ul class="mt-3 space-y-2">
            <li
              v-for="p in toRate"
              :key="p.id"
              class="flex items-center gap-3 rounded-2xl border border-ink/8 bg-cream/60 p-2.5"
            >
              <span class="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-white">
                <img v-if="resolveImage(p.image)" :src="resolveImage(p.image)" :alt="p.name" class="h-full w-full object-contain" />
                <span v-else class="text-2xl">{{ p.emoji }}</span>
              </span>
              <span class="min-w-0 flex-1 truncate text-sm font-semibold">{{ p.name }}</span>
              <span class="flex shrink-0" role="group" :aria-label="`Calificar ${p.name}`">
                <router-link
                  v-for="n in 5"
                  :key="n"
                  :to="{ path: `/producto/${p.id}`, query: { calificar: n } }"
                  class="star-pick grid h-8 w-7 place-items-center text-ink/20 transition-colors"
                  :aria-label="`${n} de 5 estrellas`"
                >
                  <Icon icon="carbon:star-filled" :width="20" :height="20" />
                </router-link>
              </span>
            </li>
          </ul>
          <p class="mt-2 text-center text-[11px] text-ink/45">Toca las estrellas: luego puedes agregar un comentario y una foto.</p>
        </div>

        <div class="mt-6 flex flex-col gap-2">
          <router-link v-if="!toRate.length" to="/#menu" class="btn-raise rounded-full bg-ink px-5 py-3 text-sm font-bold text-cream">
            Dejar una reseña con foto
          </router-link>
          <router-link
            v-if="isAuthenticated"
            to="/mis-beneficios"
            class="rounded-full border border-ink/15 px-5 py-3 text-sm font-bold"
          >
            Ver mis sellos y cupones
          </router-link>
          <router-link v-else to="/registro" class="rounded-full border border-ink/15 px-5 py-3 text-sm font-bold">
            Crea tu cuenta y acumula sellos
          </router-link>
        </div>
      </section>

      <template v-else>
        <!-- aviso: mesa aún no confirmada por el mesero -->
        <div
          v-if="session && !session.confirmed"
          class="mb-4 flex items-start gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <Icon icon="carbon:time" :width="16" :height="16" class="mt-0.5 shrink-0" />
          El mesero confirmará tu mesa y tus pedidos en un momento.
        </div>
        <div
          v-if="session?.waiterCalledAt"
          class="mb-4 flex items-center gap-2 rounded-2xl bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-900"
        >
          <Icon icon="carbon:notification" :width="16" :height="16" /> El mesero ya viene en camino.
        </div>

        <!-- ================================================== MENÚ -->
        <section v-if="tab === 'menu'">
          <div class="relative">
            <Icon icon="carbon:search" :width="16" :height="16" class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink/35" />
            <input
              v-model="search"
              type="search"
              placeholder="¿Qué se te antoja?"
              class="w-full rounded-full border border-ink/15 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-brand"
            />
          </div>
          <div class="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
            <button
              v-for="c in ['todas', ...catNames]"
              :key="c"
              type="button"
              class="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors"
              :class="catFilter === c ? 'bg-brand text-white' : 'bg-white text-ink/65 border border-ink/10'"
              @click="catFilter = c"
            >
              {{ c === 'todas' ? 'Todo' : c }}
            </button>
          </div>

          <div class="mt-3 flex justify-end">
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
            class="mt-3"
            :items="vitrinaItems"
            :format-price="money"
            @pick="openPicker"
            @unsupported="setMenuView('lista')"
          />
          <ul v-else class="mt-4 space-y-3">
            <li
              v-for="p in menu"
              :key="p.id"
              class="flex gap-3 rounded-3xl border border-ink/8 bg-white p-3"
              :class="p.isAvailable ? '' : 'opacity-60'"
            >
              <div
                class="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-2xl"
                :style="{ background: p.gradient }"
              >
                <img
                  v-if="resolveImage(p.image)"
                  :src="resolveImage(p.image)"
                  :alt="p.name"
                  class="max-h-20 object-contain"
                  :class="p.isAvailable ? '' : 'grayscale'"
                />
                <span v-else class="text-4xl">{{ p.emoji }}</span>
              </div>
              <div class="flex min-w-0 flex-1 flex-col">
                <div class="flex items-start justify-between gap-2">
                  <h3 class="font-display text-base font-semibold leading-snug">{{ p.name }}</h3>
                  <span class="shrink-0 font-display font-semibold">{{ money(p.price) }}</span>
                </div>
                <p class="mt-0.5 line-clamp-2 text-xs text-ink/55">{{ p.description }}</p>
                <div class="mt-auto flex items-center justify-between pt-2">
                  <span class="flex items-center gap-1">
                    <StarRating :value="p.ratingAvg" :size="12" />
                    <span v-if="p.ratingCount" class="text-[11px] font-bold text-ink/55">{{ p.ratingAvg.toFixed(1) }}</span>
                  </span>
                  <span
                    v-if="!p.isAvailable"
                    class="rounded-full bg-ink px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-cream"
                  >
                    Agotado hoy
                  </span>
                  <button
                    v-else
                    type="button"
                    class="btn-raise inline-flex items-center gap-1 rounded-full bg-brand px-3.5 py-1.5 text-xs font-bold text-white transition-transform active:scale-95"
                    @click="openPicker(p)"
                  >
                    <Icon icon="carbon:add" :width="14" :height="14" /> Agregar
                  </button>
                </div>
              </div>
            </li>
            <li v-if="!menu.length" class="py-10 text-center text-sm text-ink/45">No encontramos nada con eso.</li>
          </ul>
        </section>

        <!-- ============================================== PEDIDOS -->
        <section v-else-if="tab === 'pedidos'" class="space-y-3">
          <p v-if="!orders.length" class="rounded-3xl border border-ink/10 bg-white p-8 text-center text-sm text-ink/55">
            Todavía no has pedido nada.
            <button type="button" class="mt-2 block w-full font-bold text-brand" @click="tab = 'menu'">Ver el menú →</button>
          </p>
          <article v-for="o in [...orders].reverse()" :key="o.id" class="rounded-3xl border border-ink/8 bg-white p-4">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs text-ink/50">Pedido #{{ o.id }} · {{ timeOf(o.createdAt) }}</span>
              <span class="rounded-full px-2.5 py-1 text-[11px] font-bold" :class="ORDER_STATUS[o.status].cls">
                {{ ORDER_STATUS[o.status].label }}
              </span>
            </div>
            <ul class="mt-3 space-y-1.5 text-sm">
              <li v-for="i in o.items" :key="i.id" class="flex justify-between gap-2">
                <span>
                  <b>{{ i.qty }}×</b> {{ i.name }}
                  <span v-if="i.diner" class="text-xs text-ink/45">· {{ i.diner }}</span>
                  <span v-if="i.note" class="block text-xs italic text-ink/55">“{{ i.note }}”</span>
                </span>
                <span class="shrink-0 text-ink/70">{{ money(i.unitPrice * i.qty) }}</span>
              </li>
            </ul>
            <p v-if="o.cancelReason" class="mt-2 text-xs text-red-700">Motivo: {{ o.cancelReason }}</p>
          </article>
        </section>

        <!-- =============================================== CUENTA -->
        <section v-else class="space-y-4">
          <div class="rounded-3xl border border-ink/8 bg-white p-5">
            <h2 class="font-display text-lg font-semibold">Tu cuenta</h2>
            <p v-if="!totals || !totals.subtotal" class="mt-2 text-sm text-ink/55">Aún no hay nada en la cuenta.</p>
            <template v-else>
              <dl class="mt-3 space-y-1.5 text-sm">
                <div class="flex justify-between"><dt>Consumo</dt><dd>{{ money(totals.subtotal) }}</dd></div>
                <div v-if="totals.servicePct" class="flex justify-between">
                  <dt>Servicio ({{ totals.servicePct }}%)</dt><dd>{{ money(totals.service) }}</dd>
                </div>
                <div class="flex justify-between"><dt>Propina ({{ tipPct }}%)</dt><dd>{{ money(tipAmount) }}</dd></div>
                <div class="flex justify-between border-t border-ink/10 pt-2 font-display text-lg font-semibold">
                  <dt>Total</dt><dd>{{ money(grandTotal) }}</dd>
                </div>
              </dl>

              <p class="mt-4 text-xs font-bold uppercase tracking-wider text-ink/50">Propina</p>
              <div class="mt-2 flex flex-wrap gap-2">
                <button
                  v-for="t in tipOptions"
                  :key="t"
                  type="button"
                  class="rounded-full px-4 py-1.5 text-sm font-bold"
                  :class="tipPct === t ? 'bg-ink text-cream' : 'border border-ink/15'"
                  :disabled="splits.some((s) => s.status === 'pagada')"
                  @click="tipPct = t"
                >
                  {{ t === 0 ? 'Sin propina' : `${t}%` }}
                </button>
              </div>

              <p v-if="pendingCount" class="mt-4 rounded-2xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Hay {{ pendingCount }} pedido(s) esperando al mesero. Podrás dividir la cuenta cuando los confirme.
              </p>
            </template>
          </div>

          <!-- dividir -->
          <div v-if="totals?.subtotal && !splits.some((s) => s.status === 'pagada')" class="rounded-3xl border border-ink/8 bg-white p-5">
            <h3 class="font-display text-base font-semibold">¿Cómo van a pagar?</h3>
            <div class="mt-3 grid grid-cols-2 gap-2 text-sm">
              <button
                v-for="m in [
                  { id: 'unica', label: 'Una sola cuenta' },
                  { id: 'persona', label: 'Cada quien lo suyo' },
                  { id: 'iguales', label: 'Partes iguales' },
                  { id: 'montos', label: 'Montos a mano' },
                ]"
                :key="m.id"
                type="button"
                class="rounded-2xl px-3 py-2.5 font-semibold"
                :class="splitMode === m.id ? 'bg-brand text-white' : 'border border-ink/12'"
                @click="splitMode = m.id"
              >
                {{ m.label }}
              </button>
            </div>

            <p v-if="splitMode === 'persona'" class="mt-3 text-xs text-ink/55">
              Se divide según quién pidió cada cosa: {{ diners.join(', ') }}.
            </p>
            <div v-else-if="splitMode === 'iguales'" class="mt-3 flex items-center gap-3 text-sm">
              Entre
              <button type="button" class="h-8 w-8 rounded-full border border-ink/15" @click="equalParts = Math.max(2, equalParts - 1)">−</button>
              <b>{{ equalParts }}</b>
              <button type="button" class="h-8 w-8 rounded-full border border-ink/15" @click="equalParts = Math.min(20, equalParts + 1)">+</button>
              personas
            </div>
            <div v-else-if="splitMode === 'montos'" class="mt-3 space-y-2">
              <div v-for="(a, i) in amounts" :key="i" class="flex gap-2">
                <input v-model="a.label" :placeholder="`Nombre ${i + 1}`" class="min-w-0 flex-1 rounded-xl border border-ink/15 px-3 py-2 text-sm" />
                <input v-model.number="a.amount" type="number" min="0" placeholder="RD$" class="w-28 rounded-xl border border-ink/15 px-3 py-2 text-sm" />
              </div>
              <div class="flex items-center justify-between text-xs">
                <button type="button" class="font-bold text-brand" @click="amounts.push({ label: '', amount: 0 })">+ Otra persona</button>
                <span :class="amountsSum === totals.subtotal ? 'text-emerald-700' : 'text-red-600'">
                  {{ money(amountsSum) }} de {{ money(totals.subtotal) }} (sin propina)
                </span>
              </div>
            </div>

            <button
              type="button"
              class="btn-raise mt-4 w-full rounded-full bg-ink py-3 text-sm font-bold text-cream disabled:opacity-50"
              :disabled="working || pendingCount > 0"
              @click="makeSplit"
            >
              {{ splits.length ? 'Volver a dividir' : 'Pedir la cuenta' }}
            </button>
            <button
              v-if="!splits.length && session?.status !== 'billing'"
              type="button"
              class="mt-2 w-full text-xs font-semibold text-ink/55"
              :disabled="working"
              @click="requestBill"
            >
              Solo avisar al mesero que queremos la cuenta
            </button>
          </div>

          <!-- partes -->
          <div v-if="splits.length" class="space-y-3">
            <p class="text-xs text-ink/55">
              Paga en efectivo, tarjeta o transferencia al mesero; él marca tu parte como pagada y te llega el recibo.
            </p>
            <article v-for="s in splits" :key="s.id" class="rounded-3xl border border-ink/8 bg-white p-4">
              <div class="flex items-center justify-between">
                <h4 class="font-semibold">{{ s.label }}</h4>
                <span class="font-display text-lg font-semibold">{{ money(s.total) }}</span>
              </div>
              <p class="text-xs text-ink/50">
                Consumo {{ money(s.subtotal) }}<span v-if="s.service"> + servicio {{ money(s.service) }}</span>
                + propina {{ money(s.tip) }}
              </p>
              <div class="mt-3 flex flex-wrap gap-2">
                <span v-if="s.status === 'pagada'" class="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800">
                  <Icon icon="carbon:checkmark" :width="13" :height="13" /> Pagada
                </span>
                <template v-else>
                  <a
                    :href="whatsappLink(shareText(s))"
                    target="_blank"
                    rel="noopener"
                    class="inline-flex items-center gap-1 rounded-full bg-[#25d366] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <Icon icon="carbon:chat" :width="13" :height="13" /> Enviar por WhatsApp
                  </a>
                  <button type="button" class="rounded-full border border-ink/15 px-3 py-1.5 text-xs font-bold" @click="copyLink(s)">
                    Copiar enlace
                  </button>
                </template>
                <router-link :to="`/cuenta/${s.shareToken}`" class="rounded-full border border-ink/15 px-3 py-1.5 text-xs font-bold">
                  {{ s.status === 'pagada' ? 'Ver recibo' : 'Ver detalle' }}
                </router-link>
              </div>
            </article>
          </div>
        </section>
      </template>
    </main>

    <!-- barra del carrito -->
    <div v-if="cartCount && !finished" class="fixed inset-x-0 bottom-0 z-30 p-4">
      <button
        type="button"
        class="btn-raise mx-auto flex w-full max-w-2xl items-center justify-between rounded-full bg-ink px-6 py-4 font-bold text-cream shadow-2xl"
        @click="cartOpen = true"
      >
        <span>Ver pedido ({{ cartCount }})</span>
        <span>{{ money(cartTotal) }}</span>
      </button>
    </div>

    <!-- hoja: agregar producto -->
    <div v-if="picker" class="fixed inset-0 z-40 flex items-end bg-ink/40" @click.self="picker = null">
      <div class="mx-auto w-full max-w-2xl rounded-t-3xl bg-white p-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h3 class="font-display text-xl font-semibold">{{ picker.name }}</h3>
            <p class="text-sm text-ink/55">{{ picker.description }}</p>
          </div>
          <button type="button" aria-label="Cerrar" @click="picker = null"><Icon icon="carbon:close" :width="22" :height="22" /></button>
        </div>
        <label class="mt-4 block text-xs font-bold uppercase tracking-wider text-ink/50" for="pick-note">
          ¿Algún cambio? (opcional)
        </label>
        <input
          id="pick-note"
          v-model="pickNote"
          maxlength="200"
          placeholder="Ej. sin azúcar, menos chocolate"
          class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2.5 text-sm"
        />
        <p v-if="pickNote.trim()" class="mt-1 text-[11px] text-ink/50">El mesero confirmará si se puede hacer el cambio.</p>
        <div class="mt-5 flex items-center gap-3">
          <div class="flex items-center gap-3 rounded-full border border-ink/15 px-2 py-1">
            <button type="button" class="h-8 w-8 text-lg" @click="pickQty = Math.max(1, pickQty - 1)">−</button>
            <b>{{ pickQty }}</b>
            <button type="button" class="h-8 w-8 text-lg" @click="pickQty = Math.min(20, pickQty + 1)">+</button>
          </div>
          <button type="button" class="btn-raise flex-1 rounded-full bg-brand py-3 text-sm font-bold text-white" @click="addToCart">
            Agregar · {{ money(picker.price * pickQty) }}
          </button>
        </div>
      </div>
    </div>

    <!-- hoja: carrito -->
    <div v-if="cartOpen" class="fixed inset-0 z-40 flex items-end bg-ink/40" @click.self="cartOpen = false">
      <div class="mx-auto max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5">
        <div class="flex items-center justify-between">
          <h3 class="font-display text-xl font-semibold">Tu pedido</h3>
          <button type="button" aria-label="Cerrar" @click="cartOpen = false"><Icon icon="carbon:close" :width="22" :height="22" /></button>
        </div>
        <p class="text-xs text-ink/50">A nombre de <b>{{ diner || '—' }}</b></p>
        <ul class="mt-4 space-y-3">
          <li v-for="l in cart" :key="l.productId + l.note" class="flex items-center gap-3">
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ l.name }}</p>
              <p v-if="l.note" class="text-xs italic text-ink/55">“{{ l.note }}”</p>
            </div>
            <div class="flex items-center gap-2 rounded-full border border-ink/15 px-1">
              <button type="button" class="h-7 w-7" @click="changeQty(l, -1)">−</button>
              <b class="text-sm">{{ l.qty }}</b>
              <button type="button" class="h-7 w-7" @click="changeQty(l, 1)">+</button>
            </div>
            <span class="w-20 text-right text-sm">{{ money(l.qty * l.price) }}</span>
          </li>
        </ul>
        <input
          v-model="orderNote"
          maxlength="300"
          placeholder="Nota para todo el pedido (opcional)"
          class="mt-4 w-full rounded-xl border border-ink/15 px-3 py-2.5 text-sm"
        />
        <button
          type="button"
          class="btn-raise mt-4 flex w-full items-center justify-between rounded-full bg-ink px-6 py-4 font-bold text-cream disabled:opacity-50"
          :disabled="sending || !cart.length"
          @click="sendOrder"
        >
          <span>{{ sending ? 'Enviando…' : 'Enviar pedido' }}</span>
          <span>{{ money(cartTotal) }}</span>
        </button>
      </div>
    </div>

    <!-- nombre del comensal -->
    <div v-if="askName && state && !finished" class="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-5">
      <form class="w-full max-w-sm rounded-3xl bg-white p-6" @submit.prevent="saveName">
        <h3 class="font-display text-xl font-semibold">¡Bienvenido a la mesa {{ state.table.number }}!</h3>
        <p class="mt-1 text-sm text-ink/60">¿Cómo te llamas? Así sabremos qué pidió cada quien al dividir la cuenta.</p>
        <input
          v-model="dinerDraft"
          maxlength="40"
          required
          autofocus
          placeholder="Tu nombre"
          class="mt-4 w-full rounded-xl border border-ink/15 px-3 py-2.5"
        />
        <button type="submit" class="btn-raise mt-4 w-full rounded-full bg-brand py-3 text-sm font-bold text-white">Continuar</button>
      </form>
    </div>
  </div>
</template>

<style scoped>
/* estrellas de "¿Qué tal estuvo?": al pasar se encienden hasta la que señalas */
.star-pick:hover,
.star-pick:has(~ .star-pick:hover) {
  color: #fbbf24;
}
</style>
