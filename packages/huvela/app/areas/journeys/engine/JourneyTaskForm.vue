<script setup lang="ts">
/**
 * Adds an ad hoc Task to one running Journey: a title, its Phase, who owns it (the line manager,
 * the Unit Head, HR or a Journey Role) and, optionally, a due day counted from the Journey's
 * primary Reference Date. It is kept with its reason; nothing is ever deleted.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useJourneyCommands } from './queries';
import type { DueRule, ItemOwner, JourneyView } from './types';

const props = defineProps<{ journey: JourneyView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useJourneyCommands();

const OWNER_KINDS = ['line_manager', 'unit_head', 'hr', 'role'] as const;
type OwnerKind = (typeof OWNER_KINDS)[number];

interface TaskState {
  title: string;
  phase: string;
  ownerKind: OwnerKind;
  role: string;
  offset: number | null;
  reason: string;
}

const schema = z.object({
  title: z.string().trim().min(1).max(200),
  phase: z.string().min(1),
  ownerKind: z.enum(OWNER_KINDS),
  role: z.string(),
  offset: z.number().int().min(-550).max(550).nullable(),
  reason: z.string().trim().min(1).max(500),
}).refine(value => value.ownerKind !== 'role' || /^[a-z][a-z0-9_]*$/.test(value.role), { path: ['role'], message: 'role' });

const initial = (): TaskState => ({ title: '', phase: props.journey.phases[0]?.key ?? '', ownerKind: 'line_manager', role: '', offset: null, reason: '' });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const phaseItems = computed(() => props.journey.phases.map(phase => ({ value: phase.key, label: phase.titleKey ? t(phase.titleKey) : phase.title })));
const ownerItems = computed(() => OWNER_KINDS.map(value => ({ value, label: t(`huvela.journeys.engine.owners.${value}`) })));

function ownerOf(state: TaskState): ItemOwner {
  switch (state.ownerKind) {
    case 'line_manager':
      return { kind: 'line_manager', level: 1 };
    case 'unit_head':
      return { kind: 'unit_head' };
    case 'hr':
      return { kind: 'profile_holders', profile: 'hr_generalist' };
    case 'role':
      return { kind: 'role', role: state.role };
  }
}

function dueOf(state: TaskState): DueRule | null {
  if (state.offset === null) return null;
  return { kind: 'reference', reference: props.journey.primaryReference, offset: Math.abs(state.offset), unit: 'calendar', direction: state.offset < 0 ? 'before' : 'after' };
}

async function onSubmit(): Promise<void> {
  const saved = await commands.addTask.run({
    journeyId: props.journey.id, title: form.state.title, phase: form.state.phase, owner: ownerOf(form.state), due: dueOf(form.state), reason: form.state.reason,
  }, { expectedVersion: props.journey.version });
  if (!saved) {
    form.formError.value = commands.addTask.message ?? null;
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
    :title="t('huvela.journeys.engine.add_task.title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.engine.add_task.submit')"
    :loading="commands.addTask.pending"
    :dirty="form.isDirty.value"
  >
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="title"
        :label="t('huvela.journeys.engine.fields.title')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="phase"
        :label="t('huvela.journeys.engine.fields.phase')"
        required
      >
        <USelect
          v-model="form.state.phase"
          class="w-full"
          :items="phaseItems"
        />
      </UFormField>
      <UFormField
        name="ownerKind"
        :label="t('huvela.journeys.engine.fields.owner')"
        required
      >
        <USelect
          v-model="form.state.ownerKind"
          class="w-full"
          :items="ownerItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.ownerKind === 'role'"
        name="role"
        :label="t('huvela.journeys.engine.roles.role')"
        required
      >
        <UInput
          v-model="form.state.role"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="offset"
        :label="t('huvela.journeys.engine.fields.offset')"
        :description="t('huvela.journeys.engine.fields.offset_help', { reference: t(`huvela.journeys.engine.reference_dates.${journey.primaryReference}`) })"
      >
        <UInputNumber
          v-model="form.state.offset"
          class="w-full"
          :min="-550"
          :max="550"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.journeys.engine.fields.reason')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
