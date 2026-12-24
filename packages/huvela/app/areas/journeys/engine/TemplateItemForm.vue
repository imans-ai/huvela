<script setup lang="ts">
/**
 * Edits one Journey Item of a template's draft: title, Phase, class, `required`, its owner (the
 * line manager, the Unit Head, the holders of an Access Profile or a Journey Role), its due rule
 * (from a Reference Date or after another item), what it waits for, its conditions and what
 * completes it (a confirmation, a document type, an Acceptance, a Questionnaire or a Journey Action
 * of the catalogue). It changes the draft only; the server checks it when it is published.
 */
import { computed, reactive, watch } from 'vue';
import ConditionsField from './ConditionsField.vue';
import type { CatalogueAction, Completion, DueRule, ItemOwner, Phase, Predicate, TemplateItem } from './types';

const props = defineProps<{
  item: TemplateItem | null;
  phases: readonly Phase[];
  others: readonly TemplateItem[];
  referenceDates: readonly string[];
  actions: readonly CatalogueAction[];
}>();
const emit = defineEmits<{ save: [item: TemplateItem] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();

const OWNER_KINDS = ['line_manager', 'unit_head', 'profile_holders', 'role'] as const;
const DUE_KINDS = ['none', 'reference', 'after_item'] as const;
const COMPLETION_KINDS = ['confirmation', 'document', 'acceptance', 'questionnaire', 'action'] as const;

interface ItemState {
  title: string;
  phase: string;
  statutory: boolean;
  required: boolean;
  ownerKind: (typeof OWNER_KINDS)[number];
  level: number;
  profile: string;
  role: string;
  dueKind: (typeof DUE_KINDS)[number];
  reference: string;
  afterItem: string;
  offset: number;
  unit: 'calendar' | 'business';
  direction: 'before' | 'after';
  dependsOn: string[];
  conditions: Predicate[];
  completionKind: (typeof COMPLETION_KINDS)[number];
  documentType: string;
  action: string;
}

const state = reactive<ItemState>(stateOf(null));

function stateOf(item: TemplateItem | null): ItemState {
  const owner = item?.owner;
  const due = item?.due ?? null;
  const completion = item?.completion;
  return {
    title: item?.titleKey ? t(item.titleKey) : item?.title ?? '',
    phase: item?.phase ?? props.phases[0]?.key ?? '',
    statutory: item?.class === 'statutory',
    required: item?.required ?? true,
    ownerKind: owner?.kind ?? 'line_manager',
    level: owner?.kind === 'line_manager' ? owner.level : 1,
    profile: owner?.kind === 'profile_holders' ? owner.profile : 'hr_generalist',
    role: owner?.kind === 'role' ? owner.role : '',
    dueKind: due ? due.kind : 'none',
    reference: due?.kind === 'reference' ? due.reference : props.referenceDates[0] ?? '',
    afterItem: due?.kind === 'after_item' ? due.item : '',
    offset: due?.offset ?? 0,
    unit: due?.unit ?? 'calendar',
    direction: due?.kind === 'reference' ? due.direction : 'after',
    dependsOn: [...(item?.dependsOn ?? [])],
    conditions: [...(item?.conditions ?? [])],
    completionKind: completion?.kind ?? 'confirmation',
    documentType: completion?.kind === 'document' ? completion.documentType : '',
    action: completion?.kind === 'action' ? completion.action : '',
  };
}

watch(open, (opened) => {
  if (opened) Object.assign(state, stateOf(props.item));
});

const phaseItems = computed(() => props.phases.map(phase => ({ value: phase.key, label: phase.titleKey ? t(phase.titleKey) : phase.title })));
const ownerItems = computed(() => OWNER_KINDS.map(value => ({ value, label: t(`huvela.journeys.engine.editor.owner_kinds.${value}`) })));
const dueItems = computed(() => DUE_KINDS.map(value => ({ value, label: t(`huvela.journeys.engine.editor.due_kinds.${value}`) })));
const referenceItems = computed(() => props.referenceDates.map(value => ({ value, label: t(`huvela.journeys.engine.reference_dates.${value}`) })));
const otherItems = computed(() => props.others.map(item => ({ value: item.key, label: item.titleKey ? t(item.titleKey) : item.title })));
const completionItems = computed(() => COMPLETION_KINDS.map(value => ({ value, label: t(`huvela.journeys.engine.editor.completion_kinds.${value}`) })));
const actionItems = computed(() => props.actions.map(action => ({
  value: action.key,
  label: action.provided ? action.key : t('huvela.journeys.engine.editor.action_not_provided', { key: action.key }),
})));
const unitItems = computed(() => (['calendar', 'business'] as const).map(value => ({ value, label: t(`huvela.journeys.engine.editor.units.${value}`) })));
const directionItems = computed(() => (['before', 'after'] as const).map(value => ({ value, label: t(`huvela.journeys.engine.editor.directions.${value}`) })));

function ownerOf(): ItemOwner {
  switch (state.ownerKind) {
    case 'line_manager':
      return { kind: 'line_manager', level: state.level };
    case 'unit_head':
      return { kind: 'unit_head' };
    case 'profile_holders':
      return { kind: 'profile_holders', profile: state.profile.trim() };
    case 'role':
      return { kind: 'role', role: state.role.trim() };
  }
}

function dueOf(): DueRule | null {
  if (state.dueKind === 'reference') return { kind: 'reference', reference: state.reference, offset: state.offset, unit: state.unit, direction: state.direction };
  if (state.dueKind === 'after_item') return { kind: 'after_item', item: state.afterItem, offset: state.offset, unit: state.unit };
  return null;
}

function completionOf(): Completion {
  switch (state.completionKind) {
    case 'document':
      return { kind: 'document', documentType: state.documentType.trim() };
    case 'action':
      return { kind: 'action', action: state.action, params: props.item?.completion.kind === 'action' ? props.item.completion.params : {} };
    case 'acceptance':
      return { kind: 'acceptance' };
    case 'questionnaire':
      return { kind: 'questionnaire' };
    case 'confirmation':
      return { kind: 'confirmation' };
  }
}

function onSave(): void {
  const keptKey = props.item?.titleKey && t(props.item.titleKey) === state.title ? props.item.titleKey : null;
  emit('save', {
    key: props.item?.key ?? '',
    title: state.title.trim(),
    titleKey: keptKey,
    description: props.item?.description ?? null,
    phase: state.phase,
    class: state.statutory ? 'statutory' : 'operational',
    required: state.required,
    owner: ownerOf(),
    due: dueOf(),
    dependsOn: [...state.dependsOn],
    conditions: [...state.conditions],
    completion: completionOf(),
  });
  open.value = false;
}
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="item?.key ? t('huvela.journeys.engine.editor.edit_item') : t('huvela.journeys.engine.editor.new_item')"
    :description="t('huvela.journeys.engine.editor.item_intro')"
  >
    <template #body>
      <div class="flex flex-col gap-4">
        <UFormField
          :label="t('huvela.journeys.engine.fields.title')"
          required
        >
          <UInput
            v-model="state.title"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('huvela.journeys.engine.fields.phase')">
          <USelect
            v-model="state.phase"
            class="w-full"
            :items="phaseItems"
          />
        </UFormField>
        <div class="flex flex-col gap-2">
          <UCheckbox
            v-model="state.required"
            :label="t('huvela.journeys.engine.editor.required')"
          />
          <UCheckbox
            v-model="state.statutory"
            :label="t('huvela.journeys.engine.editor.statutory')"
            :description="t('huvela.journeys.engine.editor.statutory_help')"
          />
        </div>
        <UFormField :label="t('huvela.journeys.engine.fields.owner')">
          <USelect
            v-model="state.ownerKind"
            class="w-full"
            :items="ownerItems"
          />
        </UFormField>
        <UFormField
          v-if="state.ownerKind === 'line_manager'"
          :label="t('huvela.journeys.engine.editor.level')"
        >
          <UInputNumber
            v-model="state.level"
            class="w-full"
            :min="1"
            :max="5"
          />
        </UFormField>
        <UFormField
          v-if="state.ownerKind === 'profile_holders'"
          :label="t('huvela.journeys.engine.editor.profile')"
        >
          <UInput
            v-model="state.profile"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="state.ownerKind === 'role'"
          :label="t('huvela.journeys.engine.roles.role')"
          :description="t('huvela.journeys.engine.roles.role_help')"
        >
          <UInput
            v-model="state.role"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('huvela.journeys.engine.editor.due')">
          <USelect
            v-model="state.dueKind"
            class="w-full"
            :items="dueItems"
          />
        </UFormField>
        <div
          v-if="state.dueKind !== 'none'"
          class="grid grid-cols-1 gap-4 @md:grid-cols-2"
        >
          <UFormField :label="t('huvela.journeys.engine.editor.days')">
            <UInputNumber
              v-model="state.offset"
              class="w-full"
              :min="0"
              :max="550"
            />
          </UFormField>
          <UFormField :label="t('huvela.journeys.engine.editor.unit')">
            <USelect
              v-model="state.unit"
              class="w-full"
              :items="unitItems"
            />
          </UFormField>
          <UFormField
            v-if="state.dueKind === 'reference'"
            :label="t('huvela.journeys.engine.editor.direction')"
          >
            <USelect
              v-model="state.direction"
              class="w-full"
              :items="directionItems"
            />
          </UFormField>
          <UFormField
            v-if="state.dueKind === 'reference'"
            :label="t('huvela.journeys.engine.editor.reference')"
          >
            <USelect
              v-model="state.reference"
              class="w-full"
              :items="referenceItems"
            />
          </UFormField>
          <UFormField
            v-else
            :label="t('huvela.journeys.engine.editor.after_item')"
          >
            <USelect
              v-model="state.afterItem"
              class="w-full"
              :items="otherItems"
            />
          </UFormField>
        </div>
        <UFormField :label="t('huvela.journeys.engine.editor.depends_on')">
          <USelectMenu
            :model-value="state.dependsOn"
            class="w-full"
            multiple
            value-key="value"
            :items="otherItems"
            @update:model-value="(value) => state.dependsOn = [...(value as string[])]"
          />
        </UFormField>
        <ConditionsField
          v-model="state.conditions"
          :label="t('huvela.journeys.engine.editor.conditions')"
          :empty-label="t('huvela.journeys.engine.editor.conditions_none')"
        />
        <UFormField :label="t('huvela.journeys.engine.editor.completion')">
          <USelect
            v-model="state.completionKind"
            class="w-full"
            :items="completionItems"
          />
        </UFormField>
        <UFormField
          v-if="state.completionKind === 'document'"
          :label="t('huvela.journeys.engine.editor.document_type')"
        >
          <UInput
            v-model="state.documentType"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="state.completionKind === 'action'"
          :label="t('huvela.journeys.engine.editor.action')"
          :description="t('huvela.journeys.engine.editor.action_help')"
        >
          <USelect
            v-model="state.action"
            class="w-full"
            :items="actionItems"
          />
        </UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          :label="t('huvela.journeys.engine.editor.cancel')"
          color="neutral"
          variant="outline"
          @click="open = false"
        />
        <UButton
          :label="t('huvela.journeys.engine.editor.keep_item')"
          :disabled="state.title.trim() === ''"
          @click="onSave"
        />
      </div>
    </template>
  </USlideover>
</template>
