<script setup lang="ts">
/**
 * The work-setting step of the Movement form (the hire's draft included): the Establishment of the
 * relationship's Legal Entity, an optional Work Location of that Establishment, and how the work is
 * arranged. The Establishment and Work Location pickers hide themselves while there is only one
 * choice. Props and model as every Movement step.
 */
import { computed, reactive, watch } from 'vue';
import { StructurePicker } from '../../../../kernel/structure';
import { WORK_ARRANGEMENTS, type WorkSettingProposal } from './types';

const props = defineProps<{ legalEntityId: string; effectiveDate: string; personId: string }>();
const model = defineModel<WorkSettingProposal | undefined>();

const { t } = useI18n();
const state = reactive({
  establishmentId: model.value?.establishmentId ?? '',
  workLocationId: model.value?.workLocationId ?? '',
  arrangement: model.value?.arrangement ?? 'on_site',
});
const arrangementItems = computed(() => WORK_ARRANGEMENTS.map(value => ({ value, label: t(`huvela.people.relationships_placement.arrangements.${value}`) })));

watch(() => props.legalEntityId, () => {
  state.establishmentId = '';
  state.workLocationId = '';
});
watch(() => state.establishmentId, () => {
  state.workLocationId = '';
});
watch(state, () => {
  model.value = { establishmentId: state.establishmentId || null, workLocationId: state.workLocationId || null, arrangement: state.arrangement };
}, { immediate: true, deep: true });
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t('huvela.people.relationships_placement.groups.work_setting') }}
    </legend>
    <StructurePicker
      v-model="state.establishmentId"
      kind="establishment"
      name="placement.establishmentId"
      :legal-entity-id="props.legalEntityId || null"
      :label="t('huvela.people.relationships_placement.fields.establishment')"
      required
    />
    <StructurePicker
      v-if="state.establishmentId"
      v-model="state.workLocationId"
      kind="work_location"
      name="placement.workLocationId"
      :establishment-id="state.establishmentId"
      :label="t('huvela.people.relationships_placement.fields.work_location')"
      :none-label="t('huvela.people.relationships_placement.fields.no_work_location')"
    />
    <UFormField
      name="placement.arrangement"
      :label="t('huvela.people.relationships_placement.fields.arrangement')"
      required
    >
      <USelect
        v-model="state.arrangement"
        class="w-full"
        :items="arrangementItems"
      />
    </UFormField>
  </fieldset>
</template>
