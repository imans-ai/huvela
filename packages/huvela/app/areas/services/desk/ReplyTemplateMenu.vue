<script setup lang="ts">
/**
 * "Insert a template" beside the Reply composer: the Desk's Reply Templates, each already filled
 * for this request, in a menu that works from the keyboard. Choosing one hands its text to the
 * composer, where the agent reads and edits it before sending; it changes no state. The menu ends
 * with a link to the templates page.
 */
import { computed } from 'vue';
import { useFilledTemplates } from './worklist-queries';

const props = defineProps<{ requestId: string }>();
const emit = defineEmits<{ insert: [text: string] }>();

const { t } = useI18n();
const KEY = 'huvela.services.worklist.templates';
const templates = useFilledTemplates(() => props.requestId);
const items = computed(() => {
  const list = templates.data?.items ?? [];
  return [
    list.map(item => ({
      label: item.title,
      suffix: item.locale,
      icon: 'i-lucide-text-quote',
      onSelect: () => emit('insert', item.text),
    })),
    [{ label: t(`${KEY}.manage`), icon: 'i-lucide-settings-2', to: '/huvela/services/templates' }],
  ];
});
</script>

<template>
  <UDropdownMenu :items="items">
    <UButton
      variant="outline"
      color="neutral"
      icon="i-lucide-text-quote"
      trailing-icon="i-lucide-chevron-down"
      :label="t(`${KEY}.insert`)"
      :loading="templates.status === 'loading'"
    />
  </UDropdownMenu>
</template>
