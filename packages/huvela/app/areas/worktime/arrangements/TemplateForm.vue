<script setup lang="ts">
/**
 * Creates or edits a Shift Template in a slideover: its segments in local wall time (a segment may
 * end, or start, on the next day), the punch window and the holiday treatment. Saving a change adds
 * a version; schedules keep the version they pinned until they are saved again.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type TemplateState, newIdempotencyKey, templateInput, templateSchema, templateState } from './forms';
import { HOLIDAY_TREATMENTS, SEGMENT_KINDS, type ShiftTemplateView, contractualOf, hoursOf } from './types';

const props = withDefaults(defineProps<{ template?: ShiftTemplateView | null }>(), { template: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.worktime.arrangements';
const editing = computed(() => Boolean(props.template));
const form = useImansForm(templateSchema, templateState(props.template) as TemplateState);
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(templateState(props.template));
  idempotencyKey = newIdempotencyKey();
});

const kindItems = computed(() => SEGMENT_KINDS.map(value => ({ value, label: t(`${KEY}.segment_kinds.${value}`) })));
const holidayItems = computed(() => HOLIDAY_TREATMENTS.map(value => ({ value, label: t(`${KEY}.holiday_treatments.${value}`) })));
const recordingItems = computed(() => (['punched', 'pre_assigned'] as const).map(value => ({ value, label: t(`${KEY}.recordings.${value}`) })));
const total = computed(() => hoursOf(contractualOf(templateInput(form.state as TemplateState).content)));

function addSegment() {
  const last = form.state.segments.at(-1);
  form.state.segments.push({ kind: 'work', from: last?.to ?? '08:00', fromNextDay: last?.toNextDay ?? false, to: last?.to ?? '12:00', toNextDay: last?.toNextDay ?? false, paid: true, recording: 'punched', location: 'remote' });
}

function removeSegment(index: number) {
  form.state.segments.splice(index, 1);
}

const create = useHuvelaCommand<ReturnType<typeof templateInput>, ShiftTemplateView>('POST', '/api/huvela/ui/worktime/templates');
const change = useHuvelaCommand<ReturnType<typeof templateInput>, ShiftTemplateView>('PATCH', () => `/api/huvela/ui/worktime/templates/${props.template?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const input = templateInput(form.state as TemplateState);
  const saved = editing.value
    ? await change.run(input, { expectedVersion: props.template!.version })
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
    :title="editing ? t(`${KEY}.templates.edit_title`) : t(`${KEY}.templates.create_title`)"
    :form-id="form.id"
    :submit-label="editing ? t(`${KEY}.form.save`) : t(`${KEY}.form.create`)"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.templates.intro`) }}
    </template>
    <UForm
      :id="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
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
      <fieldset class="flex flex-col gap-3">
        <legend class="mb-2 text-sm font-medium text-highlighted">
          {{ t(`${KEY}.templates.segments`) }} · {{ total }}
        </legend>
        <div
          v-for="(segment, index) in form.state.segments"
          :key="index"
          class="flex flex-col gap-2 rounded-md border border-default p-3"
        >
          <USelect
            v-model="segment.kind"
            :items="kindItems"
            :aria-label="t(`${KEY}.fields.segment_kind`)"
          />
          <div class="grid grid-cols-2 gap-2">
            <UFormField :label="t(`${KEY}.fields.from`)">
              <UInput
                v-model="segment.from"
                type="time"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t(`${KEY}.fields.to`)">
              <UInput
                v-model="segment.to"
                type="time"
                class="w-full"
              />
            </UFormField>
          </div>
          <div class="flex flex-wrap gap-4">
            <UCheckbox
              v-model="segment.fromNextDay"
              :label="t(`${KEY}.fields.from_next_day`)"
            />
            <UCheckbox
              v-model="segment.toNextDay"
              :label="t(`${KEY}.fields.to_next_day`)"
            />
            <UCheckbox
              v-if="segment.kind === 'break'"
              v-model="segment.paid"
              :label="t(`${KEY}.fields.paid`)"
            />
          </div>
          <USelect
            v-if="segment.kind === 'break'"
            v-model="segment.recording"
            :items="recordingItems"
            :aria-label="t(`${KEY}.fields.recording`)"
          />
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-trash-2"
            :label="t(`${KEY}.templates.remove_segment`)"
            @click="removeSegment(index)"
          />
        </div>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-plus"
          :label="t(`${KEY}.templates.add_segment`)"
          @click="addSegment"
        />
      </fieldset>
      <div class="grid grid-cols-2 gap-2">
        <UFormField
          name="leadMinutes"
          :label="t(`${KEY}.fields.lead_minutes`)"
        >
          <UInput
            v-model.number="form.state.leadMinutes"
            type="number"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="lagMinutes"
          :label="t(`${KEY}.fields.lag_minutes`)"
        >
          <UInput
            v-model.number="form.state.lagMinutes"
            type="number"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        name="holidayTreatment"
        :label="t(`${KEY}.fields.holiday_treatment`)"
      >
        <USelect
          v-model="form.state.holidayTreatment"
          class="w-full"
          :items="holidayItems"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
