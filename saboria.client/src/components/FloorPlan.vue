<script setup>
/**
 * Plano 2D del local (vista desde arriba). Misma distribución y mismas reglas
 * que el 3D (utils/floorLayout.js): interior + terraza separadas por una pared
 * con puerta, mostrador en la esquina, y las mesas no salen de su área, no se
 * meten en el mostrador ni se enciman.
 *
 * posX/posY (0..100) = CENTRO de la mesa en % del local.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { W, D, WALL_X, DOOR, COUNTER, PLANTS, areaOf, tableDims, placeOf, dragTo, mToPct } from '../utils/floorLayout.js'

const props = defineProps({
  tables: { type: Array, required: true },
  editable: { type: Boolean, default: false },
  selectedId: { type: [Number, null], default: null },
  statusOf: { type: Function, default: (t) => (t.occupied ? 'ocupada' : 'libre') },
  captionOf: { type: Function, default: null },
})
const emit = defineEmits(['select', 'move'])

const STATUS = {
  libre: { ring: '#10b981', soft: 'rgba(16,185,129,.14)' },
  ocupada: { ring: '#f43f5e', soft: 'rgba(244,63,94,.14)' },
  alerta: { ring: '#f59e0b', soft: 'rgba(245,158,11,.22)' },
  cuenta: { ring: '#0ea5e9', soft: 'rgba(14,165,233,.16)' },
  listo: { ring: '#8b5cf6', soft: 'rgba(139,92,246,.18)' },
  inactiva: { ring: '#9ca3af', soft: 'rgba(156,163,175,.15)' },
  nocabe: { ring: '#dc2626', soft: 'rgba(220,38,38,.18)' }, // editor: no cabe en su área
}

const board = ref(null)
const pxm = ref(40) // píxeles por metro
let ro
onMounted(() => {
  pxm.value = board.value.clientWidth / W
  ro = new ResizeObserver(() => {
    if (board.value) pxm.value = board.value.clientWidth / W
  })
  ro.observe(board.value)
})
onBeforeUnmount(() => ro?.disconnect())

const zones = computed(() => [...new Set(props.tables.map((t) => t.zone))])
const FABRICS = ['#b45f45', '#2f6f6a', '#6b5ca5', '#a6436b', '#47704b']
const fabricOfZone = (z) => FABRICS[Math.max(0, zones.value.indexOf(z)) % FABRICS.length]

// metros → % del plano
const px = (m) => (m / W) * 100
const pz = (m) => (m / D) * 100

/** Posición mostrada (corregida) de cada mesa, en metros. */
const live = ref({}) // id → {x,z} mientras se arrastra
const pos = (t) => live.value[t.id] || placeOf(t)

/** Sillas: centro relativo (m) y giro. */
function chairs(t) {
  const { halfW, halfD, r } = tableDims(t)
  const n = Math.max(1, Math.min(t.seats, 14))
  const gap = 0.32
  if (t.shape === 'round') {
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + Math.PI / 2
      return { x: Math.cos(a) * (r + gap), z: Math.sin(a) * (r + gap), rot: (a * 180) / Math.PI - 90 }
    })
  }
  const order = t.shape === 'rect' ? ['s', 'n', 's', 'n', 's', 'n', 's', 'n', 'e', 'w'] : ['s', 'n', 'e', 'w']
  const counts = { n: 0, s: 0, e: 0, w: 0 }
  for (let i = 0; i < n; i++) counts[order[i % order.length]]++
  const along = (k, len) => Array.from({ length: k }, (_, i) => -len / 2 + (len * (i + 1)) / (k + 1))
  return [
    ...along(counts.s, halfW * 2).map((x) => ({ x, z: halfD + gap, rot: 0 })),
    ...along(counts.n, halfW * 2).map((x) => ({ x, z: -halfD - gap, rot: 180 })),
    ...along(counts.e, halfD * 2).map((z) => ({ x: halfW + gap, z, rot: -90 })),
    ...along(counts.w, halfD * 2).map((z) => ({ x: -halfW - gap, z, rot: 90 })),
  ]
}

// ------------------------------------------------------------- arrastre
let drag = null
function toMeters(e) {
  const r = board.value.getBoundingClientRect()
  return { x: ((e.clientX - r.left) / r.width) * W, z: ((e.clientY - r.top) / r.height) * D }
}
function onDown(e, t) {
  if (!props.editable) return
  e.preventDefault()
  const m = toMeters(e)
  const p = pos(t)
  drag = { t, offX: m.x - p.x, offZ: m.z - p.z, startX: e.clientX, startY: e.clientY, moved: false }
  board.value.setPointerCapture(e.pointerId)
}
function onMove(e) {
  if (!drag) return
  if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 3) drag.moved = true
  if (!drag.moved) return
  const m = toMeters(e)
  const others = props.tables.filter((o) => o.id !== drag.t.id).map((o) => ({ t: o, ...pos(o) }))
  const q = dragTo(drag.t, m.x - drag.offX, m.z - drag.offZ, pos(drag.t), others)
  live.value = { ...live.value, [drag.t.id]: q }
  emit('move', { id: drag.t.id, ...mToPct(q.x, q.z) })
}
function onUp(e) {
  if (!drag) return
  board.value.releasePointerCapture?.(e.pointerId)
  if (!drag.moved) emit('select', drag.t)
  const rest = { ...live.value }
  delete rest[drag.t.id]
  live.value = rest
  drag = null
}
function onClick(t) {
  if (!props.editable) emit('select', t)
}

const terraceZone = computed(() => zones.value.find((z) => areaOf(z) === 'terraza') || 'Terraza')
const interiorZones = computed(() => {
  const z = zones.value.filter((x) => areaOf(x) === 'interior')
  return z.length ? z : ['Interior']
})
const woodBg =
  'repeating-linear-gradient(0deg, rgba(120,80,45,.16) 0 1px, transparent 1px 22px), repeating-linear-gradient(90deg, rgba(120,80,45,.07) 0 1px, transparent 1px 120px), linear-gradient(180deg,#ecd6b6,#e0c49e)'
const tileBg = 'linear-gradient(rgba(110,90,70,.3) 1px, transparent 1px), linear-gradient(90deg, rgba(110,90,70,.3) 1px, transparent 1px)'
</script>

<template>
  <div
    ref="board"
    class="relative w-full touch-none select-none overflow-hidden rounded-3xl border border-ink/10 bg-[#cdbba3]"
    :style="{ aspectRatio: `${W} / ${D}` }"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
  >
    <!-- pisos: madera adentro, baldosa afuera -->
    <div class="absolute inset-y-0 left-0" :style="{ width: `${px(WALL_X)}%`, backgroundColor: '#e7cfae', backgroundImage: woodBg }" />
    <div
      class="absolute inset-y-0 right-0"
      :style="{ width: `${100 - px(WALL_X)}%`, backgroundColor: '#cdbba3', backgroundImage: tileBg, backgroundSize: `${pxm * 1.2}px ${pxm * 1.2}px` }"
    />
    <!-- baranda de la terraza -->
    <div
      class="pointer-events-none absolute bottom-[4px] right-[4px] top-[4px] rounded-r-[18px] border-[3px] border-l-0 border-[#2f2a26]/60"
      :style="{ left: `${px(WALL_X)}%` }"
    />

    <!-- paredes del interior (fondo e izquierda) con ventanas -->
    <div class="absolute left-0 top-0 h-[7px] bg-[#f6efe4] shadow-[0_3px_8px_-3px_rgba(36,26,23,.4)]" :style="{ width: `${px(WALL_X)}%` }" />
    <div class="absolute left-0 top-0 h-full w-[7px] bg-[#f6efe4] shadow-[3px_0_8px_-3px_rgba(36,26,23,.4)]" />
    <div v-for="x in [WALL_X * 0.5, WALL_X * 0.8]" :key="x" class="absolute top-0 h-[7px] bg-sky-200" :style="{ left: `${px(x - 0.95)}%`, width: `${px(1.9)}%` }" />

    <!-- pared interior / terraza (vidrio) con puerta -->
    <div
      class="absolute top-0 border-x-2 border-[#f6efe4] bg-sky-100"
      :style="{ left: `calc(${px(WALL_X)}% - 4px)`, width: '8px', height: `${pz(DOOR.z0)}%` }"
    />
    <div
      class="absolute bottom-0 border-x-2 border-[#f6efe4] bg-sky-100"
      :style="{ left: `calc(${px(WALL_X)}% - 4px)`, width: '8px', height: `${100 - pz(DOOR.z1)}%` }"
    />
    <div
      class="pointer-events-none absolute border-2 border-l-0 border-dashed border-ink/25"
      :style="{
        left: `${px(WALL_X)}%`,
        top: `${pz(DOOR.z0)}%`,
        width: `${(DOOR.z1 - DOOR.z0) * pxm * 0.55}px`,
        height: `${pz(DOOR.z1 - DOOR.z0)}%`,
        borderRadius: '0 999px 999px 0',
      }"
    />

    <!-- mostrador -->
    <div
      class="pointer-events-none absolute overflow-hidden rounded-br-2xl shadow-[0_6px_14px_-6px_rgba(36,26,23,.6)]"
      :style="{
        left: '7px',
        top: '7px',
        width: `calc(${px(COUNTER.x1 - 0.1)}% - 7px)`,
        height: `calc(${pz(COUNTER.z1 - 0.05)}% - 7px)`,
        background: 'linear-gradient(180deg, #6b4a30 0 64%, var(--color-brand) 64%)',
      }"
    >
      <span class="absolute left-[8%] top-[16%] h-[34%] w-[36%] rounded bg-sky-100/85 ring-1 ring-white/70" title="Vitrina" />
      <span class="absolute left-[52%] top-[18%] h-[28%] w-[16%] rounded bg-zinc-300" title="Cafetera" />
      <span class="absolute bottom-[6%] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-white/95 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.14em] text-ink">
        Mostrador
      </span>
    </div>

    <!-- plantas -->
    <span
      v-for="(p, i) in PLANTS"
      :key="i"
      class="pointer-events-none absolute rounded-full shadow-[0_3px_6px_rgba(36,26,23,.35)]"
      :style="{
        left: `${px(p.x)}%`,
        top: `${pz(p.z)}%`,
        width: `${pxm * 0.7}px`,
        height: `${pxm * 0.7}px`,
        transform: 'translate(-50%,-50%)',
        background: 'radial-gradient(circle at 35% 35%, #6fae6a, #3f7d4e 60%, #2d5a38)',
      }"
    />

    <!-- nombres de las áreas -->
    <div class="pointer-events-none absolute bottom-2 left-3 z-10 flex flex-wrap gap-1.5">
      <span
        v-for="z in interiorZones"
        :key="z"
        class="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-ink/60 shadow-sm"
      >
        <span class="h-2 w-2 rounded-full" :style="{ background: fabricOfZone(z) }" />{{ z }}
      </span>
    </div>
    <span
      class="pointer-events-none absolute bottom-2 z-10 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-ink/60 shadow-sm"
      :style="{ left: `calc(${px(WALL_X)}% + 12px)` }"
    >
      <span class="h-2 w-2 rounded-full" :style="{ background: fabricOfZone(terraceZone) }" />{{ terraceZone }}
    </span>

    <!-- mesas -->
    <div
      v-for="t in tables"
      :key="t.id"
      class="absolute"
      :class="editable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'"
      :style="{
        left: `${px(pos(t).x)}%`,
        top: `${pz(pos(t).z)}%`,
        width: `${tableDims(t).halfW * 2 * pxm}px`,
        height: `${tableDims(t).halfD * 2 * pxm}px`,
        transform: 'translate(-50%, -50%)',
        zIndex: selectedId === t.id ? 5 : 1,
      }"
      role="button"
      tabindex="0"
      :aria-label="`Mesa ${t.number}, ${t.seats} personas`"
      @pointerdown="onDown($event, t)"
      @click="onClick(t)"
      @keydown.enter="emit('select', t)"
    >
      <!-- halo de estado (envuelve mesa + sillas) -->
      <span
        class="pointer-events-none absolute"
        :class="['alerta', 'listo', 'nocabe'].includes(statusOf(t)) ? 'animate-pulse' : ''"
        :style="{
          inset: `-${0.6 * pxm}px`,
          borderRadius: t.shape === 'rect' ? `${0.5 * pxm}px` : '9999px',
          background: (STATUS[statusOf(t)] || STATUS.libre).soft,
          border: `2px solid ${(STATUS[statusOf(t)] || STATUS.libre).ring}`,
          opacity: selectedId === t.id ? 1 : 0.75,
        }"
      />
      <!-- sillas -->
      <span
        v-for="(c, i) in chairs(t)"
        :key="i"
        class="pointer-events-none absolute"
        :style="{
          left: '50%',
          top: '50%',
          width: `${0.44 * pxm}px`,
          height: `${0.42 * pxm}px`,
          transform: `translate(-50%, -50%) translate(${c.x * pxm}px, ${c.z * pxm}px) rotate(${c.rot}deg)`,
        }"
      >
        <span class="absolute inset-x-0 top-0 h-[72%] rounded-[30%] shadow-[0_2px_3px_rgba(36,26,23,.35)]" :style="{ background: fabricOfZone(t.zone) }" />
        <span class="absolute inset-x-[4%] bottom-0 h-[30%] rounded-[3px] bg-[#5a3a22]" />
      </span>
      <!-- mesa -->
      <span
        class="pointer-events-none absolute inset-0 grid place-items-center text-center shadow-[0_8px_14px_-6px_rgba(36,26,23,.55)]"
        :class="t.shape === 'round' ? 'rounded-full' : 'rounded-[18%]'"
        :style="{
          background: 'radial-gradient(120% 120% at 30% 25%, #c99263 0%, #a8703f 55%, #8a5a31 100%)',
          border: '2px solid #7a4b26',
          outline: selectedId === t.id ? '3px solid #241a17' : 'none',
          outlineOffset: '3px',
        }"
      >
        <b class="font-display leading-none text-[#fffaf3] drop-shadow" :class="pxm < 30 ? 'text-sm' : 'text-lg'">{{ t.number }}</b>
      </span>
      <!-- etiqueta fuera de la mesa, sobre el borde de abajo del halo (nunca se corta) -->
      <span
        v-if="pxm >= 24"
        class="pointer-events-none absolute left-1/2 z-10 max-w-[150px] -translate-x-1/2 -translate-y-1/2 truncate whitespace-nowrap rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-semibold text-ink/75 shadow-[0_2px_6px_-2px_rgba(36,26,23,.45)] ring-1 ring-ink/10"
        :style="{ top: `calc(100% + ${0.6 * pxm}px)` }"
      >
        {{ captionOf ? captionOf(t) : `${t.seats} pers.` }}
      </span>
    </div>
  </div>
</template>
