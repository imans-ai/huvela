<script setup lang="ts">
/**
 * Adds or changes an action of a Development Plan: its kind (a shipped kind, or one another area
 * contributes, chosen with that area's picker and then derived), title, the objective it serves,
 * the 70-20-10 tag, the owner (the Person, "the manager", meaning whoever manages the Person now,
 * or a named mentor) and the due date, with a link and a note.
 *
 * @example
 * <ActionForm v-model:open="open" :plan="plan" :action="null" @saved="refresh" />
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../../people';
import { offeredKinds, textIn } from './model';
import { developmentPicker } from './pickers';
import { useDevelopmentOptions, usePlanCommands } from './queries';
import { ACTION_TAGS, type ActionTag, type ActionView, OWNER_KINDS, type OwnerKind, type PlanView } from './types';

const props = withDefaults(defineProps<{
  plan: PlanView;
  /** The action to change; `null` adds one. */
  action?: ActionView | null;
}>(), { action: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const commands = usePlanCommands(() => props.plan.id);
const options = useDevelopmentOptions();

const NONE = 'none';

interface ActionFormState {
  kind: string;
  ref: string;
  title: string;
  objectiveId: string;
  tag: ActionTag | typeof NONE;
  ownerKind: OwnerKind;
  ownerPersonId: string | null;
  dueOn: string;
  link: string;
  note: string;
}

const schema = z.object({
  kind: z.string().min(1, 'required'),
  ref: z.string(),
  title: z.string().trim().min(1, 'required').max(200),
  objectiveId: z.string(),
  tag: z.enum(['experience', 'social', 'formal', 'none']),
  ownerKind: z.enum(OWNER_KINDS),
  ownerPersonId: z.string().nullable(),
  dueOn: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'date'),
  link: z.string().max(2000),
  note: z.string().max(4000),
});

const initial = (): ActionFormState => ({
  kind: props.action?.kind ?? 'practice',
  ref: props.action?.ref?.id ?? '',
  title: props.action?.title ?? '',
  objectiveId: props.action?.objectiveId ?? NONE,
  tag: props.action?.tag ?? NONE,
  ownerKind: props.action?.owner.kind ?? 'person',
  ownerPersonId: props.action?.owner.kind === 'mentor' ? props.action.owner.personId : null,
  dueOn: props.action?.dueOn ?? '',
  link: props.action?.link ?? '',
  note: props.action?.note ?? '',
});
const form = useImansForm(schema, initial());
let idempotencyKey: string | undefined;
const editing = computed(() => props.action !== null);

watch(open, (opened) => {
  if (opened) {
    idempotencyKey = undefined;
    form.reset(initial());
  }
});

const kinds = computed(() => offeredKinds(options.data ?? null, id => developmentPicker(id) !== null));
const kindLabel = (kind: { key: string; labelKey: string | null }) => (kind.labelKey ? t(kind.labelKey) : t(`huvela.performance.development.action_kinds.${kind.key}`));
const kindItems = computed(() => kinds.value.map(kind => ({ value: kind.key, label: kindLabel(kind) })));
const chosen = computed(() => kinds.value.find(kind => kind.key === form.state.kind) ?? null);
const picker = computed(() => (chosen.value?.contributed ? developmentPicker(chosen.value.picker) : null));
const objectiveItems = computed(() => [
  { value: NONE, label: t('huvela.performance.development.action.no_objective') },
  ...props.plan.objectives.map(objective => ({
    value: objective.id,
    label: objective.competency ? textIn(objective.competency.name, locale.value) : objective.text ?? objective.reference?.label ?? objective.id,
  })),
]);
const tagItems = computed(() => [
  { value: NONE, label: t('huvela.performance.development.action.no_tag') },
  ...ACTION_TAGS.map(value => ({ value, label: t(`huvela.performance.development.tags.${value}`) })),
]);
const ownerItems = computed(() => OWNER_KINDS.map(value => ({ value, label: t(`huvela.performance.development.owners.${value}`) })));

function onLabel(label: string): void {
  if (form.state.title.trim() === '') form.state.title = label;
}

async function onSubmit(): Promise<void> {
  const state = form.state;
  if (picker.value && state.ref === '') {
    form.formError.value = t('huvela.performance.development.action.ref_required');
    return;
  }
  if (state.ownerKind === 'mentor' && !state.ownerPersonId) {
    form.formError.value = t('huvela.performance.development.action.mentor_required');
    return;
  }
  const input = {
    ...(editing.value ? { actionId: props.action!.id } : { kind: state.kind, ref: picker.value ? state.ref : null }),
    title: state.title,
    objectiveId: state.objectiveId === NONE ? null : state.objectiveId,
    tag: state.tag === NONE ? null : state.tag,
    ownerKind: state.ownerKind,
    ownerPersonId: state.ownerKind === 'mentor' ? state.ownerPersonId : null,
    dueOn: state.dueOn === '' ? null : state.dueOn,
    link: state.link.trim() === '' ? null : state.link.trim(),
    note: state.note.trim() === '' ? null : state.note,
  };
  idempotencyKey ??= crypto.randomUUID();
  const saved = await commands.saveAction.run(input, editing.value ? { expectedVersion: props.action!.version } : { idempotencyKey });
  if (!saved) {
    form.formError.value = commands.saveAction.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t('huvela.performance.development.action.edit_title') : t('huvela.performance.development.action.add_title')"
    :form-id="form.id"
    :submit-label="t('huvela.performance.development.action.submit')"
    :loading="commands.saveAction.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.performance.development.action.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        v-if="!editing"
        name="kind"
        :label="t('huvela.performance.development.action.kind')"
        required
      >
        <USelect
          v-model="form.state.kind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <component
        :is="picker"
        v-if="picker && !editing"
        v-model="form.state.ref"
        @label="onLabel"
      />
      <UFormField
        name="title"
        :label="t('huvela.performance.development.action.title')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="objectiveId"
        :label="t('huvela.performance.development.action.objective')"
      >
        <USelect
          v-model="form.state.objectiveId"
          class="w-full"
          :items="objectiveItems"
        />
      </UFormField>
      <UFormField
        name="tag"
        :label="t('huvela.performance.development.action.tag')"
        :description="t('huvela.performance.development.action.tag_help')"
      >
        <USelect
          v-model="form.state.tag"
          class="w-full"
          :items="tagItems"
        />
      </UFormField>
      <UFormField
        name="ownerKind"
        :label="t('huvela.performance.development.action.owner')"
        :description="t(`huvela.performance.development.action.owner_help.${form.state.ownerKind}`)"
        required
      >
        <USelect
          v-model="form.state.ownerKind"
          class="w-full"
          :items="ownerItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.ownerKind === 'mentor'"
        name="ownerPersonId"
        :label="t('huvela.performance.development.action.mentor')"
        required
      >
        <PersonPicker
          v-model="form.state.ownerPersonId"
          :label="t('huvela.performance.development.action.mentor')"
        />
      </UFormField>
      <UFormField
        name="dueOn"
        :label="t('huvela.performance.development.action.due')"
      >
        <UInput
          v-model="form.state.dueOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="link"
        :label="t('huvela.performance.development.action.link')"
      >
        <UInput
          v-model="form.state.link"
          type="url"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.performance.development.action.note')"
        :description="t('huvela.performance.development.sensitive_warning')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
          autoresize
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
