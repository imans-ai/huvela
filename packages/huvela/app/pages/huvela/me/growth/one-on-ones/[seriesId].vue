<script setup lang="ts">
/**
 * A 1:1 Series (`/huvela/me/growth/one-on-ones/[seriesId]`): the next Meeting with its agenda,
 * Shared Notes, the viewer's own Author Note and the open action items; the other Meetings by date;
 * every action item; and, after a change of reporting line, the handover note, the report's choice
 * to share the history with the new manager, and on the new series the history shared. A manager
 * above or HR sees dates, states and cadence only. Phone: one column, the Meeting list above the
 * open Meeting, buttons at their default size.
 */
import { computed, ref, watch } from 'vue';
import { MeetingWorkspace, PlanMeetingForm, SeriesProposalActions, useSeries, useSeriesCommands } from '../../../../../areas/performance';
import { HuvelaRegion } from '../../../../../kernel/screens';
import { useTimeFormat } from '../../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.performance.nav.my_growth', to: '/huvela/me/growth' }, { labelKey: 'huvela.performance.breadcrumbs.series' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const seriesId = computed(() => String(route.params.seriesId));
const view = useSeries(seriesId);
const commands = useSeriesCommands(seriesId);

const planning = ref(false);
const selected = ref<string | null>(null);
const handover = ref('');
const error = ref<string | null>(null);

watch(() => view.data, (data) => {
  if (!data) return;
  if (selected.value && data.meetings.some(entry => entry.id === selected.value)) return;
  const upcoming = data.meetings.find(entry => entry.state === 'planned');
  selected.value = upcoming?.id ?? data.meetings.at(-1)?.id ?? null;
}, { immediate: true });

const counterpart = computed(() => {
  const data = view.data;
  if (!data) return null;
  if (data.role === 'observer') return null;
  return data.initiator ? data.participants.b : data.participants.a;
});

const title = computed(() => {
  const data = view.data;
  if (!data) return '';
  if (counterpart.value) return t('huvela.performance.meetings.series.with', { name: counterpart.value.displayName });
  return t('huvela.performance.meetings.team.pair', { manager: data.participants.a.displayName, report: data.participants.b.displayName });
});

async function onPlanned(meetingId: string): Promise<void> {
  selected.value = meetingId;
  await view.refresh();
}

async function end(): Promise<void> {
  const data = view.data;
  if (!data) return;
  error.value = null;
  const confirmed = await confirm({
    title: t('huvela.performance.meetings.series.end_title'),
    description: t('huvela.performance.meetings.series.end_description'),
    confirmLabel: t('huvela.performance.meetings.series.end'),
  });
  if (!confirmed) return;
  const done = await commands.end.run({}, { expectedVersion: data.version });
  if (!done) {
    error.value = commands.end.message ?? null;
    return;
  }
  await view.refresh();
}

async function writeHandover(): Promise<void> {
  const body = handover.value.trim();
  if (body === '') return;
  error.value = null;
  const done = await commands.handover.run({ body });
  if (!done) {
    error.value = commands.handover.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.performance.meetings.handover.written'), color: 'success' });
  await view.refresh();
}

async function share(withSeriesId: string, name: string): Promise<void> {
  const data = view.data;
  if (!data) return;
  error.value = null;
  const confirmed = await confirm({
    title: t('huvela.performance.meetings.share.confirm_title', { name }),
    description: t('huvela.performance.meetings.share.confirm_description'),
    confirmLabel: t('huvela.performance.meetings.share.action'),
  });
  if (!confirmed) return;
  const done = await commands.share.run({ withSeriesId }, { expectedVersion: data.version });
  if (!done) {
    error.value = commands.share.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.performance.meetings.share.done', { name }), color: 'success' });
  await view.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-growth-one-on-ones-seriesId"
    width="medium"
  >
    <HuvelaRegion :query="view">
      <template #default="{ data: series }">
        <div class="flex flex-col gap-8">
          <section class="flex flex-col gap-3">
            <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-start @3xl:justify-between">
              <div class="flex flex-col gap-1">
                <h2 class="font-heading text-lg font-semibold text-highlighted">
                  {{ title }}
                </h2>
                <p class="text-sm text-muted">
                  {{ t(`huvela.performance.meetings.kinds.${series.kind}`) }} · {{ t(`huvela.performance.meetings.cadences.${series.cadence}`) }} · {{ t(`huvela.performance.meetings.series_states.${series.state}`) }}
                  <template v-if="series.endedOn">
                    · {{ t('huvela.performance.meetings.series.ended_on', { date: format.date(series.endedOn), reason: t(`huvela.performance.meetings.end_reasons.${series.endReason ?? 'ended_by_participant'}`) }) }}
                  </template>
                </p>
                <p
                  v-if="counterpart && !counterpart.hasAccount"
                  class="text-sm text-muted"
                >
                  {{ t('huvela.performance.meetings.series.no_account', { name: counterpart.displayName }) }}
                </p>
              </div>
              <div
                v-if="series.role === 'participant' && series.state !== 'ended'"
                class="flex flex-wrap gap-2"
              >
                <UButton
                  v-if="series.state === 'active'"
                  icon="i-lucide-calendar-plus"
                  :label="t('huvela.performance.meetings.plan.open')"
                  @click="planning = true"
                />
                <UButton
                  v-if="series.state === 'active'"
                  icon="i-lucide-circle-stop"
                  color="neutral"
                  variant="outline"
                  :label="t('huvela.performance.meetings.series.end')"
                  @click="end"
                />
              </div>
            </div>
            <SeriesProposalActions
              v-if="series.role === 'participant' && series.state === 'proposed' && !series.initiator"
              :series="{ id: series.id, version: series.version, counterpart: series.participants.a }"
              @changed="view.refresh()"
            />
            <p
              v-if="series.state === 'proposed' && series.initiator"
              class="text-sm text-muted"
            >
              {{ t('huvela.performance.meetings.list.awaiting_them') }}
            </p>
            <p
              v-if="series.role === 'observer'"
              class="text-sm text-muted"
            >
              {{ t('huvela.performance.meetings.series.observer') }}
            </p>
            <p
              v-if="series.role === 'former_participant'"
              class="text-sm text-muted"
            >
              {{ t('huvela.performance.meetings.series.former') }}
            </p>
            <p class="text-sm text-muted">
              {{ t(`huvela.performance.meetings.health.states.${series.health.health}`) }}
              <template v-if="series.health.lastHeldOn">
                · {{ t('huvela.performance.meetings.health.last_held', { date: format.date(series.health.lastHeldOn) }) }}
              </template>
            </p>
          </section>

          <section
            v-if="series.handoverNote"
            class="flex flex-col gap-2 rounded-md border border-default bg-elevated/50 p-4"
          >
            <h3 class="font-heading text-base font-semibold text-highlighted">
              {{ t('huvela.performance.meetings.handover.heading', { name: series.handoverNote.author.displayName }) }}
            </h3>
            <p class="whitespace-pre-line text-default">
              {{ series.handoverNote.body }}
            </p>
          </section>

          <section
            v-if="series.canWriteHandover"
            class="flex flex-col gap-2 rounded-md border border-default p-4"
          >
            <UFormField
              name="handover"
              :label="t('huvela.performance.meetings.handover.write')"
              :description="t('huvela.performance.meetings.handover.help')"
            >
              <UTextarea
                v-model="handover"
                class="w-full"
                :rows="4"
                autoresize
                :maxlength="20000"
              />
            </UFormField>
            <UButton
              class="self-start"
              icon="i-lucide-send"
              :loading="commands.handover.pending"
              :label="t('huvela.performance.meetings.handover.submit')"
              @click="writeHandover"
            />
          </section>

          <section
            v-if="series.sharing"
            class="flex flex-col gap-2"
          >
            <h3 class="font-heading text-base font-semibold text-highlighted">
              {{ t('huvela.performance.meetings.share.heading') }}
            </h3>
            <p class="text-sm text-muted">
              {{ t('huvela.performance.meetings.share.help') }}
            </p>
            <p
              v-if="series.sharing.sharedWithId"
              class="text-sm text-default"
            >
              {{ t('huvela.performance.meetings.share.shared') }}
            </p>
            <div
              v-else
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-for="target in series.sharing.targets"
                :key="target.seriesId"
                icon="i-lucide-share-2"
                color="neutral"
                variant="outline"
                :label="t('huvela.performance.meetings.share.with', { name: target.manager.displayName })"
                @click="share(target.seriesId, target.manager.displayName)"
              />
            </div>
          </section>

          <section
            v-if="series.meetings.length > 0"
            class="flex flex-col gap-3"
            aria-labelledby="series-meetings"
          >
            <h3
              id="series-meetings"
              class="font-heading text-base font-semibold text-highlighted"
            >
              {{ t('huvela.performance.meetings.series.meetings') }}
            </h3>
            <ul
              role="list"
              class="flex flex-wrap gap-2"
            >
              <li
                v-for="entry in series.meetings"
                :key="entry.id"
              >
                <UButton
                  :color="entry.id === selected ? 'primary' : 'neutral'"
                  :variant="entry.id === selected ? 'solid' : 'outline'"
                  :aria-pressed="entry.id === selected"
                  :disabled="series.role === 'observer'"
                  :label="`${format.date(entry.on)} · ${t(`huvela.performance.meetings.meeting_states.${entry.state}`)}`"
                  @click="selected = entry.id"
                />
              </li>
            </ul>
          </section>
          <p
            v-else
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.meetings.series.no_meetings') }}
          </p>

          <MeetingWorkspace
            v-if="selected && series.role !== 'observer'"
            :key="selected"
            :meeting-id="selected"
            :series="series"
            @changed="view.refresh()"
          />

          <details
            v-if="series.actionItems && series.actionItems.length > 0"
            class="flex flex-col gap-2"
          >
            <summary class="min-h-11 cursor-pointer py-2 text-sm text-muted">
              {{ t('huvela.performance.meetings.actions.all', { count: series.actionItems.length }, series.actionItems.length) }}
            </summary>
            <ul
              role="list"
              class="mt-2 flex flex-col gap-2"
            >
              <li
                v-for="item in series.actionItems"
                :key="item.id"
                class="flex min-h-11 flex-col gap-1 rounded-md border border-default p-3"
              >
                <span :class="item.state === 'open' ? 'text-default' : 'text-muted line-through'">{{ item.text }}</span>
                <span class="text-xs text-muted">
                  {{ item.owner.displayName }} · {{ t(`huvela.performance.meetings.action_states.${item.state}`) }}
                  <template v-if="item.dueOn">
                    · {{ t('huvela.performance.meetings.actions.due', { date: format.date(item.dueOn) }) }}
                  </template>
                </span>
              </li>
            </ul>
          </details>

          <section
            v-if="series.predecessor?.sharedHistory"
            class="flex flex-col gap-3"
          >
            <h3 class="font-heading text-base font-semibold text-highlighted">
              {{ t('huvela.performance.meetings.share.history_heading') }}
            </h3>
            <ul
              role="list"
              class="flex flex-col gap-3"
            >
              <li
                v-for="entry in series.predecessor.sharedHistory"
                :key="entry.id"
                class="flex flex-col gap-1 rounded-md border border-default p-4"
              >
                <span class="font-heading text-sm font-semibold text-highlighted">{{ format.date(entry.on) }}</span>
                <span
                  v-if="entry.agenda.length > 0"
                  class="text-sm text-muted"
                >{{ entry.agenda.join(' · ') }}</span>
                <span
                  v-if="entry.sharedNotes"
                  class="whitespace-pre-line text-default"
                >{{ entry.sharedNotes }}</span>
              </li>
            </ul>
          </section>

          <ImansFormError :message="error" />
          <PlanMeetingForm
            v-model:open="planning"
            :series-id="series.id"
            @planned="onPlanned"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
