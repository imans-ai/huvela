<script setup lang="ts">
import type { NuxtError } from '#app';

/**
 * Renders when no page can: an unknown route (404) or an unhandled failure. Nuxt mounts this outside
 * the layout system, so it draws its own frame. The copy is the App Shell's `shell.errors.*`, which
 * ships in all three locales, so the standalone Host owns no locale files.
 */
defineOptions({ name: 'HuvelaError' });

const props = defineProps<{ error: NuxtError }>();

const { t } = useI18n();

const statusCode = computed(() => props.error?.statusCode ?? 500);
const notFound = computed(() => statusCode.value === 404);

function goHome(): Promise<void> {
  return clearError({ redirect: '/huvela' });
}

function reload(): void {
  if (import.meta.client) window.location.reload();
}
</script>

<template>
  <UApp>
    <div class="grid h-svh w-full overflow-y-auto bg-default">
      <ImansFullPageState
        v-if="notFound"
        standalone
        :code="404"
        icon="i-lucide-map-pin-off"
        :title="t('shell.errors.404.title')"
        :description="t('shell.errors.404.description')"
        :action-label="t('shell.errors.404.action')"
        @action="goHome"
      />
      <ImansFullPageState
        v-else
        standalone
        :code="statusCode"
        icon="i-lucide-triangle-alert"
        tone="error"
        :title="t('shell.errors.500.title')"
        :description="t('shell.errors.500.description')"
        :action-label="t('shell.errors.500.action')"
        action-icon="i-lucide-rotate-ccw"
        :secondary-action="{
          label: t('shell.errors.404.action'),
          icon: 'i-lucide-layout-dashboard',
          onClick: goHome,
        }"
        @action="reload"
      />
    </div>
  </UApp>
</template>
