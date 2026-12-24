<script setup lang="ts">
/**
 * Drafts a Reorganization plan, or changes a draft's details: its name, its future date, a note and
 * the heads appointed on that date. The unit operations are built on the planner's canvas and kept
 * as they are when the details change, with the people they move. Saving keeps it a draft.
 */
import { computed, reactive, ref, watch } from 'vue';
import { UnitPicker } from '../../../org';
import { ManagerPicker } from '../../relationships/placement';
import { payloadOf, stepsOf } from './planner';
import { useChangeReorganization, usePlanReorganization } from './queries';
import type { PlanPayload, ReorganizationView } from './types';

interface AppointmentRow {
  key: string;
  unitId: string | null;
  relationshipId: string;
}

interface FormState {
  name: string;
  effectiveDate: string;
  note: string;
  appointments: AppointmentRow[];
}

const props = withDefaults(defineProps<{ plan?: ReorganizationView | null }>(), { plan: null });
const emit = defineEmits<{ saved: [id: string] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'movements-reorganizations-plan';
const formError = ref<string | null>(null);
const create = usePlanReorganization();
const change = useChangeReorganization(() => props.plan?.id ?? '');
const command = computed(() => (props.plan ? change : create));
const idempotencyKey = ref('');
const state = reactive<FormState>({ name: '', effectiveDate: '', note: '', appointments: [] });
let counter = 0;
const nextKey = () => `row-${++counter}`;

watch(open, (opened) => {
  if (!opened) return;
  state.name = props.plan?.name ?? '';
  state.effectiveDate = props.plan?.effectiveDate ?? '';
  state.note = props.plan?.note ?? '';
  state.appointments = (props.plan?.appointments ?? []).map(appointment => ({ key: nextKey(), unitId: appointment.unitId, relationshipId: appointment.relationshipId }));
  formError.value = null;
  idempotencyKey.value = crypto.randomUUID();
});

function addAppointment(): void {
  state.appointments.push({ key: nextKey(), unitId: null, relationshipId: '' });
}

async function onSubmit() {
  formError.value = null;
  const details = {
    name: state.name.trim(),
    effectiveDate: state.effectiveDate,
    note: state.note.trim() || null,
    appointments: state.appointments.flatMap(row => (row.unitId && row.relationshipId ? [{ unitId: row.unitId, relationshipId: row.relationshipId }] : [])),
  };
  const payload: PlanPayload = props.plan
    ? payloadOf(props.plan, stepsOf(props.plan), details)
    : { ...details, operations: [], moves: [], unitMoves: [] };
  const saved = props.plan
    ? await change.run(payload, { expectedVersion: props.plan.version })
    : await create.run(payload, { idempotencyKey: idempotencyKey.value });
  if (!saved) {
    formError.value = command.value.message ?? null;
    return;
  }
  open.value = false;
  emit('saved', saved.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(props.plan ? 'huvela.people.movements_reorganizations.form.edit_title' : 'huvela.people.movements_reorganizations.form.title')"
    :form-id="formId"
    :submit-label="t('huvela.people.movements_reorganizations.form.submit')"
    :loading="command.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(props.plan ? 'huvela.people.movements_reorganizations.form.edit_intro' : 'huvela.people.movements_reorganizations.form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-6"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="name"
        :label="t('huvela.people.movements_reorganizations.fields.name')"
        required
      >
        <UInput
          v-model="state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="effectiveDate"
        :label="t('huvela.people.movements_reorganizations.fields.effective_date')"
        :description="t('huvela.people.movements_reorganizations.form.date_help')"
        required
      >
        <UInput
          v-model="state.effectiveDate"
          type="date"
          class="w-full"
        />
      </UFormField>

      <fieldset class="flex flex-col gap-4">
        <legend class="mb-2 text-sm font-medium text-highlighted">
          {{ t('huvela.people.movements_reorganizations.form.heads') }}
        </legend>
        <div
          v-for="(row, index) in state.appointments"
          :key="row.key"
          class="flex flex-col gap-3 rounded-md border border-default p-3"
        >
          <UFormField
            :name="`appointments.${index}.unitId`"
            :label="t('huvela.people.movements_reorganizations.fields.unit')"
          >
            <UnitPicker
              v-model="row.unitId"
              :name="`appointments.${index}.unitId`"
              :on="state.effectiveDate"
            />
          </UFormField>
          <UFormField
            :name="`appointments.${index}.relationshipId`"
            :label="t('huvela.people.movements_reorganizations.fields.head')"
          >
            <ManagerPicker
              v-model="row.relationshipId"
              :on="state.effectiveDate"
            />
          </UFormField>
          <div>
            <UButton
              :label="t('huvela.people.movements_reorganizations.form.remove_head')"
              color="neutral"
              variant="ghost"
              @click="state.appointments.splice(index, 1)"
            />
          </div>
        </div>
        <div>
          <UButton
            :label="t('huvela.people.movements_reorganizations.form.add_head')"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            @click="addAppointment"
          />
        </div>
      </fieldset>

      <UFormField
        name="note"
        :label="t('huvela.people.movements_reorganizations.fields.note')"
        :hint="t('huvela.people.movements_reorganizations.form.optional')"
      >
        <UTextarea
          v-model="state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
