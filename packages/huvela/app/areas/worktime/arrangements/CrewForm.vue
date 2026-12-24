<script setup lang="ts">
/**
 * Creates or edits a Crew in a slideover: a named group at one Establishment whose anchor date is day
 * 0 of every member's rotation. Membership is each member's Arrangement, written by a Movement.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { type CrewState, crewSchema, crewState, newIdempotencyKey } from './forms';
import type { CrewView } from './types';

const props = withDefaults(defineProps<{ crew?: CrewView | null; today: string }>(), { crew: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.worktime.arrangements';
const editing = computed(() => Boolean(props.crew));
const form = useImansForm(crewSchema, crewState(props.crew, props.today) as CrewState);
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(crewState(props.crew, props.today));
  idempotencyKey = newIdempotencyKey();
});

const create = useHuvelaCommand<CrewState, CrewView>('POST', '/api/huvela/ui/worktime/crews');
const change = useHuvelaCommand<CrewState, CrewView>('PATCH', () => `/api/huvela/ui/worktime/crews/${props.crew?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const input = { ...form.state } as CrewState;
  const saved = editing.value
    ? await change.run(input, { expectedVersion: props.crew!.version })
    : await create.run(input, { idempotencyKey });
  if (!saved) {
    form.formError.value = (editing.value ? change : create).message ?? '';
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
    :title="editing ? t(`${KEY}.crews.edit_title`) : t(`${KEY}.crews.create_title`)"
    :form-id="form.id"
    :submit-label="editing ? t(`${KEY}.form.save`) : t(`${KEY}.form.create`)"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.crews.intro`) }}
    </template>
    <UForm
      :id="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <StructurePicker
        v-model="form.state.establishmentId"
        kind="establishment"
        name="establishmentId"
        :label="t(`${KEY}.fields.establishment`)"
        required
      />
      <UFormField
        name="name"
        :label="t(`${KEY}.fields.name`)"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="code"
        :label="t(`${KEY}.fields.code`)"
        :description="t(`${KEY}.fields.code_help`)"
        required
      >
        <UInput
          v-model="form.state.code"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="anchorDate"
        :label="t(`${KEY}.fields.anchor_date`)"
        :description="t(`${KEY}.crews.anchor_help`)"
        required
      >
        <UInput
          v-model="form.state.anchorDate"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="activeFrom"
        :label="t(`${KEY}.fields.active_from`)"
        required
      >
        <UInput
          v-model="form.state.activeFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UCheckbox
        v-model="form.state.rosterVisible"
        :label="t(`${KEY}.fields.roster_visible`)"
      />
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
