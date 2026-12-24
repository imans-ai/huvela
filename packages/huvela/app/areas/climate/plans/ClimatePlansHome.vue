<script setup lang="ts">
defineProps<{ data: readonly string[] }>();
const { t } = useI18n();
</script>

<template>
  <UCard>
    <div class="flex flex-col gap-3">
      <ImansSectionHeader :title="t('huvela.climatePlans.published')" />
      <ul class="flex flex-col gap-2">
        <li
          v-for="(title, index) in data"
          :key="index"
        >
          {{ title }}
        </li>
      </ul>
      <UButton
        to="/huvela/me/listening"
        class="self-start"
        color="neutral"
        variant="outline"
        :label="t('huvela.climatePlans.listening')"
      />
    </div>
  </UCard>
</template>
