<script setup lang="ts">
/**
 * Picks the Position an Assignment references, among the `open` Positions of a Legal Entity with
 * capacity left on a date, plus the one already referenced (`currentId`) whatever its state: the
 * Position picker of any screen. Choosing one tells the parent its unit and Job (`picked`), which
 * the Assignment then mirrors. Renders nothing while position management is off (`enabled` false).
 *
 * @example
 * <PositionPicker v-model="state.positionId" :on="effectiveDate" :legal-entity-id="legalEntityId" @picked="mirror" />
 */
import { computed, watch } from 'vue';
import type { PositionChoice } from './model';
import { usePositionChoices } from './queries';

const props = withDefaults(defineProps<{
  on?: string;
  legalEntityId?: string | null;
  /** The Position the Assignment references now, offered even when it is not open. */
  currentId?: string | null;
}>(), {
  on: '',
  legalEntityId: null,
  currentId: null,
});
const emit = defineEmits<{
  picked: [position: PositionChoice | null];
  enabled: [enabled: boolean];
}>();

/** The chosen id; empty for none. */
const model = defineModel<string>({ default: '' });

const { t } = useI18n();
const choices = usePositionChoices(() => ({ on: props.on, legalEntityId: props.legalEntityId, includeId: props.currentId }));
const enabled = computed(() => choices.data?.enabled ?? false);
const items = computed(() => (choices.data?.positions ?? []).map(item => ({
  value: item.id,
  label: `${item.title} · ${item.number}`,
  description: [item.unitName, item.jobTitle, t('huvela.org.positions.picker.free', { free: item.free })].filter(Boolean).join(' · '),
})));

watch(enabled, value => emit('enabled', value), { immediate: true });
watch([model, () => choices.data], () => {
  emit('picked', (choices.data?.positions ?? []).find(item => item.id === model.value) ?? null);
});
</script>

<template>
  <USelectMenu
    v-if="enabled"
    v-model="model"
    class="w-full"
    value-key="value"
    :items="items"
    :placeholder="t('huvela.org.positions.picker.placeholder')"
    :loading="choices.status === 'loading'"
  />
</template>
