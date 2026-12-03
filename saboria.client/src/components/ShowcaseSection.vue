<script setup>
/** Vitrina del día (foto que sube el personal) + acceso al plano de mesas. */
import { siteTexts } from '../data/products.js'
import { formatDate } from '../utils/format.js'
</script>

<template>
  <section class="bg-cream pb-6">
    <div class="mx-auto grid max-w-7xl gap-5 px-5 sm:px-8 md:grid-cols-[1.4fr_1fr]">
      <div v-if="siteTexts.showcaseImageUrl" class="overflow-hidden rounded-3xl border border-ink/8 bg-white">
        <img :src="siteTexts.showcaseImageUrl" alt="La vitrina de hoy" class="h-64 w-full object-cover" />
        <div class="p-5">
          <span class="text-[11px] font-bold uppercase tracking-[0.16em] text-brand">La vitrina de hoy</span>
          <p v-if="siteTexts.showcaseNote" class="mt-1 text-sm text-ink/70">{{ siteTexts.showcaseNote }}</p>
          <p v-if="siteTexts.showcaseUpdatedAt" class="mt-1 text-xs text-ink/40">Actualizada {{ formatDate(siteTexts.showcaseUpdatedAt) }}</p>
        </div>
      </div>
      <router-link
        to="/plano"
        class="flex flex-col justify-between rounded-3xl bg-ink p-6 text-cream transition-transform hover:-translate-y-1"
        :class="siteTexts.showcaseImageUrl ? '' : 'md:col-span-2'"
      >
        <span class="text-[11px] font-bold uppercase tracking-[0.16em] text-cream/55">En vivo</span>
        <p class="mt-2 font-display text-2xl font-semibold">¿Hay mesa libre ahora?</p>
        <p class="mt-1 text-sm text-cream/65">Mira el plano del local con las mesas libres y ocupadas antes de venir.</p>
        <span class="mt-4 font-bold text-brand">Ver el plano →</span>
      </router-link>
    </div>
  </section>
</template>
