<script setup>
/** Panel del personal (/personal): mesero, cocina/barra y caja. */
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth, getAuthToken } from '../../stores/auth.js'
import { notify } from '../../stores/toasts.js'
import { ROLE_LABELS, isStaffRole } from '../../utils/floor.js'

const route = useRoute()
const router = useRouter()
const { user, loading, isAuthenticated, signOut } = useAuth()

watch(
  [isAuthenticated, loading],
  ([auth, l]) => {
    if (!l && !auth && !getAuthToken()) {
      router.replace({ path: '/login', query: { redirect: route.fullPath } })
    }
  },
  { immediate: true },
)
watch(
  user,
  (u) => {
    if (u && !isStaffRole(u.role)) {
      notify('error', 'Esta sección es solo para el personal del local')
      router.replace('/')
    }
  },
  { immediate: true },
)

const ALL = [
  { to: '/personal/salon', icon: 'carbon:table', label: 'Salón', roles: ['mesero', 'caja'] },
  { to: '/personal/cocina', icon: 'carbon:fire', label: 'Cocina / barra', roles: ['cocina', 'mesero'] },
  { to: '/personal/mostrador', icon: 'carbon:store', label: 'Mostrador', roles: ['caja', 'mesero'] },
  { to: '/personal/disponibilidad', icon: 'carbon:task', label: 'Disponible hoy', roles: ['mesero', 'cocina', 'caja'] },
]
const nav = computed(() =>
  ALL.filter((n) => user.value?.role === 'admin' || n.roles.includes(user.value?.role)),
)

function logout() {
  signOut()
  router.replace('/login')
}
</script>

<template>
  <div class="min-h-screen bg-cream text-ink">
    <header class="sticky top-0 z-30 border-b border-ink/10 bg-white">
      <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div class="flex items-center gap-3">
          <span class="grid h-10 w-10 place-items-center rounded-2xl bg-brand text-white">
            <Icon icon="carbon:restaurant" :width="20" :height="20" />
          </span>
          <div>
            <p class="font-display text-lg font-semibold leading-tight">Personal</p>
            <p class="text-xs text-ink/50">{{ user?.fullName }} · {{ ROLE_LABELS[user?.role] }}</p>
          </div>
        </div>
        <nav class="flex flex-wrap gap-1">
          <router-link
            v-for="n in nav"
            :key="n.to"
            :to="n.to"
            class="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors"
            :class="route.path.startsWith(n.to) ? 'bg-ink text-cream' : 'text-ink/60 hover:bg-cream'"
          >
            <Icon :icon="n.icon" :width="15" :height="15" /> {{ n.label }}
          </router-link>
          <router-link
            v-if="user?.role === 'admin'"
            to="/admin/panel"
            class="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold text-ink/60 hover:bg-cream"
          >
            <Icon icon="carbon:dashboard" :width="15" :height="15" /> Admin
          </router-link>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-full border border-ink/15 px-3.5 py-2 text-sm font-semibold text-ink/70"
            @click="logout"
          >
            <Icon icon="carbon:logout" :width="15" :height="15" /> Salir
          </button>
        </nav>
      </div>
    </header>
    <main class="mx-auto max-w-7xl px-4 py-6">
      <router-view v-if="user" />
      <p v-else class="py-20 text-center text-ink/45">Cargando…</p>
    </main>
  </div>
</template>
