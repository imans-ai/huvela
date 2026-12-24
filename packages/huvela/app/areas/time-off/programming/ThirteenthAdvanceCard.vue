<script setup lang="ts">
/**
 * The 13th-salary advance with vacation: "Receive half your 13th salary with your vacation", open
 * during the month the Country Pack names. The worker asks for it or withdraws it.
 */
import { computed } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import type { ElectionRow } from './types';

const props = defineProps<{
  relationshipId: string;
  election: ElectionRow | null;
  window: { readonly open: boolean; readonly from: string; readonly to: string; readonly reference: string } | null;
}>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const requested = computed(() => props.election?.state === 'requested');
const elect = useHuvelaCommand<{ relationshipId: string }, ElectionRow>('POST', '/api/huvela/ui/time-off/vacation/me/thirteenth');
const withdraw = useHuvelaCommand<Record<string, never>, ElectionRow>('POST', () => `/api/huvela/ui/time-off/vacation/me/thirteenth/${props.election?.id ?? ''}/withdraw`);

async function ask() {
  const done = await elect.run({ relationshipId: props.relationshipId }, { idempotencyKey: `time-off:thirteenth:${props.relationshipId}:${props.window?.from ?? ''}` });
  if (!done) {
    toast.add({ title: elect.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  emit('changed');
}

async function undo() {
  if (!props.election) return;
  const done = await withdraw.run({}, { expectedVersion: props.election.version });
  if (!done) {
    toast.add({ title: withdraw.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  emit('changed');
}
</script>

<template>
  <UCard v-if="window">
    <div class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.time_off_programming.thirteenth.title')"
        :heading-level="3"
      />
      <p>{{ t('huvela.time_off_programming.thirteenth.sentence') }}</p>
      <p
        v-if="requested && election"
        class="text-success"
      >
        {{ t('huvela.time_off_programming.thirteenth.requested', { date: format.date(election.requestedOn) }) }}
      </p>
      <p
        v-else-if="window.open"
        class="text-muted"
      >
        {{ t('huvela.time_off_programming.thirteenth.open_until', { date: format.date(window.to) }) }}
      </p>
      <p
        v-else
        class="text-muted"
      >
        {{ t('huvela.time_off_programming.thirteenth.closed', { from: format.date(window.from), to: format.date(window.to) }) }}
      </p>
      <div
        v-if="window.open"
        class="flex justify-end"
      >
        <UButton
          v-if="!requested"
          :label="t('huvela.time_off_programming.thirteenth.ask')"
          color="primary"
          :loading="elect.pending"
          @click="ask"
        />
        <UButton
          v-else
          :label="t('huvela.time_off_programming.thirteenth.withdraw')"
          color="neutral"
          variant="outline"
          :loading="withdraw.pending"
          @click="undo"
        />
      </div>
    </div>
  </UCard>
</template>
