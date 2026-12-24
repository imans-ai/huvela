<script setup lang="ts">
/**
 * The viewer's goals worklist (`attention`): hand-over notes they may still leave, goals to review
 * after a change of manager, collective goals whose Accountable is vacant or whose unit closed, and
 * Key Results whose Reporter left. Updates owed are on My goals. Each row says what to do and leads
 * to the goal; a hand-over note opens its form. Nothing is moved by itself.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import HandoverNoteForm from './HandoverNoteForm.vue';
import type { AttentionKind, AttentionRow } from './model';
import { useGoalsAttention } from './queries';

const props = withDefaults(defineProps<{ cycleId?: string | null }>(), { cycleId: null });

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const KEY = 'huvela.goals.updates.attention';
const SHOWN: readonly AttentionKind[] = ['handover_note', 'review_after_change', 'accountable_vacant', 'unit_closed', 'reporter_gone'];
const attention = useGoalsAttention(() => props.cycleId);
const rows = computed(() => (attention.data ?? []).filter(row => SHOWN.includes(row.kind)));
const handover = ref<AttentionRow | null>(null);
const handoverOpen = ref(false);

const ICONS: Record<AttentionKind, string> = {
  update_due: 'i-lucide-calendar-clock',
  stale: 'i-lucide-clock-alert',
  handover_note: 'i-lucide-notebook-pen',
  review_after_change: 'i-lucide-user-round-cog',
  accountable_vacant: 'i-lucide-user-round-x',
  unit_closed: 'i-lucide-building',
  reporter_gone: 'i-lucide-user-round-minus',
};

function openHandover(row: AttentionRow): void {
  handover.value = row;
  handoverOpen.value = true;
}

async function onSaved(): Promise<void> {
  toast.add({ title: t('huvela.goals.updates.handover.saved'), color: 'success' });
  await attention.refresh();
}
</script>

<template>
  <section
    v-if="rows.length > 0"
    class="flex flex-col gap-3"
  >
    <ImansSectionHeader
      :title="t(`${KEY}.title`)"
      :description="t(`${KEY}.description`)"
      :level="2"
    />
    <ul class="flex flex-col gap-2">
      <li
        v-for="row in rows"
        :key="`${row.kind}:${row.goalId}`"
        class="flex min-h-16 flex-col gap-3 rounded-md border border-default p-4 @3xl:flex-row @3xl:items-center @3xl:justify-between"
      >
        <div class="flex items-start gap-3">
          <UIcon
            :name="ICONS[row.kind]"
            class="mt-1 size-5 shrink-0 text-muted"
          />
          <div class="flex flex-col gap-1">
            <span class="font-medium text-highlighted">{{ t(`${KEY}.kinds.${row.kind}`) }}</span>
            <span class="text-sm text-default">{{ row.title }}<template v-if="row.ownerLabel"> · {{ row.ownerLabel }}</template></span>
            <span
              v-if="row.until"
              class="text-sm text-muted"
            >{{ t(`${KEY}.until`, { date: format.date(row.until) }) }}</span>
          </div>
        </div>
        <UButton
          v-if="row.kind === 'handover_note'"
          :label="t('huvela.goals.updates.handover.write')"
          icon="i-lucide-notebook-pen"
          color="primary"
          @click="openHandover(row)"
        />
        <UButton
          v-else
          :label="t(`${KEY}.open`)"
          icon="i-lucide-arrow-right"
          color="neutral"
          variant="outline"
          :to="`/huvela/goals/${row.goalId}`"
        />
      </li>
    </ul>
    <HandoverNoteForm
      v-if="handover"
      v-model:open="handoverOpen"
      :row="handover"
      @saved="onSaved"
    />
  </section>
</template>
