<script setup lang="ts">
/**
 * Edits the Work Hand-over: each topic the leaver passes on, who takes it, its state and its due
 * day. The leaver, the line manager and HR fill it; the list as saved replaces the one held, and
 * nothing is reassigned in another module from here.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../../people';
import { useOffboardingCommands } from './queries';
import { HANDOVER_STATES, type HandoverItemView, type HandoverState } from './types';

const props = defineProps<{ caseId: string; version: number; items: readonly HandoverItemView[] }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding.handover';

interface ItemState {
  id: string | null;
  topic: string;
  description: string;
  successorPersonId: string | null;
  state: HandoverState;
  dueOn: string;
}

interface HandoverFormState {
  items: ItemState[];
}

const schema = z.object({
  items: z.array(z.object({
    id: z.string().nullable(),
    topic: z.string().trim().min(1).max(200),
    description: z.string().max(2000),
    successorPersonId: z.string().nullable(),
    state: z.enum(HANDOVER_STATES),
    dueOn: z.string(),
  })).max(50),
});

const initial = (): HandoverFormState => ({
  items: props.items.map(item => ({
    id: item.id,
    topic: item.topic,
    description: item.description ?? '',
    successorPersonId: item.successorPersonId,
    state: item.state,
    dueOn: item.dueOn ?? '',
  })),
});
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const stateItems = computed(() => HANDOVER_STATES.map(value => ({ value, label: t(`${KEY}.states.${value}`) })));

function add(): void {
  form.state.items.push({ id: null, topic: '', description: '', successorPersonId: null, state: 'open', dueOn: '' });
}

function remove(index: number): void {
  form.state.items.splice(index, 1);
}

async function onSubmit(): Promise<void> {
  const saved = await commands.handover.run({
    caseId: props.caseId,
    items: form.state.items.map(item => ({
      id: item.id,
      topic: item.topic.trim(),
      description: item.description.trim() === '' ? null : item.description.trim(),
      successorPersonId: item.successorPersonId,
      state: item.state,
      dueOn: item.dueOn === '' ? null : item.dueOn,
    })),
  }, { expectedVersion: props.version });
  if (!saved) {
    form.formError.value = commands.handover.message ?? null;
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
    :loading="commands.handover.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.form_intro`) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <fieldset
        v-for="(item, index) in form.state.items"
        :key="item.id ?? `new-${index}`"
        class="flex flex-col gap-3 rounded-md border border-default p-3"
      >
        <legend class="px-1 text-sm font-medium text-highlighted">
          {{ t(`${KEY}.item`, { number: index + 1 }) }}
        </legend>
        <UFormField
          :name="`items.${index}.topic`"
          :label="t(`${KEY}.topic`)"
          required
        >
          <UInput
            v-model="item.topic"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :name="`items.${index}.description`"
          :label="t(`${KEY}.description`)"
        >
          <UTextarea
            v-model="item.description"
            class="w-full"
            :rows="2"
          />
        </UFormField>
        <UFormField
          :name="`items.${index}.successorPersonId`"
          :label="t(`${KEY}.successor`)"
        >
          <PersonPicker
            v-model="item.successorPersonId"
            :label="t(`${KEY}.successor`)"
          />
        </UFormField>
        <div class="flex flex-col gap-3 @3xl:flex-row">
          <UFormField
            :name="`items.${index}.state`"
            :label="t(`${KEY}.state`)"
            class="flex-1"
          >
            <USelect
              v-model="item.state"
              class="w-full"
              :items="stateItems"
            />
          </UFormField>
          <UFormField
            :name="`items.${index}.dueOn`"
            :label="t(`${KEY}.due_on`)"
            class="flex-1"
          >
            <UInput
              v-model="item.dueOn"
              type="date"
              class="w-full"
            />
          </UFormField>
        </div>
        <div>
          <UButton
            icon="i-lucide-trash-2"
            color="neutral"
            variant="ghost"
            :label="t(`${KEY}.remove`)"
            @click="remove(index)"
          />
        </div>
      </fieldset>
      <div>
        <UButton
          icon="i-lucide-plus"
          color="neutral"
          variant="outline"
          :label="t(`${KEY}.add`)"
          @click="add"
        />
      </div>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
