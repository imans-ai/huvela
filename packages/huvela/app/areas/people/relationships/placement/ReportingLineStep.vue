<script setup lang="ts">
/**
 * The Reporting Line step of the Movement form (the hire's draft included): the Organization's
 * default mode, "the head of the unit", or a named manager (a relationship allowed to manage, of any
 * Legal Entity); and optional Dotted-line Managers, who are shown and given no right. Props and
 * model as every Movement step.
 */
import { computed, reactive, watch } from 'vue';
import ManagerPicker from './ManagerPicker.vue';
import type { ReportingLineProposal, ReportingMode } from './types';

const props = defineProps<{ legalEntityId: string; effectiveDate: string; personId: string }>();
const model = defineModel<ReportingLineProposal | undefined>();

const { t } = useI18n();
/** The select value for "the Organization's default mode". */
const DEFAULT = 'default';
const state = reactive<{ mode: string; managerRelationshipId: string; dottedLineIds: string[] }>({
  mode: model.value?.mode ?? DEFAULT,
  managerRelationshipId: model.value?.managerRelationshipId ?? '',
  dottedLineIds: [...(model.value?.dottedLineIds ?? [])],
});
const modeItems = computed(() => [
  { value: DEFAULT, label: t('huvela.people.relationships_placement.modes.default') },
  { value: 'unit_head', label: t('huvela.people.relationships_placement.modes.unit_head') },
  { value: 'explicit', label: t('huvela.people.relationships_placement.modes.explicit') },
]);
const explicit = computed(() => state.mode === 'explicit');

watch(state, () => {
  const proposal: ReportingLineProposal = {
    managerRelationshipId: explicit.value ? state.managerRelationshipId || null : null,
    dottedLineIds: [...state.dottedLineIds],
  };
  if (state.mode !== DEFAULT) proposal.mode = state.mode as ReportingMode;
  model.value = proposal;
}, { immediate: true, deep: true });
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t('huvela.people.relationships_placement.groups.reporting_line') }}
    </legend>
    <UFormField
      name="placement.mode"
      :label="t('huvela.people.relationships_placement.fields.mode')"
      :description="t('huvela.people.relationships_placement.fields.mode_help')"
      required
    >
      <USelect
        v-model="state.mode"
        class="w-full"
        :items="modeItems"
      />
    </UFormField>
    <UFormField
      v-if="explicit"
      name="placement.managerRelationshipId"
      :label="t('huvela.people.relationships_placement.fields.manager')"
      required
    >
      <ManagerPicker
        v-model="state.managerRelationshipId"
        :on="props.effectiveDate"
      />
    </UFormField>
    <UFormField
      name="placement.dottedLineIds"
      :label="t('huvela.people.relationships_placement.fields.dotted_lines')"
      :description="t('huvela.people.relationships_placement.fields.dotted_lines_help')"
      :hint="t('huvela.people.relationships_placement.form.optional')"
    >
      <ManagerPicker
        v-model="state.dottedLineIds"
        multiple
        :on="props.effectiveDate"
        :exclude-ids="state.managerRelationshipId ? [state.managerRelationshipId] : []"
      />
    </UFormField>
  </fieldset>
</template>
