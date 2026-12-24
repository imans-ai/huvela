<script setup lang="ts">
/**
 * The Goal Updates section of the shared goal detail: whether an update is owed in this slot and
 * whether the goal is Stale, the button that opens the update form, the history newest first (who
 * wrote it and for whom, the status, the Readings, the note, the evidence link, and a correction
 * linked to what it corrected) with its "Correct" action, and the hand-over notes a previous
 * manager left. The history is the table twin of the sparklines in the form.
 *
 * A colleague sees the status and the Readings (until the cycle is closing) and nothing else.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { type GoalDetail, type KeyResultView, formatMeasure } from '../plans/model';
import type { ReadingView, UpdateView } from './model';
import { useGoalUpdates } from './queries';
import UpdateForm from './UpdateForm.vue';

const props = defineProps<{ goal: GoalDetail }>();
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const KEY = 'huvela.goals.updates';
const updates = useGoalUpdates(() => props.goal.id);
const formOpen = ref(false);
const correcting = ref<UpdateView | null>(null);

/** Today, for the form's date: the local date of the browser, kept inside the goal's dates. */
const today = computed(() => {
  const now = new Date();
  const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return local > props.goal.dueOn ? props.goal.dueOn : local;
});

const lineOf = (id: string): KeyResultView | undefined => props.goal.keyResults.find(line => line.id === id);

function readingText(reading: ReadingView): string {
  const line = lineOf(reading.keyResultId);
  if (!line) return '—';
  if (line.kind === 'binary') return `${line.title}: ${reading.done ? t(`${KEY}.form.binary_done`) : t(`${KEY}.form.binary_not_done`)}`;
  if (line.kind === 'milestone') return `${line.title}: ${t(`${KEY}.history.milestones_done`, { count: reading.milestonesDone?.length ?? 0, total: line.milestones.length })}`;
  return `${line.title}: ${formatMeasure(reading.value, line, locale.value)}`;
}

function openNew(): void {
  correcting.value = null;
  formOpen.value = true;
}

function openCorrection(update: UpdateView): void {
  correcting.value = update;
  formOpen.value = true;
}

async function onSaved(): Promise<void> {
  toast.add({ title: correcting.value ? t(`${KEY}.corrected`) : t(`${KEY}.posted`), color: 'success' });
  await updates.refresh();
  emit('changed');
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t(`${KEY}.title`)"
      :level="3"
    >
      <template
        v-if="updates.data?.can.post"
        #actions
      >
        <UButton
          :label="t(`${KEY}.post`)"
          icon="i-lucide-message-square-plus"
          color="primary"
          @click="openNew"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion :query="updates">
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <UAlert
            v-if="data.stale"
            icon="i-lucide-clock-alert"
            color="warning"
            variant="subtle"
            :title="t(`${KEY}.stale_title`)"
            :description="t(`${KEY}.stale_description`)"
          />
          <p
            v-else-if="data.owed && data.slot"
            class="flex items-center gap-2 text-sm text-default"
          >
            <UIcon
              name="i-lucide-calendar-clock"
              class="size-4"
            />
            {{ t(`${KEY}.owed`, { from: format.date(data.slot.start), to: format.date(data.slot.end) }) }}
          </p>

          <p
            v-if="data.updates.length === 0"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.none`) }}
          </p>
          <ol
            v-else
            class="flex flex-col gap-2"
            :aria-label="t(`${KEY}.history.label`)"
          >
            <li
              v-for="update in data.updates"
              :key="update.id"
              class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-4"
              :class="update.supersededById ? 'opacity-75' : ''"
            >
              <div class="flex flex-col gap-1 @3xl:flex-row @3xl:items-start @3xl:justify-between">
                <div class="flex flex-col gap-1">
                  <span class="font-medium text-highlighted">{{ format.date(update.asOf) }}</span>
                  <span
                    v-if="update.author"
                    class="text-sm text-muted"
                  >
                    {{ update.onBehalfOf
                      ? t(`${KEY}.history.recorded_for`, { author: update.author.name ?? t('huvela.goals.plans.owner.hidden'), owner: update.onBehalfOf.name ?? t('huvela.goals.plans.owner.hidden') })
                      : t(`${KEY}.history.recorded_by`, { author: update.author.name ?? t('huvela.goals.plans.owner.hidden') }) }}
                  </span>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <UBadge
                    v-if="update.status"
                    :label="t(`huvela.goals.plans.statuses.${update.status}`)"
                    :icon="update.status === 'on_track' ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
                    color="neutral"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="update.supersededById"
                    :label="t(`${KEY}.history.corrected`)"
                    icon="i-lucide-history"
                    color="neutral"
                    variant="outline"
                  />
                  <UBadge
                    v-if="update.supersedesId"
                    :label="t(`${KEY}.history.correction`)"
                    icon="i-lucide-pencil-line"
                    color="neutral"
                    variant="outline"
                  />
                  <UButton
                    v-if="update.canCorrect"
                    :label="t(`${KEY}.correct`)"
                    icon="i-lucide-pencil"
                    color="neutral"
                    variant="ghost"
                    @click="openCorrection(update)"
                  />
                </div>
              </div>
              <ul
                v-if="update.readings && update.readings.length > 0"
                class="flex flex-col gap-1 text-sm"
              >
                <li
                  v-for="reading in update.readings"
                  :key="reading.keyResultId"
                >
                  {{ readingText(reading) }}
                </li>
              </ul>
              <dl
                v-if="update.note && (update.note.progress || update.note.obstacles || update.note.nextSteps)"
                class="flex flex-col gap-2 text-sm"
              >
                <div
                  v-for="part in (['progress', 'obstacles', 'nextSteps'] as const)"
                  :key="part"
                  class="flex flex-col gap-1"
                >
                  <template v-if="update.note[part]">
                    <dt class="text-muted">
                      {{ t(`${KEY}.form.${part === 'nextSteps' ? 'next_steps' : part}`) }}
                    </dt>
                    <dd class="whitespace-pre-line">
                      {{ update.note[part] }}
                    </dd>
                  </template>
                </div>
              </dl>
              <p
                v-if="update.reason"
                class="text-sm text-muted"
              >
                {{ t(`${KEY}.history.reason`, { reason: update.reason }) }}
              </p>
              <ul
                v-if="update.evidence && update.evidence.length > 0"
                class="flex flex-col gap-1 text-sm"
              >
                <li
                  v-for="link in update.evidence"
                  :key="link.url"
                >
                  <ULink
                    :to="link.url"
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    class="underline"
                  >
                    {{ link.label ?? link.url }}
                  </ULink>
                </li>
              </ul>
            </li>
          </ol>

          <section
            v-if="data.handoverNotes.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t(`${KEY}.handover.title`)"
              :description="t(`${KEY}.handover.description`)"
              :level="4"
            />
            <ul class="flex flex-col gap-2">
              <li
                v-for="note in data.handoverNotes"
                :key="note.id"
                class="flex flex-col gap-1 rounded-md border border-default p-4"
              >
                <span class="text-sm text-muted">{{ t(`${KEY}.handover.by`, { author: note.author.name ?? t('huvela.goals.plans.owner.hidden') }) }}</span>
                <p class="whitespace-pre-line">
                  {{ note.text }}
                </p>
              </li>
            </ul>
          </section>

          <UpdateForm
            v-if="data.can.post"
            v-model:open="formOpen"
            :goal="goal"
            :updates="data"
            :today="today"
            :correcting="correcting"
            @saved="onSaved"
          />
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
