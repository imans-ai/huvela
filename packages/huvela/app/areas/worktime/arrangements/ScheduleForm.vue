<script setup lang="ts">
/**
 * Creates or edits a Work Schedule in a slideover: a pattern (a cycle of days, each a Shift Template
 * or a rest day; "weekly" is a seven-day cycle starting on Monday), a flexible schedule (a target per
 * weekday and an optional core window), a rostered one or an "as worked" one. The kind is chosen at
 * creation and never changes. Saving a change adds a version; Arrangements keep the version they
 * pinned until a Movement moves them.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type ScheduleState, newIdempotencyKey, scheduleInput, scheduleSchema, scheduleState } from './forms';
import { SCHEDULE_KINDS, type ScheduleView, type ShiftTemplateView } from './types';

const props = withDefaults(defineProps<{ schedule?: ScheduleView | null; templates: readonly ShiftTemplateView[] }>(), { schedule: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.worktime.arrangements';
const editing = computed(() => Boolean(props.schedule));
const form = useImansForm(scheduleSchema, scheduleState(props.schedule) as ScheduleState);
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(scheduleState(props.schedule));
  idempotencyKey = newIdempotencyKey();
});

const REST = '_rest';
const kindItems = computed(() => SCHEDULE_KINDS.map(value => ({ value, label: t(`${KEY}.schedule_kinds.${value}`) })));
const dayItems = computed(() => [
  { value: REST, label: t(`${KEY}.schedules.rest_day`) },
  ...props.templates.filter(item => item.active).map(item => ({ value: item.id, label: item.name })),
]);
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

function cycleLabel(index: number): string {
  const weekly = form.state.cycle.length % 7 === 0;
  return weekly ? t(`${KEY}.weekdays.${WEEKDAYS[index % 7]}`) : t(`${KEY}.schedules.cycle_day`, { day: index + 1 });
}

function dayModel(index: number) {
  return computed({
    get: () => form.state.cycle[index] || REST,
    set: (value: string) => {
      form.state.cycle[index] = value === REST ? '' : value;
    },
  });
}

const days = computed(() => form.state.cycle.map((_, index) => dayModel(index)));

function addDay() {
  form.state.cycle.push('');
}

function removeDay() {
  if (form.state.cycle.length > 1) form.state.cycle.pop();
}

const create = useHuvelaCommand<ReturnType<typeof scheduleInput>, ScheduleView>('POST', '/api/huvela/ui/worktime/schedules');
const change = useHuvelaCommand<ReturnType<typeof scheduleInput>, ScheduleView>('PATCH', () => `/api/huvela/ui/worktime/schedules/${props.schedule?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const input = scheduleInput(form.state as ScheduleState);
  const saved = editing.value
    ? await change.run(input, { expectedVersion: props.schedule!.version })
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
    :title="editing ? t(`${KEY}.schedules.edit_title`) : t(`${KEY}.schedules.create_title`)"
    :form-id="form.id"
    :submit-label="editing ? t(`${KEY}.form.save`) : t(`${KEY}.form.create`)"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.schedules.intro`) }}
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
      <UFormField
        name="kind"
        :label="t(`${KEY}.fields.schedule_kind`)"
        :description="t(`${KEY}.schedule_kinds_help.${form.state.kind}`)"
      >
        <USelect
          v-model="form.state.kind"
          class="w-full"
          :items="kindItems"
          :disabled="editing"
        />
      </UFormField>
      <fieldset
        v-if="form.state.kind === 'pattern'"
        class="flex flex-col gap-2"
      >
        <legend class="mb-2 text-sm font-medium text-highlighted">
          {{ t(`${KEY}.schedules.cycle`, { days: form.state.cycle.length }) }}
        </legend>
        <UFormField
          v-for="(day, index) in days"
          :key="index"
          :label="cycleLabel(index)"
        >
          <USelect
            v-model="day.value"
            class="w-full"
            :items="dayItems"
          />
        </UFormField>
        <div class="flex flex-wrap gap-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-plus"
            :label="t(`${KEY}.schedules.add_day`)"
            @click="addDay"
          />
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-minus"
            :label="t(`${KEY}.schedules.remove_day`)"
            :disabled="form.state.cycle.length <= 1"
            @click="removeDay"
          />
        </div>
      </fieldset>
      <fieldset
        v-if="form.state.kind === 'flexible'"
        class="flex flex-col gap-2"
      >
        <legend class="mb-2 text-sm font-medium text-highlighted">
          {{ t(`${KEY}.schedules.targets`) }}
        </legend>
        <UFormField
          v-for="(weekday, index) in WEEKDAYS"
          :key="weekday"
          :label="t(`${KEY}.weekdays.${weekday}`)"
        >
          <UInput
            v-model.number="form.state.targets[index]"
            type="number"
            step="0.25"
            min="0"
            max="24"
            class="w-full"
          />
        </UFormField>
        <div class="grid grid-cols-2 gap-2">
          <UFormField :label="t(`${KEY}.fields.core_from`)">
            <UInput
              v-model="form.state.coreFrom"
              type="time"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${KEY}.fields.core_to`)">
            <UInput
              v-model="form.state.coreTo"
              type="time"
              class="w-full"
            />
          </UFormField>
        </div>
      </fieldset>
      <UCheckbox
        v-if="editing && !props.schedule?.builtin"
        v-model="form.state.active"
        :label="t(`${KEY}.fields.active`)"
      />
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
