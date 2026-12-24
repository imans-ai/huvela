<script setup lang="ts">
/**
 * Home's first-run card of access: shown to whoever holds `huvela.access.manage` on an Organization
 * that has never had a Grant. It claims the administrator profile, once.
 */
import { ref } from 'vue';
import { useHuvelaCommand } from '../screens';

withDefaults(defineProps<{ data?: unknown }>(), { data: undefined });

const { t } = useI18n();
const toast = useToast();
const claimed = ref(false);
const command = useHuvelaCommand<Record<string, never>, unknown>('POST', '/api/huvela/ui/access/claim');

async function claim() {
  const done = await command.run({});
  if (done === undefined) {
    toast.add({ title: command.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  claimed.value = true;
  toast.add({ title: t('huvela.access.home.claim.done'), color: 'success', icon: 'i-lucide-check' });
}
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t('huvela.access.home.claim.title')"
      :description="claimed ? t('huvela.access.home.claim.done') : t('huvela.access.home.claim.description')"
    />
    <UButton
      v-if="!claimed"
      :label="t('huvela.access.home.claim.action')"
      icon="i-lucide-shield-check"
      color="primary"
      :loading="command.pending"
      @click="claim"
    />
  </UCard>
</template>
