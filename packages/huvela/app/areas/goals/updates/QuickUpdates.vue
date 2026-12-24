<script setup lang="ts">
/**
 * The updates due on My goals: one row per goal the viewer owes an update for in this slot, or that
 * is Stale, at least `min-h-16` and one column on a phone. For a goal they own, three status chips
 * and "Post" declare the status in two taps; the full form with Readings, the note and "no change"
 * is on the goal's page. A Reporter's row leads to the goal, where they post their Readings.
 *
 * Nothing is shown when nothing is due. No figure of anyone's progress is shown here.
 */
import { computed, reactive, ref } from 'vue';
import { newIdempotencyKey } from '../cycles';
import { DECLARED_STATUSES, type DeclaredStatus } from './model';
import { useGoalsAttention, usePostUpdate } from './queries';

const emit = defineEmits<{ posted: [] }>();

const { t } = useI18n();
const toast = useToast();
const KEY = 'huvela.goals.updates.quick';
const attention = useGoalsAttention();
const due = computed(() => (attention.data ?? []).filter(row => row.kind === 'update_due' || row.kind === 'stale'));
const chosen = reactive<Record<string, DeclaredStatus | undefined>>({});
const pendingId = ref<string | null>(null);
let goalId = '';
const post = usePostUpdate(() => goalId);

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

async function onPost(id: string): Promise<void> {
  const status = chosen[id];
  if (!status) return;
  goalId = id;
  pendingId.value = id;
  const done = await post.run({ asOf: today(), status, note: null, readings: [], evidence: [] }, { idempotencyKey: newIdempotencyKey() });
  pendingId.value = null;
  if (!done) {
    toast.add({ title: post.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: t('huvela.goals.updates.posted'), color: 'success' });
  await attention.refresh();
  emit('posted');
}
</script>

<template>
  <section
    v-if="due.length > 0"
    class="flex flex-col gap-3"
  >
    <ImansSectionHeader
      :title="t(`${KEY}.title`)"
      :description="t(`${KEY}.description`)"
      :level="2"
    />
    <ul class="flex flex-col gap-2">
      <li
        v-for="row in due"
        :key="row.goalId"
        class="flex min-h-16 flex-col gap-3 rounded-md border border-default p-4"
      >
        <div class="flex flex-col gap-1 @3xl:flex-row @3xl:items-start @3xl:justify-between">
          <ULink
            :to="`/huvela/me/goals/${row.goalId}`"
            class="font-medium text-highlighted"
          >
            {{ row.title }}
          </ULink>
          <UBadge
            :label="row.kind === 'stale' ? t(`${KEY}.stale`) : t(`${KEY}.due`)"
            :icon="row.kind === 'stale' ? 'i-lucide-clock-alert' : 'i-lucide-calendar-clock'"
            color="neutral"
            variant="subtle"
          />
        </div>
        <div
          v-if="row.as === 'owner'"
          class="flex flex-col gap-2 @3xl:flex-row @3xl:items-center"
        >
          <URadioGroup
            v-model="chosen[row.goalId]"
            :items="DECLARED_STATUSES.map((status) => ({ value: status, label: t(`huvela.goals.plans.statuses.${status}`) }))"
            orientation="horizontal"
            :aria-label="t(`${KEY}.status_of`, { title: row.title })"
          />
          <UButton
            :label="t(`${KEY}.post`)"
            icon="i-lucide-send"
            color="primary"
            :disabled="!chosen[row.goalId]"
            :loading="pendingId === row.goalId"
            @click="onPost(row.goalId)"
          />
          <UButton
            :label="t(`${KEY}.more`)"
            icon="i-lucide-message-square-plus"
            color="neutral"
            variant="outline"
            :to="`/huvela/me/goals/${row.goalId}`"
          />
        </div>
        <UButton
          v-else
          :label="t(`${KEY}.post_readings`)"
          icon="i-lucide-message-square-plus"
          color="neutral"
          variant="outline"
          class="self-start"
          :to="`/huvela/me/goals/${row.goalId}`"
        />
      </li>
    </ul>
  </section>
</template>
