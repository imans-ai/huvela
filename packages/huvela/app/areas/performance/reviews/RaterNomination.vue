<script setup lang="ts">
import { computed, ref } from 'vue';
import { useNomineeOptions, useRaterCommands } from './queries';
import type { ReviewView } from './types';

const props = defineProps<{ review: ReviewView; nominations: NonNullable<ReviewView['nominations']> }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const confirm = useImansConfirm();
const search = ref('');
const personId = ref<string | undefined>();
const relation = ref<'peer' | 'other' | undefined>(props.nominations.relations[0]);
const selectedRater = ref('');
const acceptWarnings = ref(false);
const options = useNomineeOptions(() => props.review.id, search);
const commands = useRaterCommands(() => props.review.id, selectedRater);
const operator = computed(() => props.review.role !== 'reviewee');
const open = computed(() => props.review.state === 'nominating' || (operator.value && props.review.state === 'collecting'));
const error = ref<string | null>(null);

async function add(): Promise<void> {
  if (!personId.value || !relation.value) return;
  const command = operator.value ? commands.confirm : commands.propose;
  if (await command.run({ nominees: [{ personId: personId.value, relation: relation.value, acceptWarnings: acceptWarnings.value }] }, { expectedVersion: props.review.version })) {
    personId.value = undefined;
    acceptWarnings.value = false;
    emit('changed');
  }
  error.value = command.message ?? null;
}

async function confirmList(): Promise<void> {
  if (await commands.confirm.run({}, { expectedVersion: props.review.version })) emit('changed');
  error.value = commands.confirm.message ?? null;
}

async function remove(row: { id: string; version: number }): Promise<void> {
  if (!await confirm({ title: t('huvela.performance.anonymous.remove'), confirmLabel: t('huvela.performance.anonymous.remove') })) return;
  selectedRater.value = row.id;
  if (await commands.remove.run({}, { expectedVersion: row.version })) emit('changed');
  error.value = commands.remove.message ?? null;
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <h3 class="font-heading text-base font-semibold text-highlighted">
      {{ t('huvela.performance.anonymous.nominations') }}
    </h3>
    <p class="text-sm text-muted">
      {{ t('huvela.performance.anonymous.answered', nominations.answered) }} · {{ t('huvela.performance.anonymous.added', nominations.added) }}
    </p>
    <ul
      role="list"
      class="flex flex-col gap-2"
    >
      <li
        v-for="row in nominations.rows"
        :key="row.id"
        class="flex min-h-16 flex-col gap-1"
      >
        <span>{{ row.displayName }} · {{ t(`huvela.performance.relations.${row.relation}`) }}</span>
        <span class="text-sm text-muted">{{ t(`huvela.performance.rater_states.${row.state}`) }}</span>
        <span v-if="row.declineReason">{{ t(`huvela.performance.anonymous.reasons.${row.declineReason}`) }}</span>
        <UButton
          v-if="operator && open && ['proposed', 'invited', 'in_progress'].includes(row.state)"
          class="min-h-16 self-start"
          variant="outline"
          :label="t('huvela.performance.anonymous.remove')"
          @click="remove(row)"
        />
      </li>
    </ul>
    <div
      v-if="open && nominations.relations.length"
      class="flex flex-col gap-3"
    >
      <UFormField :label="t('huvela.performance.anonymous.search')">
        <UInput
          v-model="search"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t('huvela.performance.anonymous.person')">
        <USelect
          v-model="personId"
          class="w-full"
          :items="(options.data ?? []).map((item) => ({ value: item.personId, label: item.displayName }))"
        />
      </UFormField>
      <UFormField :label="t('huvela.performance.anonymous.relation')">
        <USelect
          v-model="relation"
          class="w-full"
          :items="nominations.relations.map((value) => ({ value, label: t(`huvela.performance.relations.${value}`) }))"
        />
      </UFormField>
      <UCheckbox
        v-model="acceptWarnings"
        :label="t('huvela.performance.anonymous.acceptWarnings')"
      />
      <UButton
        class="min-h-16 self-start"
        :disabled="!personId || !relation"
        :loading="commands.propose.pending || commands.confirm.pending"
        :label="t(operator ? 'huvela.performance.anonymous.add' : 'huvela.performance.anonymous.propose')"
        @click="add"
      />
      <UButton
        v-if="operator && review.state === 'nominating'"
        class="min-h-16 self-start"
        variant="outline"
        :loading="commands.confirm.pending"
        :label="t('huvela.performance.anonymous.confirm')"
        @click="confirmList"
      />
    </div>
    <ImansFormError :message="error" />
  </section>
</template>
