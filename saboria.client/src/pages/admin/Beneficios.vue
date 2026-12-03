<script setup>
/** Cupones: automáticos (meta de sellos) y regalos del dueño a un cliente. */
import { computed, onMounted, ref } from 'vue'
import { api } from '../../services/api.js'
import { confirmAction } from '../../stores/confirm.js'
import { notify } from '../../stores/toasts.js'
import { formatDate } from '../../utils/format.js'

const coupons = ref([])
const users = ref([])
const filter = ref('activo')

async function load() {
  try {
    const [c, u] = await Promise.all([api.get('/admin/coupons'), api.get('/admin/users')])
    coupons.value = c
    users.value = u.filter((x) => x.role === 'cliente' && x.isActive)
  } catch (e) {
    notify('error', e.message)
  }
}
onMounted(load)

const list = computed(() => coupons.value.filter((c) => filter.value === 'todos' || c.status === filter.value))

const form = ref({ userId: null, title: '', description: '', expiresAt: '' })
const userQuery = ref('')
const userMatches = computed(() => {
  const q = userQuery.value.trim().toLowerCase()
  if (!q) return []
  return users.value.filter((u) => `${u.fullName} ${u.email}`.toLowerCase().includes(q)).slice(0, 6)
})
function chooseUser(u) {
  form.value.userId = u.id
  userQuery.value = `${u.fullName} · ${u.email}`
}

async function create() {
  if (!form.value.userId) return notify('error', 'Elige un cliente')
  if (!(await confirmAction(`¿Regalar el cupón "${form.value.title}"${userQuery.value ? ` a ${userQuery.value}` : ''}?`, 'Regalar cupón', 'Regalar', 'carbon:gift'))) return
  try {
    await api.post('/admin/coupons', {
      userId: form.value.userId,
      title: form.value.title,
      description: form.value.description || undefined,
      expiresAt: form.value.expiresAt ? new Date(`${form.value.expiresAt}T23:59:00`).toISOString() : undefined,
    })
    notify('ok', 'Cupón regalado. El cliente lo ve en "Mis beneficios".')
    form.value = { userId: null, title: '', description: '', expiresAt: '' }
    userQuery.value = ''
    await load()
  } catch (e) {
    notify('error', e.message)
  }
}

async function setStatus(c, status) {
  const verb = { usado: 'marcar como usado', anulado: 'anular', activo: 'reactivar' }[status] || `cambiar a "${status}"`
  if (!(await confirmAction(`¿Seguro que quieres ${verb} el cupón ${c.code}?`, 'Cambiar cupón', 'Confirmar', 'carbon:ticket'))) return
  try {
    await api.put(`/admin/coupons/${c.id}`, { status })
    c.status = status
  } catch (e) {
    notify('error', e.message)
  }
}
</script>

<template>
  <div>
    <div class="flex items-center gap-3">
      <span class="grid h-11 w-11 place-items-center rounded-2xl bg-brand/10 text-brand">
        <Icon icon="carbon:gift" :width="22" :height="22" />
      </span>
      <div>
        <h2 class="font-display text-xl font-semibold leading-tight">Beneficios y cupones</h2>
        <p class="text-xs text-ink/50">
          La meta de sellos y el premio se configuran en "Textos del sitio" → Fidelidad.
        </p>
      </div>
    </div>

    <div class="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
      <section>
        <div class="flex gap-1">
          <button
            v-for="f in ['activo', 'usado', 'vencido', 'todos']"
            :key="f"
            type="button"
            class="rounded-full px-4 py-1.5 text-sm font-bold capitalize"
            :class="filter === f ? 'bg-ink text-cream' : 'bg-white text-ink/60'"
            @click="filter = f"
          >
            {{ f }}
          </button>
        </div>
        <ul class="mt-4 space-y-2">
          <li v-for="c in list" :key="c.id" class="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 text-sm">
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ c.title }} <span class="font-mono text-xs text-ink/50">{{ c.code }}</span></p>
              <p class="text-xs text-ink/50">
                {{ c.user.fullName }} · {{ c.source === 'sellos' ? 'por sellos' : 'regalo' }} · {{ formatDate(c.createdAt) }}
                <span v-if="c.expiresAt"> · vence {{ formatDate(c.expiresAt) }}</span>
              </p>
            </div>
            <span class="rounded-full bg-ink/5 px-2.5 py-1 text-[11px] font-bold capitalize">{{ c.status }}</span>
            <button v-if="c.status === 'activo'" type="button" class="text-xs font-bold text-ink/60" @click="setStatus(c, 'usado')">Marcar usado</button>
            <button v-else type="button" class="text-xs font-bold text-ink/60" @click="setStatus(c, 'activo')">Reactivar</button>
          </li>
          <li v-if="!list.length" class="py-8 text-center text-sm text-ink/40">No hay cupones aquí.</li>
        </ul>
      </section>

      <form class="rounded-3xl border border-ink/10 bg-white p-5 text-sm" @submit.prevent="create">
        <h3 class="font-display text-lg font-semibold">Regalar un beneficio</h3>
        <label class="mt-3 block">
          <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Cliente</span>
          <input v-model="userQuery" placeholder="Buscar por nombre o correo" class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2" @input="form.userId = null" />
        </label>
        <ul v-if="userMatches.length && !form.userId" class="mt-1 rounded-xl border border-ink/10">
          <li v-for="u in userMatches" :key="u.id">
            <button type="button" class="w-full px-3 py-2 text-left hover:bg-cream" @click="chooseUser(u)">{{ u.fullName }} <span class="text-xs text-ink/50">{{ u.email }}</span></button>
          </li>
        </ul>
        <label class="mt-3 block">
          <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Beneficio</span>
          <input v-model="form.title" required maxlength="120" placeholder="Ej. Postre gratis por tu cumpleaños" class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2" />
        </label>
        <label class="mt-3 block">
          <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Detalle (opcional)</span>
          <input v-model="form.description" maxlength="300" class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2" />
        </label>
        <label class="mt-3 block">
          <span class="text-[11px] font-bold uppercase tracking-wider text-ink/45">Vence (opcional)</span>
          <input v-model="form.expiresAt" type="date" class="mt-1 w-full rounded-xl border border-ink/15 px-3 py-2" />
        </label>
        <button type="submit" class="btn-raise mt-4 w-full rounded-full bg-ink py-2.5 font-bold text-cream">Regalar cupón</button>
      </form>
    </div>
  </div>
</template>
