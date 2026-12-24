<script setup lang="ts">
import type { Component } from 'vue';

// The standalone only brands the shell; everything else ships with the layers.
const { t } = useI18n();
const demoBanner = inject<Component | null>('huvela-demo-banner', null);
</script>

<template>
  <UApp>
    <NuxtLayout>
      <template #banners>
        <component
          :is="demoBanner"
          v-if="demoBanner"
        />
      </template>
      <template #logo="{ collapsed }">
        <NuxtLink
          to="/huvela"
          :aria-label="t('huvela.name')"
          class="flex items-center gap-2.5 text-highlighted"
        >
          <UIcon
            name="i-huvela-mark"
            class="size-7 text-primary"
          />
          <span
            v-if="!collapsed"
            class="font-heading text-xl font-semibold tracking-tight"
          >{{ t('huvela.name') }}<span
            class="text-primary"
            aria-hidden="true"
          >.</span></span>
        </NuxtLink>
      </template>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
