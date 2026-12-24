<script setup lang="ts">
/**
 * Asks an Overtime Authorisation in a slideover: who (the worker themself, or a report for their
 * manager), the dates, the most overtime a day and why. The line manager decides it in the Inbox.
 * It is planning information: it never holds back time worked.
 */
import { computed, watch } from 'vue';
import { type OvertimeState, newIdempotencyKey, overtimeSchema, overtimeState } from './forms';
import { useRequestOvertime } from './queries';

const props = defineProps<{
  /** Whom the request may be about; the picker hides itself while there is one. */
  people: { relationshipId: string; name: string }[];
  today: string;
}>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.worktime.rosters.overtime';
const initial = () => overtimeState(props.people[0]?.relationshipId ?? '', props.today);
const form = useImansForm(overtimeSchema, initial());
const request = useRequestOvertime();
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newIdempotencyKey();
});

const items = computed(() => props.people.map(person => ({ value: person.relationshipId, label: person.name })));

async function onSubmit() {
  const state = form.state as OvertimeState;
  const done = await request.run({
    relationshipId: state.relationshipId,
    from: state.from,
    to: state.to,
    maxSeconds: Math.round(state.hours * 3600),
    reason: state.reason,
  }, { idempotencyKey });
  if (!done) {
    form.formError.value = request.message ?? '';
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
    :title="t(`${KEY}.form_title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.submit`)"
    :loading="request.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
    </template>
    <UForm
      :id="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        v-if="people.length > 1"
        name="relationshipId"
        :label="t(`${KEY}.person`)"
        required
      >
        <USelectMenu
          v-model="form.state.relationshipId"
          class="w-full"
          value-key="value"
          :items="items"
        />
      </UFormField>
      <div class="grid gap-4 @3xl:grid-cols-2">
        <UFormField
          name="from"
          :label="t(`${KEY}.from`)"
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
          :label="t(`${KEY}.to`)"
          required
        >
          <UInput
            v-model="form.state.to"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        name="hours"
        :label="t(`${KEY}.hours`)"
        :description="t(`${KEY}.hours_help`)"
        required
      >
        <UInputNumber
          v-model="form.state.hours"
          class="w-full"
          :min="0.5"
          :max="12"
          :step="0.5"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t(`${KEY}.reason`)"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
          :maxlength="1000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
