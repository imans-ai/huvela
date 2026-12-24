<script setup lang="ts">
/**
 * An appointment, in a slideover, always shown with its access diff before it is confirmed:
 *
 * - `head`: who heads the unit, from a date (and, optionally, until one);
 * - `acting`: who covers the unit's headship over a period (the country's rules may add warnings,
 *   such as substitution pay in Brazil);
 * - `end`: the last day of an appointment; a day before its first cancels it.
 *
 * "Check the change" asks the server for the diff with the values typed; confirming is possible only
 * once the diff shown matches them. A refused check or confirmation shows its message on the form,
 * and the input stays as typed.
 */
import { computed, ref, watch } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { ManagerPicker } from '../relationships/placement';
import AccessDiff from './AccessDiff.vue';
import { appointmentFormState, appointmentPayload, appointmentSchema } from './forms';
import { useAppointActing, useAppointHead, useEndAppointment, usePreviewAppointment } from './queries';
import type { AppointmentAction, AppointmentPreview, PreviewPayload, UnitAppointment } from './types';

const props = withDefaults(defineProps<{
  action: AppointmentAction;
  unitId: string;
  /** The appointment being ended (`end`). */
  appointment?: UnitAppointment | null;
  /** The date the page reads, the default first day. */
  on: string;
}>(), {
  appointment: null,
});
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const form = useImansForm(appointmentSchema, appointmentFormState(props.on));
const preview = ref<AppointmentPreview | null>(null);
const previewedFor = ref('');

watch(open, (opened) => {
  if (!opened) return;
  form.reset(appointmentFormState(props.on));
  preview.value = null;
  previewedFor.value = '';
});

const check = usePreviewAppointment();
const head = useAppointHead();
const acting = useAppointActing();
const end = useEndAppointment(() => props.appointment?.id ?? '');
const pending = computed(() => check.pending || head.pending || acting.pending || end.pending);

/** The proposal the fields describe, or `null` while one is incomplete. */
const payload = computed<PreviewPayload | null>(() => appointmentPayload({
  action: props.action,
  unitId: props.unitId,
  appointmentId: props.appointment?.id ?? null,
  state: form.state,
}));
const fingerprint = computed(() => JSON.stringify(payload.value));
const checked = computed(() => preview.value !== null && previewedFor.value === fingerprint.value);

async function onCheck() {
  const proposal = payload.value;
  if (!proposal) return;
  form.clearErrors();
  const result = await check.run(proposal);
  if (!result) {
    form.formError.value = check.message ?? null;
    preview.value = null;
    return;
  }
  preview.value = result;
  previewedFor.value = fingerprint.value;
}

async function onSubmit() {
  const proposal = payload.value;
  if (!proposal) return;
  if (!checked.value) {
    form.formError.value = t('huvela.people.management.forms.check_first');
    return;
  }
  form.clearErrors();
  let saved: unknown;
  let message: string | undefined;
  if (proposal.action === 'head') {
    saved = await head.run({ unitId: proposal.unitId, relationshipId: proposal.relationshipId, from: proposal.from, until: proposal.until });
    message = head.message;
  }
  else if (proposal.action === 'acting') {
    saved = await acting.run({ unitId: proposal.unitId, coveredRelationshipId: null, relationshipId: proposal.relationshipId, from: proposal.from, until: proposal.until });
    message = acting.message;
  }
  else {
    saved = await end.run({ lastDay: proposal.lastDay, reason: proposal.reason }, { expectedVersion: props.appointment?.version ?? 0 });
    message = end.message;
  }
  if (!saved) {
    form.formError.value = message ?? null;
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
    :title="t(`huvela.people.management.forms.${action}.title`)"
    :form-id="form.id"
    :submit-label="t(`huvela.people.management.forms.${action}.submit`)"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`huvela.people.management.forms.${action}.intro`) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="action !== 'end'">
        <UFormField
          name="relationshipId"
          :label="t(`huvela.people.management.fields.${action === 'head' ? 'head' : 'acting'}`)"
          :description="t('huvela.people.management.fields.person_help')"
          required
        >
          <ManagerPicker
            v-model="form.state.relationshipId"
            :on="form.state.from || on"
          />
        </UFormField>
        <UFormField
          name="from"
          :label="t('huvela.people.management.fields.from')"
          required
        >
          <UInput
            v-model="form.state.from"
            type="date"
            class="w-full @3xl:w-56"
          />
        </UFormField>
        <UFormField
          name="until"
          :label="t('huvela.people.management.fields.until')"
          :hint="action === 'head' ? t('huvela.people.management.fields.optional') : undefined"
          :description="action === 'acting' ? t('huvela.people.management.fields.until_acting_help') : undefined"
          :required="action === 'acting'"
        >
          <UInput
            v-model="form.state.until"
            type="date"
            class="w-full @3xl:w-56"
          />
        </UFormField>
      </template>
      <template v-else>
        <p
          v-if="appointment"
          class="text-sm text-muted"
        >
          {{ t('huvela.people.management.forms.end.who', { name: appointment.holder.name ?? t('huvela.people.management.unknown_person'), from: format.date(appointment.from) }) }}
        </p>
        <UFormField
          name="lastDay"
          :label="t('huvela.people.management.fields.last_day')"
          :description="t('huvela.people.management.fields.last_day_help')"
          required
        >
          <UInput
            v-model="form.state.lastDay"
            type="date"
            class="w-full @3xl:w-56"
          />
        </UFormField>
        <UFormField
          name="reason"
          :label="t('huvela.people.management.fields.reason')"
          :hint="t('huvela.people.management.fields.optional')"
        >
          <UTextarea
            v-model="form.state.reason"
            class="w-full"
            :rows="2"
          />
        </UFormField>
      </template>
      <div>
        <UButton
          :label="t('huvela.people.management.forms.check')"
          color="neutral"
          variant="outline"
          :disabled="payload === null"
          :loading="check.pending"
          @click="onCheck"
        />
      </div>
      <template v-if="checked && preview">
        <AccessDiff :diff="preview.diff" />
        <UAlert
          v-for="warning in preview.review?.warnings ?? []"
          :key="warning.code"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="t(warning.labelKey, warning.params ?? {})"
        />
        <p
          v-if="preview.review?.statutory === 'unsupported'"
          class="text-sm text-muted"
        >
          {{ t('huvela.people.management.forms.records_only') }}
        </p>
      </template>
      <p
        v-else-if="payload !== null"
        class="text-sm text-muted"
      >
        {{ t('huvela.people.management.forms.check_first') }}
      </p>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
