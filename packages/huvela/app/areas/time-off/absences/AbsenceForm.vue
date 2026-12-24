<script setup lang="ts">
/**
 * Records an absence for one of a Person's relationships (HR): the type the Legal Entity offers,
 * the dates, the part of a day when the type allows it, and a note. Copy and choices follow the
 * type: an open end only where it may run open, a part of a day only where it is allowed, an
 * interval of hours only for an hours type.
 *
 * A record whose first day is before today is checked first: the slideover shows the dates it
 * changes, the closed periods of other areas it lands in and whether the viewer may proceed; the
 * second submit records it with that preview's token. Changing any field asks again.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { type AbsenceTypeView, typeName, useAbsenceTypes } from '../types';
import { useTimeFormat } from '../../../kernel/time';
import { newIdempotencyKey, showFailure } from './failure';
import { usePreviewAbsence, useRecordAbsence } from './queries';
import { type AbsencePreview, type AbsenceResult, type DayPart, type RecordPayload, type RelationshipChoice, localToday } from './types';

interface RecordState {
  relationshipId: string;
  typeCode: string;
  startsOn: string;
  endsOn: string;
  openEnd: boolean;
  dayPart: DayPart;
  startTime: string;
  endTime: string;
  note: string;
}

const props = defineProps<{ relationships: readonly RelationshipChoice[] }>();
const emit = defineEmits<{ saved: [absence: AbsenceResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const format = useTimeFormat();

const schema = z.object({
  relationshipId: z.string().min(1),
  typeCode: z.string().min(1),
  startsOn: z.string().min(1),
  endsOn: z.string(),
  openEnd: z.boolean(),
  dayPart: z.enum(['full', 'first_half', 'second_half', 'interval']),
  startTime: z.string(),
  endTime: z.string(),
  note: z.string().max(2000),
});

const initial = (): RecordState => ({
  relationshipId: props.relationships[0]?.id ?? '',
  typeCode: '',
  startsOn: localToday(),
  endsOn: localToday(),
  openEnd: false,
  dayPart: 'full',
  startTime: '',
  endTime: '',
  note: '',
});

const form = useImansForm(schema, initial());
let idempotencyKey = newIdempotencyKey();
const preview = ref<AbsencePreview | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  preview.value = null;
  idempotencyKey = newIdempotencyKey();
});
watch(() => ({ ...form.state }), () => {
  preview.value = null;
}, { deep: true });

const relationship = computed(() => props.relationships.find(item => item.id === form.state.relationshipId) ?? null);
const types = useAbsenceTypes(() => relationship.value?.legalEntityId ?? '', () => form.state.startsOn || null);
const typeItems = computed(() => (types.data?.types ?? []).map(type => ({ value: type.code, label: typeName(type, locale.value, t) })));
const relationshipItems = computed(() => props.relationships.map(item => ({ value: item.id, label: item.label })));
const selectedType = computed<AbsenceTypeView | null>(() => types.data?.types.find(type => type.code === form.state.typeCode) ?? null);
const mayOpenEnd = computed(() => selectedType.value?.attributes.openEnd ?? false);
const mayPartial = computed(() => selectedType.value?.attributes.partialDays ?? false);
const hours = computed(() => selectedType.value?.attributes.unit === 'hours');
const dayPartItems = computed(() => {
  const parts: DayPart[] = hours.value ? ['full', 'interval'] : ['full', 'first_half', 'second_half'];
  return parts.map(part => ({ value: part, label: t(`huvela.time_off.absences.day_parts.${part}`) }));
});

watch(selectedType, (type) => {
  if (!type) return;
  if (!type.attributes.openEnd) form.state.openEnd = false;
  if (!type.attributes.partialDays) form.state.dayPart = 'full';
});
watch(() => form.state.dayPart, (part) => {
  if (part !== 'full') form.state.endsOn = form.state.startsOn;
});

const record = useRecordAbsence();
const ask = usePreviewAbsence();
const pending = computed(() => record.pending || ask.pending);

function payloadOf(state: RecordState, token: string | null): RecordPayload {
  const partial = state.dayPart !== 'full';
  return {
    relationshipId: state.relationshipId,
    typeCode: state.typeCode,
    startsOn: state.startsOn,
    endsOn: state.openEnd ? null : (partial ? state.startsOn : state.endsOn || null),
    dayPart: state.dayPart,
    startTime: state.dayPart === 'interval' ? state.startTime || null : null,
    endTime: state.dayPart === 'interval' ? state.endTime || null : null,
    expectedEndEstimated: state.openEnd,
    note: state.note.trim() || null,
    previewToken: token,
  };
}

const touchedText = computed(() => {
  const touched = preview.value?.touched;
  if (!touched) return '';
  return touched.to
    ? t('huvela.time_off.absences.preview.touched_between', { from: format.date(touched.from), to: format.date(touched.to) })
    : t('huvela.time_off.absences.preview.touched_from', { from: format.date(touched.from) });
});

const submitLabel = computed(() => (preview.value ? t('huvela.time_off.absences.form.confirm') : t('huvela.time_off.absences.form.record')));

async function onSubmit() {
  const fields = Object.keys(form.state);
  if (!preview.value && form.state.startsOn < localToday()) {
    const answer = await ask.run({ action: 'record', ...payloadOf(form.state, null) });
    if (!answer) {
      showFailure(form, ask, fields);
      return;
    }
    preview.value = answer;
    return;
  }
  if (preview.value && !preview.value.allowed) return;
  const saved = await record.run(payloadOf(form.state, preview.value?.token ?? null), { idempotencyKey });
  if (!saved) {
    showFailure(form, record, fields);
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.time_off.absences.form.record_title')"
    :form-id="form.id"
    :submit-label="submitLabel"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.time_off.absences.form.record_intro') }}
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
        v-if="relationshipItems.length > 1"
        name="relationshipId"
        :label="t('huvela.time_off.absences.fields.relationship')"
        required
      >
        <USelect
          v-model="form.state.relationshipId"
          class="w-full"
          :items="relationshipItems"
        />
      </UFormField>
      <UFormField
        name="typeCode"
        :label="t('huvela.time_off.absences.fields.type')"
        :description="types.data?.recordsOnly ? t('huvela.time_off.absences.form.records_only') : undefined"
        required
      >
        <USelectMenu
          v-model="form.state.typeCode"
          class="w-full"
          value-key="value"
          :items="typeItems"
          :placeholder="t('huvela.time_off.absences.form.type_placeholder')"
        />
      </UFormField>
      <UFormField
        v-if="mayPartial"
        name="dayPart"
        :label="t('huvela.time_off.absences.fields.day_part')"
      >
        <USelect
          v-model="form.state.dayPart"
          class="w-full"
          :items="dayPartItems"
        />
      </UFormField>
      <UFormField
        name="startsOn"
        :label="form.state.dayPart === 'full' ? t('huvela.time_off.absences.fields.starts_on') : t('huvela.time_off.absences.fields.on')"
        required
      >
        <UInput
          v-model="form.state.startsOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="mayOpenEnd && form.state.dayPart === 'full'"
        name="openEnd"
        :label="t('huvela.time_off.absences.fields.open_end')"
        :description="t('huvela.time_off.absences.fields.open_end_help')"
      >
        <USwitch v-model="form.state.openEnd" />
      </UFormField>
      <UFormField
        v-if="form.state.dayPart === 'full' && !form.state.openEnd"
        name="endsOn"
        :label="t('huvela.time_off.absences.fields.ends_on')"
        :description="t('huvela.time_off.absences.fields.ends_on_help')"
        required
      >
        <UInput
          v-model="form.state.endsOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <div
        v-if="form.state.dayPart === 'interval'"
        class="grid grid-cols-1 gap-4 @md:grid-cols-2"
      >
        <UFormField
          name="startTime"
          :label="t('huvela.time_off.absences.fields.start_time')"
          required
        >
          <UInput
            v-model="form.state.startTime"
            type="time"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="endTime"
          :label="t('huvela.time_off.absences.fields.end_time')"
          required
        >
          <UInput
            v-model="form.state.endTime"
            type="time"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        name="note"
        :label="t('huvela.time_off.absences.fields.note')"
        :description="t('huvela.time_off.absences.fields.note_help')"
        :hint="t('huvela.time_off.absences.fields.optional')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UAlert
        v-if="preview"
        :color="preview.allowed ? 'warning' : 'error'"
        variant="subtle"
        icon="i-lucide-history"
        :title="preview.allowed ? t('huvela.time_off.absences.preview.title') : t('huvela.time_off.absences.preview.blocked_title')"
      >
        <template #description>
          <div class="flex flex-col gap-1">
            <span>{{ touchedText }}</span>
            <span v-if="preview.locks.length === 0">{{ t('huvela.time_off.absences.preview.no_locks') }}</span>
            <span
              v-for="lock in preview.locks"
              :key="lock.lockId"
            >
              {{ t('huvela.time_off.absences.preview.lock', { owner: lock.owner, from: format.date(lock.from), to: format.date(lock.to) }) }}
            </span>
            <span v-if="preview.needsBackdate && !preview.allowed">{{ t('huvela.time_off.absences.preview.needs_backdate') }}</span>
            <span v-if="preview.evidenceOnly">{{ t('huvela.time_off.absences.preview.evidence_only') }}</span>
          </div>
        </template>
      </UAlert>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
