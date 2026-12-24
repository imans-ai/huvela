<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ id: string; version: number }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const toast = useToast();
const confirm = useImansConfirm();
const ns = 'huvela.goals.closing';
const path = () => `/api/huvela/ui/goals/cycles/${props.id}/closing`;
const worklist = useHuvelaQuery<{ rows: { id: string; title: string; assessment: 'self' | 'review' | null; pendingPlan: boolean }[] }>(path);
const command = useHuvelaCommand<Record<string, never>, { version: number }>('POST', path);

async function close() {
  const version = props.version;
  const label = t(`${ns}.close_cycle`);
  if (!(await confirm({ title: label, description: t(`${ns}.close_notice`), confirmLabel: label }))) return;
  if (await command.run({}, { expectedVersion: version })) emit('changed');
  else toast.add({ title: command.message ?? '', color: 'error' });
}
</script>

<template>
  <HuvelaRegion :query="worklist">
    <template #default="{ data }">
      <section class="flex flex-col items-start gap-4">
        <ImansSectionHeader
          :title="t(`${ns}.worklist`)"
          :description="t(`${ns}.close_notice`)"
          :level="3"
        />
        <ul
          v-if="data.rows.length"
          class="flex flex-col gap-2"
        >
          <li
            v-for="row in data.rows"
            :key="row.id"
            class="flex flex-col gap-1"
          >
            <UButton
              :to="`/huvela/goals/${row.id}`"
              :label="row.title"
              variant="link"
              color="neutral"
            />
            <span
              v-if="row.assessment"
              class="text-sm text-muted"
            >{{ t(`${ns}.pending.${row.assessment}`) }}</span>
            <span
              v-if="row.pendingPlan"
              class="text-sm text-muted"
            >{{ t(`${ns}.pending.plan`) }}</span>
          </li>
        </ul>
        <p v-else>
          {{ t(`${ns}.nothing_pending`) }}
        </p>
        <UButton
          :label="t(`${ns}.close_cycle`)"
          :loading="command.pending"
          color="primary"
          @click="close"
        />
      </section>
    </template>
  </HuvelaRegion>
</template>
