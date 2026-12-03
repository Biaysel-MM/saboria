import { createRouter, createWebHistory } from 'vue-router'
import { getAuthToken, getSessionRole } from '../stores/auth.js'
import { notify } from '../stores/toasts.js'
import { homeFor, isStaffRole } from '../utils/floor.js'

/**
 * Espera a que exista el elemento de un ancla (hasta ~1s). Hace falta para
 * los enlaces que saltan a una sección de la home desde otra ruta: la home se
 * carga de forma diferida y su sección todavía no existe en el primer frame.
 */
function waitForElement(selector, attempts = 20) {
  return new Promise((resolve) => {
    let tries = 0
    const tick = () => {
      const el = document.querySelector(selector)
      if (el || tries++ >= attempts) return resolve(el)
      requestAnimationFrame(tick)
    }
    tick()
  })
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('../pages/Home.vue') },

    {
      path: '/login',
      name: 'login',
      component: () => import('../pages/Login.vue'),
      meta: { guest: true },
    },
    {
      path: '/registro',
      name: 'registro',
      component: () => import('../pages/Registro.vue'),
      meta: { guest: true },
    },
    {
      path: '/verificar',
      name: 'verificar',
      component: () => import('../pages/Verificar.vue'),
    },
    {
      // lista completa de reseñas de un producto (URL compartible)
      path: '/producto/:id',
      name: 'producto',
      component: () => import('../pages/ProductoReviews.vue'),
    },

    // ---- flujo del local (cliente)
    {
      // QR impreso en cada mesa
      path: '/mesa/:token',
      name: 'mesa',
      component: () => import('../pages/Mesa.vue'),
    },
    {
      // parte de la cuenta compartida por WhatsApp / recibo
      path: '/cuenta/:token',
      name: 'cuenta',
      component: () => import('../pages/Cuenta.vue'),
    },
    {
      path: '/plano',
      name: 'plano',
      component: () => import('../pages/Plano.vue'),
    },
    {
      // TV/tablet del mostrador: números listos
      path: '/pantalla',
      name: 'pantalla',
      component: () => import('../pages/Pantalla.vue'),
    },
    {
      path: '/mis-beneficios',
      name: 'beneficios',
      component: () => import('../pages/Beneficios.vue'),
      meta: { requiresAuth: true },
    },

    // ---- panel del personal (mesero, cocina/barra, caja)
    {
      path: '/personal',
      component: () => import('../components/staff/StaffLayout.vue'),
      meta: { requiresAuth: true, requiresStaff: true },
      children: [
        { path: '', redirect: { path: '/personal/salon' } },
        { path: 'salon', name: 'personal-salon', component: () => import('../pages/staff/Salon.vue') },
        { path: 'cocina', name: 'personal-cocina', component: () => import('../pages/staff/Cocina.vue') },
        { path: 'mostrador', name: 'personal-mostrador', component: () => import('../pages/staff/Mostrador.vue') },
        {
          path: 'disponibilidad',
          name: 'personal-disponibilidad',
          component: () => import('../pages/staff/Disponibilidad.vue'),
        },
      ],
    },

    {
      path: '/admin/login',
      name: 'admin-login',
      component: () => import('../pages/admin/Login.vue'),
      meta: { guest: true },
    },
    {
      path: '/admin',
      component: () => import('../components/admin/AdminLayout.vue'),
      meta: { requiresAuth: true, requiresAdmin: true },
      children: [
        {
          path: '',
          redirect: { path: '/admin/productos' },
        },
        {
          path: 'panel',
          name: 'admin-panel',
          component: () => import('../pages/admin/Metricas.vue'),
        },
        {
          path: 'mesas',
          name: 'admin-mesas',
          component: () => import('../pages/admin/Mesas.vue'),
        },
        {
          path: 'beneficios',
          name: 'admin-beneficios',
          component: () => import('../pages/admin/Beneficios.vue'),
        },
        {
          path: 'productos',
          name: 'admin-productos',
          component: () => import('../pages/admin/Catalogo.vue'),
        },
        {
          // misma vista, pero a la sección de categorías
          path: 'categorias',
          name: 'admin-categorias',
          component: () => import('../pages/admin/Catalogo.vue'),
        },
        {
          path: 'productos/nuevo',
          name: 'admin-producto-nuevo',
          component: () => import('../pages/admin/ProductoForm.vue'),
        },
        {
          path: 'productos/:id/editar',
          name: 'admin-producto-editar',
          component: () => import('../pages/admin/ProductoForm.vue'),
        },
        {
          path: 'categorias/nueva',
          name: 'admin-categoria-nueva',
          component: () => import('../pages/admin/CategoriaForm.vue'),
        },
        {
          path: 'categorias/:id/editar',
          name: 'admin-categoria-editar',
          component: () => import('../pages/admin/CategoriaForm.vue'),
        },
        {
          path: 'textos',
          name: 'admin-textos',
          component: () => import('../pages/admin/Textos.vue'),
        },
        {
          path: 'comentarios',
          name: 'admin-comentarios',
          component: () => import('../pages/admin/Comentarios.vue'),
        },
        {
          path: 'usuarios',
          name: 'admin-usuarios',
          component: () => import('../pages/admin/Usuarios.vue'),
        },
      ],
    },

    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.hash) {
      // La sección destino puede venir de otra ruta (p. ej. /producto/1 →
      // /#menu), así que su componente aún no está montado: se espera a que
      // aparezca en el DOM antes de intentar el scroll.
      return waitForElement(to.hash).then((el) =>
        el ? { el, behavior: 'smooth', top: 96 } : { top: 0 },
      )
    }
    return { top: 0 }
  },
})

/**
 * Sin token no entras al panel; con token no vuelves al login.
 * El rol se comprueba solo si la sesión ya se cargó (si el backend está
 * caído no se echa al usuario: el panel muestra su banner de reintento).
 */
router.beforeEach((to) => {
  const token = getAuthToken()
  const role = getSessionRole()
  const needsAuth = to.matched.some((r) => r.meta.requiresAuth)
  const needsAdmin = to.matched.some((r) => r.meta.requiresAdmin)
  const needsStaff = to.matched.some((r) => r.meta.requiresStaff)

  if (needsAuth && !token) {
    // El panel conserva su propio login; las rutas públicas usan /login.
    return {
      path: to.path.startsWith('/admin') ? '/admin/login' : '/login',
      query: { redirect: to.fullPath },
    }
  }
  if (needsAuth && role && needsAdmin && role !== 'admin') {
    notify('error', 'No tienes acceso al panel de administración')
    return { path: isStaffRole(role) ? homeFor(role) : '/' }
  }
  if (needsAuth && role && needsStaff && !isStaffRole(role)) {
    notify('error', 'Esta sección es solo para el personal del local')
    return { path: '/' }
  }
  if (to.meta.guest && token && role) {
    return { path: homeFor(role) }
  }
})
