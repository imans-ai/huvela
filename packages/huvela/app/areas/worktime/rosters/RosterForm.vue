<script setup lang="ts">
/**
 * Creates a roster in a slideover: an Establishment, one or more of its Crews, a name and a range
 * (at most 62 days). The draft starts empty; the planner paints it on the grid.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { useScheduleChoices } from '../arrangements';
import { type RosterState, newIdempotencyKey, rosterSchema, rosterState } from './forms';
import type { NewRosterInput, RosterView } from './types';

const props = defineProps<{ from: string; to: string }>();
const emit = defineEmits<{ created: [string] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.worktime.rosters';
const form = useImansForm(rosterSchema, rosterState(props.from, props.to));
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(rosterState(props.from, props.to));
  idempotencyKey = newIdempotencyKey();
});

const choices = useScheduleChoices(() => null, () => form.state.establishmentId || null);
const crewItems = computed(() => (choices.data?.crews ?? [])
  .filter(crew => crew.establishmentId === form.state.establishmentId)
  .map(crew => ({ value: crew.id, label: crew.name })));

watch(() => form.state.establishmentId, () => {
  form.state.crewIds = [];
});

const create = useHuvelaCommand<NewRosterInput, RosterView>('POST', '/api/huvela/ui/worktime/rosters');

async function onSubmit() {
  const state = form.state as RosterState;
  const created = await create.run({ ...state, crewIds: [...state.crewIds], shifts: [] }, { idempotencyKey });
  if (!created) {
    form.formError.value = create.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('created', created.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.form.create_title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.form.create`)"
    :loading="create.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.form.intro`) }}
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
        :label="t(`${KEY}.form.establishment`)"
        required
      />
      <UFormField
        name="crewIds"
        :label="t(`${KEY}.form.crews`)"
        :description="t(`${KEY}.form.crews_help`)"
        required
      >
        <USelectMenu
          v-model="form.state.crewIds"
          class="w-full"
          multiple
          value-key="value"
          :items="crewItems"
          :disabled="!form.state.establishmentId"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t(`${KEY}.form.name`)"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <div class="grid gap-4 @3xl:grid-cols-2">
        <UFormField
          name="from"
          :label="t(`${KEY}.form.from`)"
          required
        >
          <UInput
            v-model="form.state.from"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="to"
          :label="t(`${KEY}.form.to`)"
          :description="t(`${KEY}.form.range_help`)"
          required
        >
          <UInput
            v-model="form.state.to"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
