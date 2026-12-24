<script setup lang="ts">
import { useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ kind?: 'courses' | 'certifications' }>();
const model = defineModel<string | null>();
const emit = defineEmits<{ label: [label: string] }>();
type Option = { value: string; label: string };
const options = useHuvelaQuery<{ courses: Option[]; certifications: Option[] }>('/api/huvela/ui/learning/development-options');
const items = computed(() => options.data?.[props.kind ?? 'courses'] ?? []);
const value = computed({ get: () => model.value ?? undefined, set: (value: string | undefined) => {
  model.value = value ?? null;
  const option = items.value.find(row => row.value === value);
  if (option) emit('label', option.label);
} });
const { t } = useI18n();
</script>

<template>
  <USelectMenu
    v-model="value"
    :items="items"
    value-key="value"
    :loading="options.status === 'loading'"
    :placeholder="t('huvela.learningPaths.select')"
  />
</template>
