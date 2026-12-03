<script setup>
/**
 * Plano del local con selector de vista: 3D (three.js, carga diferida) o 2D.
 * Recuerda la preferencia; si el equipo no soporta WebGL cae al 2D.
 * Mismas props/eventos que FloorPlan y FloorPlan3D.
 */
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import FloorPlan from './FloorPlan.vue'
import { arrange, mToPct, setFloorSize, sizeFromSettings } from '../utils/floorLayout.js'
import { siteTexts } from '../data/products.js'

const FloorPlan3D = defineAsyncComponent(() => import('./FloorPlan3D.vue'))

const props = defineProps({
  tables: { type: Array, required: true },
  editable: { type: Boolean, default: false },
  selectedId: { type: [Number, null], default: null },
  statusOf: { type: Function, default: undefined },
  captionOf: { type: Function, default: undefined },
  /** Tamaño del local a mostrar ({interiorW, terraceW, depth}); por defecto, el guardado. */
  size: { type: Object, default: null },
})
const emit = defineEmits(['select', 'move'])

// Tamaño del local: se aplica al módulo compartido ANTES de pintar; al cambiar,
// los planos se vuelven a montar (key) para reconstruir paredes y piso.
const sizeKey = computed(() => {
  const s = props.size || sizeFromSettings(siteTexts)
  setFloorSize(s)
  return [s.interiorW, s.terraceW, s.depth].join('x')
})

// Editor: las mesas que no caben en su área se pintan en rojo ("No cabe").
const overflowIds = ref(new Set())
const statusFn = computed(() => {
  const base = props.statusOf
  if (!props.editable || !overflowIds.value.size) return base
  return (t) => (overflowIds.value.has(t.id) ? 'nocabe' : base ? base(t) : 'libre')
})

// En el editor: si una mesa guardada quedó fuera de su área (p. ej. una mesa de
// terraza dentro del salón, encima del mostrador o encimada con otra) se acomoda y se avisa con
// "Guardar plano" para que el cambio quede guardado.
watch(
  () => props.editable && sizeKey.value + '|' + props.tables.map((t) => [t.id, t.posX, t.posY, t.zone, t.seats, t.shape].join(',')).join(';'),
  (on) => {
    if (!on) return
    const fixed = arrange(props.tables)
    overflowIds.value = new Set(props.tables.filter((t) => fixed[t.id].overflow).map((t) => t.id))
    for (const t of props.tables) {
      const p = mToPct(fixed[t.id].x, fixed[t.id].z)
      if (fixed[t.id].overflow) continue // no se mueve: se avisa en rojo
      if (Math.abs(p.posX - t.posX) > 0.3 || Math.abs(p.posY - t.posY) > 0.3) emit('move', { id: t.id, ...p })
    }
  },
  { immediate: true },
)

const KEY = 'saboria_floor_view'
const mode = ref(localStorage.getItem(KEY) || '3d')
function setMode(m) {
  mode.value = m
  localStorage.setItem(KEY, m)
}
</script>

<template>
  <div>
    <div class="mb-2 flex justify-end">
      <div class="inline-flex gap-1 rounded-full border border-ink/10 bg-white p-1 text-xs font-bold">
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded-full px-3 py-1.5"
          :class="mode === '3d' ? 'bg-ink text-cream' : 'text-ink/60'"
          @click="setMode('3d')"
        >
          <Icon icon="carbon:cube" :width="13" :height="13" /> 3D
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded-full px-3 py-1.5"
          :class="mode === '2d' ? 'bg-ink text-cream' : 'text-ink/60'"
          @click="setMode('2d')"
        >
          <Icon icon="carbon:grid" :width="13" :height="13" /> Plano
        </button>
      </div>
    </div>
    <FloorPlan3D
      v-if="mode === '3d'"
      :key="'3d' + sizeKey"
      :tables="tables"
      :editable="editable"
      :selected-id="selectedId"
      v-bind="{ ...(statusFn ? { statusOf: statusFn } : {}), ...(captionOf ? { captionOf } : {}) }"
      @select="emit('select', $event)"
      @move="emit('move', $event)"
      @unsupported="setMode('2d')"
    />
    <FloorPlan
      v-else
      :tables="tables"
      :editable="editable"
      :selected-id="selectedId"
      v-bind="{ ...(statusFn ? { statusOf: statusFn } : {}), ...(captionOf ? { captionOf } : {}) }"
      @select="emit('select', $event)"
      @move="emit('move', $event)"
    />
  </div>
</template>
