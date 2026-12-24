<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

const props = defineProps<{ planId: string }>();
const { t } = useI18n();
const format = useTimeFormat();
const key = 'huvela.occupational_health.plan_action';
const types = ['task', 'equipment', 'schedule', 'place', 'temporary_reassignment'] as const;
const states = ['proposed', 'agreed', 'in_place', 'ineffective', 'declined', 'ended'] as const;
const schema = z.object({ type: z.enum(types), state: z.enum(states), dueOn: z.iso.date(), checkOn: z.union([z.literal(''), z.iso.date()]) });
type Fields = z.infer<typeof schema>;
type Measure = Omit<Fields, 'checkOn'> & { checkOn: string | null; id: string; version: number; ownerPersonId: string; evidenceId: string | null; movementId: string | null };
const path = `/api/huvela/ui/occupational-health/adaptation/${props.planId}`;
const plan = useHuvelaQuery<{ state: string; accommodations: Measure[] }>(path);
const command = useHuvelaCommand<Omit<Fields, 'checkOn'> & { accommodationId: string; checkOn?: string; ownerPersonId: string; evidenceId?: string; movementId?: string }, { id: string }>('PATCH', `${path}/accommodations`);
const selected = ref<Measure>();
const open = ref(false);
const form = reactive<Fields>({ type: 'task', state: 'proposed', dueOn: '', checkOn: '' });
const measureLabel = (group: 'types' | 'states', value: string) => t(`huvela.occupational_health.adaptation.measure_${group}.${value}`);
const typeChoices = computed(() => types.map(value => ({ value, label: measureLabel('types', value) })));
const stateChoices = computed(() => states.map(value => ({ value, label: measureLabel('states', value) })));
function edit(row: Measure) {
  selected.value = row;
  Object.assign(form, { type: row.type, state: row.state, dueOn: row.dueOn, checkOn: row.checkOn ?? '' });
  open.value = true;
}
async function submit() {
  const row = selected.value;
  if (!row || !await command.run({ ...form, checkOn: form.checkOn || undefined, accommodationId: row.id,
    ownerPersonId: row.ownerPersonId, evidenceId: row.evidenceId ?? undefined, movementId: row.movementId ?? undefined }, { expectedVersion: row.version })) return;
  open.value = false;
  await plan.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="plan"
    :empty="{ icon: 'i-lucide-accessibility', title: t(`${key}.no_accommodations`) }"
  >
    <template #default="{ data }">
      <ImansSectionHeader :title="t(`${key}.accommodations`)" />
      <ImansEmptyState
        v-if="!data.accommodations.length"
        icon="i-lucide-accessibility"
        :title="t(`${key}.no_accommodations`)"
      />
      <ul
        v-else
        class="divide-y divide-default"
      >
        <li
          v-for="row in data.accommodations"
          :key="row.id"
          class="flex flex-wrap items-center justify-between gap-3 py-3"
        >
          <div>
            <p>{{ measureLabel('types', row.type) }} · {{ measureLabel('states', row.state) }}</p>
            <p class="text-muted">
              {{ t(`${key}.due_on`) }}: {{ format.date(row.dueOn) }}
            </p>
            <p
              v-if="row.checkOn"
              class="text-muted"
            >
              {{ t(`${key}.check_on`) }}: {{ format.date(row.checkOn) }}
            </p>
          </div>
          <UButton
            v-if="data.state !== 'closed'"
            variant="outline"
            :label="t(`${key}.edit_accommodation`)"
            @click="edit(row)"
          />
        </li>
      </ul>
    </template>
  </HuvelaRegion>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.edit_accommodation`)"
    form-id="edit-accommodation"
    :loading="command.pending"
  >
    <UForm
      id="edit-accommodation"
      :state="form"
      :schema="schema"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <UFormField
        name="type"
        :label="t(`${key}.measure_type`)"
        required
      >
        <USelect
          v-model="form.type"
          :items="typeChoices"
        />
      </UFormField>
      <UFormField
        name="state"
        :label="t(`${key}.measure_state`)"
        required
      >
        <USelect
          v-model="form.state"
          :items="stateChoices"
        />
      </UFormField>
      <UFormField
        name="dueOn"
        :label="t(`${key}.due_on`)"
        required
      >
        <UInput
          v-model="form.dueOn"
          type="date"
        />
      </UFormField>
      <UFormField
        name="checkOn"
        :label="t(`${key}.check_on`)"
      >
        <UInput
          v-model="form.checkOn"
          type="date"
        />
      </UFormField>
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>
