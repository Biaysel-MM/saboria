<script setup>
import SiteHeader from '../components/SiteHeader.vue'
import HeroCarousel from '../components/HeroCarousel.vue'
import MenuCards from '../components/MenuCards.vue'
import ShowcaseSection from '../components/ShowcaseSection.vue'
import CategoriesSection from '../components/CategoriesSection.vue'
import SiteFooter from '../components/SiteFooter.vue'
import ReviewsModal from '../components/ReviewsModal.vue'
</script>

<template>
  <SiteHeader />
  <main>
    <HeroCarousel />
    <MenuCards />
    <ShowcaseSection />
    <CategoriesSection />
  </main>
  <SiteFooter />

  <!-- reseñas + avisos del sitio público -->
  <ReviewsModal />
</template>
