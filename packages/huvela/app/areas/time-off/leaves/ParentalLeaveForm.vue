<script setup lang="ts">
/**
 * Records a parental leave in a slideover: whose, the event and its dates, the parent role, the
 * start chosen, the Empresa Cidadã request, a hospitalisation with its discharge and the evidence.
 * "Calculate" shows the pack's plan (the end, the statutory days and each extension, the open
 * points) before saving; the pack sets the end, never the form.
 */
import { computed, reactive, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { toUpload } from './file';
import { type ParentalPayload, useLeavePeople, usePreviewParentalLeave, useRecordParentalLeave } from './queries';
import { PARENTAL_EVENTS, PARENT_ROLES, type ParentRole, type ParentalEvent, type ParentalPlan } from './types';

const emit = defineEmits<{ saved: [absenceId: string] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off.leaves.parental';

interface ParentalState {
  relationshipId: string;
  event: ParentalEvent;
  role: ParentRole;
  expectedOn: string;
  eventOn: string;
  leaveStart: string;
  extensionRequested: boolean;
  hospitalisationFrom: string;
  dischargedOn: string;
  note: string;
  file: File | null;
}

const fresh = (): ParentalState => ({
  relationshipId: '',
  event: 'birth',
  role: 'birth_parent',
  expectedOn: '',
  eventOn: '',
  leaveStart: '',
  extensionRequested: false,
  hospitalisationFrom: '',
  dischargedOn: '',
  note: '',
  file: null,
});
const state = reactive<ParentalState>(fresh());
const search = ref('');
const plan = ref<ParentalPlan | null>(null);
watch(open, (opened) => {
  if (!opened) return;
  Object.assign(state, fresh());
  search.value = '';
  plan.value = null;
});

const matches = useLeavePeople(search);
const personItems = computed(() => (matches.data ?? []).filter(match => match.relationshipId !== null).map(match => ({ value: match.relationshipId!, label: match.displayName })));
const eventItems = computed(() => PARENTAL_EVENTS.map(value => ({ value, label: t(`${KEY}.events.${value}`) })));
const roleItems = computed(() => PARENT_ROLES.map(value => ({ value, label: t(`${KEY}.roles.${value}`) })));

const preview = usePreviewParentalLeave();
const record = useRecordParentalLeave();

function payload(): ParentalPayload {
  return {
    relationshipId: state.relationshipId,
    event: state.event,
    role: state.role,
    expectedOn: state.expectedOn || null,
    eventOn: state.eventOn || null,
    leaveStart: state.leaveStart,
    extensionRequested: state.extensionRequested,
    hospitalisationFrom: state.hospitalisationFrom || null,
    dischargedOn: state.dischargedOn || null,
    note: state.note || null,
  };
}

async function calculate() {
  plan.value = (await preview.run(payload())) ?? null;
}

function onFile(event: Event) {
  state.file = (event.target as HTMLInputElement).files?.[0] ?? null;
}

async function onSubmit() {
  const saved = await record.run({ ...payload(), evidence: state.file ? await toUpload(state.file) : null });
  if (!saved) return;
  open.value = false;
  emit('saved', saved.absenceId);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.form_title`)"
    form-id="parental-leave-form"
    :submit-label="t(`${KEY}.record`)"
    :loading="record.pending"
  >
    <template #intro>
      {{ t(`${KEY}.form_intro`) }}
    </template>
    <UForm
      id="parental-leave-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="search"
        :label="t(`${KEY}.person_search`)"
      >
        <UInput
          v-model="search"
          class="w-full"
          icon="i-lucide-search"
        />
      </UFormField>
      <HuvelaRegion
        v-if="search.trim().length >= 2"
        :query="matches"
        :empty="{ icon: 'i-lucide-user-x', title: t(`${KEY}.no_person`), description: t(`${KEY}.no_person_help`) }"
      >
        <template #default>
          <UFormField
            name="relationshipId"
            :label="t(`${KEY}.person`)"
            required
          >
            <USelect
              v-model="state.relationshipId"
              :items="personItems"
              class="w-full"
            />
          </UFormField>
        </template>
      </HuvelaRegion>
      <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        <UFormField
          name="event"
          :label="t(`${KEY}.event`)"
          required
        >
          <USelect
            v-model="state.event"
            :items="eventItems"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="role"
          :label="t(`${KEY}.role`)"
          required
        >
          <USelect
            v-model="state.role"
            :items="roleItems"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="expectedOn"
          :label="t(`${KEY}.expected_on`)"
        >
          <UInput
            v-model="state.expectedOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="eventOn"
          :label="t(`${KEY}.event_on`)"
        >
          <UInput
            v-model="state.eventOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="leaveStart"
          :label="t(`${KEY}.leave_start`)"
          :description="t(`${KEY}.leave_start_help`)"
          required
        >
          <UInput
            v-model="state.leaveStart"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <UCheckbox
        v-model="state.extensionRequested"
        :label="t(`${KEY}.extension_requested`)"
        :description="t(`${KEY}.extension_requested_help`)"
      />
      <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        <UFormField
          name="hospitalisationFrom"
          :label="t(`${KEY}.hospitalisation_from`)"
          :hint="t('huvela.time_off.leaves.optional')"
        >
          <UInput
            v-model="state.hospitalisationFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="dischargedOn"
          :label="t(`${KEY}.discharged_on`)"
          :hint="t('huvela.time_off.leaves.optional')"
        >
          <UInput
            v-model="state.dischargedOn"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        name="evidence"
        :label="t(`${KEY}.evidence`)"
        :hint="t('huvela.time_off.leaves.optional')"
      >
        <input
          type="file"
          accept="image/*,application/pdf"
          class="block w-full rounded-md border border-default p-3 text-default"
          :aria-label="t(`${KEY}.evidence`)"
          @change="onFile"
        >
      </UFormField>
      <UButton
        class="self-start"
        color="neutral"
        variant="outline"
        icon="i-lucide-calculator"
        :label="t(`${KEY}.calculate`)"
        :loading="preview.pending"
        :disabled="!state.relationshipId || !state.leaveStart"
        @click="calculate"
      />
      <section
        v-if="plan"
        class="flex flex-col gap-2 rounded-md border border-default p-4"
        :aria-label="t(`${KEY}.plan`)"
      >
        <p class="font-medium text-highlighted">
          {{ t(`${KEY}.plan_dates`, { from: format.date(plan.startsOn), to: format.date(plan.endsOn) }) }}
        </p>
        <p class="text-default">
          {{ t(`${KEY}.plan_days`, { statutory: plan.statutoryDays, extension: plan.extensionDays }) }}
        </p>
        <span
          v-for="issue in plan.issues"
          :key="issue.code"
          :class="issue.level === 'error' ? 'text-sm text-error' : 'text-sm text-warning'"
        >{{ t(issue.messageKey, { ...issue.params }) }}</span>
      </section>
      <ImansFormError :message="record.message ?? preview.message" />
    </UForm>
  </ImansFormSlideover>
</template>
