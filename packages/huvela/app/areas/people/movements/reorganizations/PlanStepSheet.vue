<script setup lang="ts">
/**
 * The sheet a canvas verb opens: add a unit under the chosen one, rename it, move it under
 * another unit, or close it and say where its people go. Enter on a unit opens it with the verbs the
 * unit allows to choose from; its menu or a drop opens it with the verb (and, for a drop, the new
 * parent) filled in. Submitting hands the step to the planner, which saves it to the draft through
 * the plan command; nothing is saved before.
 */
import { computed, reactive, watch } from 'vue';
import { useCatalogOptions } from '../../../../kernel/catalog';
import { type PlanVerb, type StepInput, destinationChoices, parentChoices } from './planner';
import type { PlanStructure } from './types';

/** A closure whose people are placed later (the plan then names them as left behind). */
const LATER = 'later';

interface SheetState {
  verb: PlanVerb | null;
  name: string;
  typeCode: string;
  /** `''` until a parent is chosen. */
  parentId: string;
  moveTo: string;
}

const props = defineProps<{
  unitId: string | null;
  unitName: string;
  /** The verb chosen already (a menu item or a drop); `null` to choose here. */
  verb: PlanVerb | null;
  /** A drop's new parent. */
  parentId: string | null;
  verbs: readonly PlanVerb[];
  after: PlanStructure;
  saving: boolean;
  error: string | null;
}>();
const emit = defineEmits<{ submit: [input: StepInput] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'movements-reorganizations-step';
const types = useCatalogOptions('org.unit_type');
const state = reactive<SheetState>({ verb: null, name: '', typeCode: 'department', parentId: '', moveTo: LATER });
const invalid = reactive<{ name: boolean; parent: boolean }>({ name: false, parent: false });

watch(open, (opened) => {
  if (!opened) return;
  state.verb = props.verb ?? (props.verbs.length === 1 ? props.verbs[0] ?? null : null);
  state.name = '';
  state.typeCode = 'department';
  state.parentId = props.parentId ?? '';
  state.moveTo = LATER;
  invalid.name = false;
  invalid.parent = false;
});

const prefix = 'huvela.people.movements_reorganizations';
const title = computed(() => t(`${prefix}.planner.sheet.${state.verb ?? 'choose'}`, { name: props.unitName }));
const verbItems = computed(() => props.verbs.map(value => ({ value, label: t(`${prefix}.planner.verbs.${value}`) })));
const chooseVerb = (value: unknown) => {
  state.verb = props.verbs.find(verb => verb === value) ?? null;
};
const parents = computed(() => (props.unitId ? parentChoices(props.after, props.unitId) : []).map(node => ({ value: node.id, label: node.name })));
const destinations = computed(() => [
  { value: LATER, label: t(`${prefix}.planner.sheet.move_later`) },
  ...(props.unitId ? destinationChoices(props.after, props.unitId) : []).map(node => ({ value: node.id, label: node.name })),
]);

function onSubmit() {
  if (!props.unitId || !state.verb) return;
  invalid.name = (state.verb === 'create' || state.verb === 'rename') && !state.name.trim();
  invalid.parent = state.verb === 'move' && !state.parentId;
  if (invalid.name || invalid.parent) return;
  emit('submit', {
    verb: state.verb,
    unitId: props.unitId,
    name: state.name,
    typeCode: state.typeCode,
    parentId: state.parentId || null,
    moveTo: state.moveTo === LATER ? null : state.moveTo,
  });
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="t(`${prefix}.planner.sheet.submit`)"
    :loading="saving"
    :dirty="state.name.trim() !== ''"
  >
    <template #intro>
      {{ t(`${prefix}.planner.sheet.intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-6"
      @submit.prevent="onSubmit"
    >
      <UFormField
        v-if="verb === null && verbs.length > 1"
        name="verb"
        :label="t(`${prefix}.planner.sheet.verb`)"
        required
      >
        <URadioGroup
          :model-value="state.verb ?? undefined"
          :items="verbItems"
          :ui="{ item: 'min-h-11' }"
          @update:model-value="chooseVerb"
        />
      </UFormField>

      <template v-if="state.verb === 'create'">
        <UFormField
          name="name"
          :label="t(`${prefix}.fields.new_unit_name`)"
          :error="invalid.name ? t(`${prefix}.planner.sheet.name_required`) : undefined"
          required
        >
          <UInput
            v-model="state.name"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="typeCode"
          :label="t(`${prefix}.planner.sheet.type`)"
        >
          <USelect
            v-model="state.typeCode"
            class="w-full"
            :items="types.options.value"
            :loading="types.query.status === 'loading'"
          />
        </UFormField>
      </template>

      <UFormField
        v-if="state.verb === 'rename'"
        name="name"
        :label="t(`${prefix}.fields.new_name`)"
        :error="invalid.name ? t(`${prefix}.planner.sheet.name_required`) : undefined"
        required
      >
        <UInput
          v-model="state.name"
          class="w-full"
          :placeholder="unitName"
        />
      </UFormField>

      <UFormField
        v-if="state.verb === 'move'"
        name="parentId"
        :label="t(`${prefix}.fields.parent`)"
        :error="invalid.parent ? t(`${prefix}.planner.sheet.parent_required`) : undefined"
        required
      >
        <USelect
          v-model="state.parentId"
          class="w-full"
          :items="parents"
        />
      </UFormField>

      <UFormField
        v-if="state.verb === 'close'"
        name="moveTo"
        :label="t(`${prefix}.fields.move_people_to`)"
        :description="t(`${prefix}.form.move_people_help`)"
      >
        <USelect
          v-model="state.moveTo"
          class="w-full"
          :items="destinations"
        />
      </UFormField>

      <ImansFormError :message="error" />
    </form>
  </ImansFormSlideover>
</template>
