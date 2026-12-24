<script setup lang="ts">
/**
 * One Survey Round (`/huvela/climate/rounds/[id]`): its state as a sequence
 * (scheduled, open, closed with its one Release), the dates and the share date, the promise
 * Respondents read, Survey Coverage frozen at opening (in scope, reachable, and why not, with "not
 * representative" under 70%), the Reporting Groups decided at opening, and after close how many
 * answered as the Release publishes it. Nobody sees who answered. While scheduled the Round can be
 * changed, opened now or cancelled; it closes at its closing time, never earlier.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { CommentReviewers } from '../comments';
import { localized } from '../surveys/model';
import { useClimateCommand } from '../surveys/queries';
import RoundEditor from './RoundEditor.vue';
import { type ReportingGroupView, type RoundView, countText } from './model';
import { useRound } from './queries';

const props = defineProps<{ roundId: string }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.climate.manage'));
const round = useRound(() => props.roundId);
const editing = ref(false);

const open = useClimateCommand<Record<string, never>, RoundView>('POST', () => `rounds/${props.roundId}/open`);
const close = useClimateCommand<Record<string, never>, RoundView>('POST', () => `rounds/${props.roundId}/close`);
const cancel = useClimateCommand<Record<string, never>, RoundView>('POST', () => `rounds/${props.roundId}/cancel`);

const STEPS = ['scheduled', 'open', 'closed'] as const;
function stepOf(view: RoundView): number {
  if (view.state === 'scheduled' || view.state === 'cancelled') return 0;
  if (view.state === 'open') return 1;
  return 2;
}
const closingDue = (view: RoundView) => new Date(view.closesAt).getTime() <= Date.now();

async function act(command: typeof open, view: RoundView, success: string): Promise<void> {
  const done = await command.run({}, { expectedVersion: view.version });
  if (!done) {
    toast.add({ title: command.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: success, color: 'success' });
  await round.refresh();
}
async function onOpen(view: RoundView): Promise<void> {
  const ok = await confirm({ title: t('huvela.climate.rounds.open_title'), description: t('huvela.climate.rounds.open_description'), confirmLabel: t('huvela.climate.rounds.open') });
  if (ok) await act(open, view, t('huvela.climate.rounds.opened'));
}
async function onCancel(view: RoundView): Promise<void> {
  const ok = await confirm({ title: t('huvela.climate.rounds.cancel_title'), description: t('huvela.climate.rounds.cancel_description'), confirmLabel: t('huvela.climate.rounds.cancel') });
  if (ok) await act(cancel, view, t('huvela.climate.rounds.cancelled'));
}
async function onClose(view: RoundView): Promise<void> {
  const ok = await confirm({ title: t('huvela.climate.rounds.close_title'), description: t('huvela.climate.rounds.close_description'), confirmLabel: t('huvela.climate.rounds.close') });
  if (ok) await act(close, view, t('huvela.climate.rounds.closed'));
}
async function onSaved(): Promise<void> {
  editing.value = false;
  await round.refresh();
}

function answeredText(view: RoundView): string {
  const count = countText(view.answered);
  if (count.kind === 'exact') return t('huvela.climate.rounds.answered_exact', { count: count.from, percent: view.participation ?? 0 });
  if (count.kind === 'range') return t('huvela.climate.rounds.answered_range', { from: count.from, below: count.below ?? 0 });
  if (count.kind === 'open') return t('huvela.climate.rounds.answered_open', { from: count.from });
  return t('huvela.climate.rounds.answered_none');
}
function groupName(group: ReportingGroupView): string {
  const top = group.unitTopName ?? t('huvela.climate.rounds.preview.unit_unnamed');
  if (group.residual) return t('huvela.climate.rounds.preview.residual', { unit: top });
  const [member] = group.members;
  if (!member || member.id === 'direct') return t('huvela.climate.rounds.preview.direct', { unit: top });
  return member.name ?? t('huvela.climate.rounds.preview.unit_unnamed');
}
</script>

<template>
  <HuvelaRegion
    :query="round"
    :not-found="{ icon: 'i-lucide-calendar-x', title: t('huvela.climate.rounds.not_found.title'), description: t('huvela.climate.rounds.not_found.description'), actionLabel: t('huvela.climate.rounds.back'), actionTo: '/huvela/climate/surveys' }"
  >
    <template #default="{ data: view }">
      <div class="flex flex-col gap-8">
        <div class="flex flex-col gap-2">
          <NuxtLink
            :to="`/huvela/climate/surveys/${view.surveyId}`"
            class="font-heading text-lg font-medium text-highlighted hover:underline"
          >
            {{ localized(view.title, locale) }}
          </NuxtLink>
          <p class="text-sm text-muted">
            {{ t('huvela.climate.rounds.dates', { from: format.instant(view.opensAt), to: format.instant(view.closesAt) }) }} · {{ t('huvela.climate.rounds.share_by', { date: format.date(view.shareOn) }) }}
          </p>
          <UButton
            v-if="!view.suggestionWindow && view.identityMode === 'anonymous' && (view.state === 'released' || view.state === 'insufficient') && session.can('huvela.climate_results.read')"
            :to="`/huvela/climate/rounds/${roundId}/results`"
            :label="t('huvela.climate.results.open')"
            icon="i-lucide-chart-column"
            variant="outline"
            class="self-start"
          />
          <UButton
            v-if="view.state === 'released' && session.can('huvela.climate_comments.review')"
            :to="`/huvela/climate/rounds/${roundId}/comments`"
            :label="t('huvela.climateComments.queue')"
            icon="i-lucide-message-square"
            variant="outline"
            class="self-start"
          />
          <CommentReviewers
            v-if="view.identityMode === 'anonymous' && view.state !== 'cancelled' && canManage"
            :round-id="roundId"
          />
        </div>

        <ol
          class="flex flex-col gap-2 @3xl:flex-row"
          :aria-label="t('huvela.climate.rounds.progress_label')"
        >
          <li
            v-for="(step, index) in STEPS"
            :key="step"
            class="flex flex-1 items-center gap-2 rounded-md border p-3"
            :class="index === stepOf(view) ? 'border-primary text-highlighted' : 'border-default text-muted'"
            :aria-current="index === stepOf(view) ? 'step' : undefined"
          >
            <UIcon
              :name="index < stepOf(view) ? 'i-lucide-circle-check' : index === stepOf(view) ? 'i-lucide-circle-dot' : 'i-lucide-circle'"
              class="size-5 shrink-0"
            />
            <span>{{ index === 2 && stepOf(view) === 2 ? t(`huvela.climate.rounds.states.${view.state}`) : t(`huvela.climate.rounds.steps.${step}`) }}</span>
          </li>
        </ol>
        <UAlert
          v-if="view.state === 'cancelled'"
          color="neutral"
          variant="subtle"
          icon="i-lucide-ban"
          :description="t('huvela.climate.rounds.cancelled_notice')"
        />

        <UAlert
          color="info"
          variant="subtle"
          icon="i-lucide-shield-check"
          :title="t(view.identityMode === 'anonymous' ? 'huvela.climate.rounds.promise.anonymous_title' : 'huvela.climate.rounds.promise.identified_title')"
          :description="t(view.identityMode === 'anonymous' ? 'huvela.climate.rounds.promise.anonymous' : 'huvela.climate.rounds.promise.identified', { minimum: view.minimum ?? 5, date: format.date(view.shareOn) })"
        />

        <section
          v-if="view.coverage"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t('huvela.climate.rounds.coverage_title')"
            :level="2"
          />
          <p class="text-default">
            {{ t('huvela.climate.rounds.coverage_line', { reachable: view.coverage.reachable, inScope: view.coverage.inScope, percent: view.coverage.coverage ?? 0 }) }}
          </p>
          <p
            v-if="view.state !== 'open'"
            class="text-default"
          >
            {{ answeredText(view) }}
          </p>
          <p
            v-else
            class="text-muted"
          >
            {{ t('huvela.climate.rounds.collecting') }}
          </p>
          <ul
            v-if="view.notReachable"
            class="flex flex-col gap-1 text-sm text-muted"
          >
            <li v-if="view.notReachable.noUser > 0">
              {{ t('huvela.climate.rounds.preview.no_user', { count: view.notReachable.noUser }, view.notReachable.noUser) }}
            </li>
            <li v-if="view.notReachable.fatigue > 0">
              {{ t('huvela.climate.rounds.preview.fatigue', { count: view.notReachable.fatigue }, view.notReachable.fatigue) }}
            </li>
          </ul>
          <UBadge
            v-if="!view.coverage.representative"
            class="self-start"
            :label="t('huvela.climate.rounds.not_representative')"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
          />
          <p
            v-if="view.totalOnly"
            class="text-sm text-muted"
          >
            {{ t('huvela.climate.rounds.preview.total_only', { minimum: view.minimum ?? 5 }) }}
          </p>
        </section>

        <section
          v-if="view.groups.length > 0"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t('huvela.climate.rounds.preview.groups')"
            :description="t('huvela.climate.rounds.groups_help')"
            :level="2"
          />
          <ul class="flex flex-col gap-2">
            <li
              v-for="group in view.groups"
              :key="group.id"
              class="flex min-h-16 items-center justify-between gap-3 rounded-md border border-default p-4"
            >
              <span class="font-medium text-highlighted">{{ groupName(group) }}</span>
              <span class="text-sm text-muted">{{ t('huvela.climate.rounds.preview.admitted_count', { count: group.admitted }, group.admitted) }}</span>
            </li>
          </ul>
        </section>

        <div
          v-if="canManage && !editing && !view.suggestionWindow"
          class="flex flex-wrap justify-end gap-2"
        >
          <template v-if="view.state === 'scheduled'">
            <UButton
              :label="t('huvela.climate.rounds.cancel')"
              color="neutral"
              variant="outline"
              :loading="cancel.pending"
              @click="onCancel(view)"
            />
            <UButton
              :label="t('huvela.climate.rounds.edit')"
              color="neutral"
              variant="outline"
              @click="editing = true"
            />
            <UButton
              :label="t('huvela.climate.rounds.open')"
              color="primary"
              :loading="open.pending"
              @click="onOpen(view)"
            />
          </template>
          <UButton
            v-if="view.state === 'open'"
            :label="closingDue(view) ? t('huvela.climate.rounds.close') : t('huvela.climate.rounds.closes_on', { date: format.instant(view.closesAt) })"
            color="primary"
            :disabled="!closingDue(view)"
            :loading="close.pending"
            @click="onClose(view)"
          />
        </div>

        <RoundEditor
          v-if="editing"
          :round="view"
          @saved="onSaved"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
