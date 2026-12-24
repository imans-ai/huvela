<script setup lang="ts">
import { imansRichTextToPlainText } from '@imans/shell/app/utils/richText';
import { computed } from 'vue';
import { useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ texts: readonly string[] }>();
const { t } = useI18n();
const advice = useHuvelaQuery<{ terms: readonly string[] }>('/api/huvela/ui/intranet/sensitive-text');
const normalize = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const shown = computed(() => {
  const words = new Set(props.texts.flatMap(text => normalize(imansRichTextToPlainText(text)).match(/\p{L}+/gu) ?? []));
  return advice.data?.terms.some(term => words.has(normalize(term))) ?? false;
});
</script>

<template>
  <UAlert
    v-if="shown"
    color="warning"
    variant="subtle"
    icon="i-lucide-info"
    :title="t('huvela.intranet.publications.image_policy.sensitive_text')"
  />
</template>
