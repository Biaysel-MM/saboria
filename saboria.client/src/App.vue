<script setup>
import ScrollTopButton from './components/ScrollTopButton.vue'
import ToastHost from './components/admin/ToastHost.vue'
import ConfirmModal from './components/admin/ConfirmModal.vue'
</script>

<template>
  <router-view />
  <ScrollTopButton />
  <ToastHost />
  <ConfirmModal />
</template>
