<script setup lang="ts">
/**
 * Adds an Organization day to the calendar shown, in a slideover on the pattern of the structure
 * module's `LegalEntityForm`: a public holiday the Country Pack does not ship, or a day the employer
 * observes, on the selected Establishment or, with none selected, on the whole Legal Entity.
 *
 * Opened from a day of the year grid, it starts on that `date` and first says what the day already
 * is (`facts`), with a Remove action on each Organization Day. Nothing changes until the
 * form is saved or a removal is confirmed.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import CalendarDayFacts from './CalendarDayFacts.vue';
import { useRemoveCalendarDay } from './queries';
import { type CalendarDayRow, type Holiday, ORGANIZATION_DAY_KINDS, dayFormInput, dayFormSchema, dayFormState } from './types';
import type { GridDayFacts } from './year-grid';

const props = defineProps<{
  legalEntityId: string;
  establishmentId: string | null;
  /** The name of the Establishment or Legal Entity the day goes on. */
  placeName: string;
  year: number;
  /** The day the form starts on; 1 January of `year` when absent. */
  date?: string | null;
  /** What that day already is, shown above the fields. */
  facts?: GridDayFacts | null;
}>();
const emit = defineEmits<{ saved: [day: CalendarDayRow]; removed: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const form = useImansForm(dayFormSchema, dayFormState(props.year, props.date));
const removal = useRemoveCalendarDay();
let idempotencyKey = `calendar:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(dayFormState(props.year, props.date));
  idempotencyKey = `calendar:${globalThis.crypto.randomUUID()}`;
});

const kindItems = computed(() => ORGANIZATION_DAY_KINDS.map(kind => ({ value: kind, label: t(`huvela.calendar.day_kinds_organization.${kind}`) })));

type Body = ReturnType<typeof dayFormInput>;
const create = useHuvelaCommand<Body, CalendarDayRow>('POST', '/api/huvela/ui/calendar/days');

const nameOf = (holiday: Holiday) => ('key' in holiday.name ? t(holiday.name.key) : holiday.name.text);
const ownDays = computed(() => (props.facts?.holidays ?? []).filter(holiday => holiday.day !== null));

async function remove(holiday: Holiday) {
  if (holiday.day && await removal.run(holiday.day, nameOf(holiday))) emit('removed');
}

async function onSubmit() {
  const saved = await create.run(dayFormInput(form.state, { legalEntityId: props.legalEntityId, establishmentId: props.establishmentId }), { idempotencyKey });
  if (!saved) {
    const message = create.message ?? '';
    const named = create.fields.filter(field => field in form.state);
    form.clearErrors();
    if (named.length > 0) form.setServerErrors(Object.fromEntries(named.map(field => [field, message])));
    else form.formError.value = message;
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
    :title="t('huvela.calendar.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.calendar.form.add')"
    :loading="create.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      <div class="flex flex-col gap-4">
        <p>{{ t('huvela.calendar.form.intro', { place: placeName }) }}</p>
        <div
          v-if="date && facts"
          class="flex flex-col gap-3 rounded-md border border-default p-3"
        >
          <CalendarDayFacts
            :date="date"
            :kind="facts.kind"
            :holidays="facts.holidays"
            :rest-source="facts.restSource"
          />
          <div
            v-if="ownDays.length > 0"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-for="holiday in ownDays"
              :key="holiday.day?.id"
              :label="t('huvela.calendar.page.remove_named', { name: nameOf(holiday) })"
              icon="i-lucide-trash-2"
              color="neutral"
              variant="outline"
              :loading="removal.pending"
              @click="remove(holiday)"
            />
          </div>
        </div>
      </div>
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
        name="kind"
        :label="t('huvela.calendar.fields.kind')"
        required
      >
        <USelect
          v-model="form.state.kind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        name="date"
        :label="t('huvela.calendar.fields.date')"
        required
      >
        <UInput
          v-model="form.state.date"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="label"
        :label="t('huvela.calendar.fields.name')"
        required
      >
        <UInput
          v-model="form.state.label"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="source"
        :label="t('huvela.calendar.fields.source')"
        :description="t('huvela.calendar.form.source_help')"
      >
        <UInput
          v-model="form.state.source"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
