<script setup>
import { onMounted } from "vue";
import AppHeader from "./components/AppHeader.vue";
import FieldDialog from "./components/FieldDialog.vue";
import ImportDialog from "./components/ImportDialog.vue";
import { useAppStore } from "./store/useAppStore";

const store = useAppStore();

onMounted(() => {
  store.loadState();
});
</script>

<template>
  <div class="app-shell">
    <AppHeader />
    <main class="app-main">
      <RouterView />
    </main>
    <FieldDialog />
    <ImportDialog />
  </div>
</template>
