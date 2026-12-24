<script setup lang="ts">
/**
 * One review, drawn from the parts the server sent for the viewer's role and stage: the stage; the
 * viewer's own form; who answered; the self and manager answers; the Computed Value with the
 * suggestion; the Conclusion and its form; the release; the Result Document or the Result Summary;
 * the acknowledgement. A part the server left out is not drawn, so the reviewee never sees the
 * Computed Value and a manager higher up the line sees the stage only. On desktop the consolidated
 * input and the suggestion sit in a side pane beside the answers; on a phone they follow one
 * another.
 *
 * @example
 * <ReviewWorkspace :review="review" @changed="refresh" />
 */
import { computed, ref } from 'vue';
import { useAccess } from '../../../kernel/access';
import { useTimeFormat } from '../../../kernel/time';
import AnswersPanel from './AnswersPanel.vue';
import AnonymousInput from './AnonymousInput.vue';
import RaterNomination from './RaterNomination.vue';
import ConclusionForm from './ConclusionForm.vue';
import { localized } from './form-model';
import { useReturnSubmission, useReviewCommands } from './queries';
import ResultDocument from './ResultDocument.vue';
import ReviewGoals from './ReviewGoals.vue';
import ResultActions from './ResultActions.vue';
import ReviewStage from './ReviewStage.vue';
import type { ReviewPart, ReviewView } from './types';

const props = defineProps<{ review: ReviewView }>();
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const commands = useReviewCommands(() => props.review.id);
const returning = useReturnSubmission();

const has = (part: ReviewPart) => props.review.parts.includes(part);
const text = (value: Parameters<typeof localized>[0]) => localized(value, locale.value);

const concluding = ref(false);
const conversationHeldOn = ref('');
const reply = ref('');
const actionError = ref<string | null>(null);
const returnOpen = ref(false);
const returnTarget = ref<{ raterId: string; version: number; name: string } | null>(null);
const returnReason = ref('');
const waiverOpen = ref(false);
const waiverReason = ref('');
const access = useAccess();

const formLink = computed(() => (props.review.ownRater ? `/huvela/me/performance/forms/${props.review.ownRater.id}` : null));
const sidePane = computed(() => has('computed') || has('raters'));

async function openCalibration() {
  const result = await commands.openCalibration.run({}, { expectedVersion: props.review.version });
  if (result) emit('changed');
  else actionError.value = commands.openCalibration.message ?? null;
}

async function waive() {
  if (!waiverReason.value.trim()) return;
  const result = await commands.waiveCalibration.run({ action: 'waive', reviewId: props.review.id, reason: waiverReason.value }, { expectedVersion: props.review.version });
  if (!result) return;
  waiverOpen.value = false;
  emit('changed');
}

async function release(): Promise<void> {
  actionError.value = null;
  const confirmed = await confirm({
    title: t('huvela.performance.release.confirm_title', { name: props.review.reviewee.displayName }),
    description: t('huvela.performance.release.confirm_description'),
    confirmLabel: t('huvela.performance.release.action'),
  });
  if (!confirmed) return;
  const done = await commands.release.run({ conversationHeldOn: conversationHeldOn.value === '' ? null : conversationHeldOn.value }, { expectedVersion: props.review.version });
  if (!done) {
    actionError.value = commands.release.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.performance.release.done', { name: props.review.reviewee.displayName }), color: 'success' });
  emit('changed');
}

async function acknowledge(): Promise<void> {
  const acceptance = props.review.acknowledgement?.acceptance;
  if (!acceptance) return;
  actionError.value = null;
  const answer = reply.value.trim();
  const done = await commands.acknowledge.run({ contentHash: acceptance.contentHash, confirmed: true, reply: answer === '' ? null : answer, locale: locale.value });
  if (!done) {
    actionError.value = commands.acknowledge.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.performance.acknowledgement.done'), color: 'success' });
  emit('changed');
}

async function decline(): Promise<void> {
  actionError.value = null;
  const confirmed = await confirm({
    title: t('huvela.performance.acknowledgement.decline_title'),
    description: t('huvela.performance.acknowledgement.decline_description'),
    confirmLabel: t('huvela.performance.acknowledgement.decline'),
  });
  if (!confirmed) return;
  const answer = reply.value.trim();
  const done = await commands.decline.run({ reply: answer === '' ? null : answer });
  if (!done) {
    actionError.value = commands.decline.message ?? null;
    return;
  }
  emit('changed');
}

function openReturn(rater: { id: string; version: number; displayName: string }): void {
  returnTarget.value = { raterId: rater.id, version: rater.version, name: rater.displayName };
  returnReason.value = '';
  returnOpen.value = true;
}

async function sendReturn(): Promise<void> {
  if (!returnTarget.value) return;
  const done = await returning.run(returnTarget.value, returnReason.value.trim());
  if (!done) return;
  returnOpen.value = false;
  toast.add({ title: t('huvela.performance.return.done', { name: returnTarget.value.name }), color: 'success' });
  emit('changed');
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <section
      v-if="has('stage')"
      class="flex flex-col gap-3"
    >
      <p class="text-sm text-muted">
        {{ review.cycle.name }} · {{ text(review.template.name) }}
        <template v-if="review.reviewingManager">
          · {{ t('huvela.performance.review.conducted_by', { name: review.reviewingManager.displayName }) }}
        </template>
      </p>
      <ReviewStage
        :state="review.state"
        :cycle="review.cycle"
      />
      <div
        v-if="review.flags && review.flags.length > 0"
        class="flex flex-wrap gap-2"
      >
        <UBadge
          v-for="flag in review.flags"
          :key="flag"
          color="warning"
          variant="subtle"
          icon="i-lucide-flag"
          :label="t(`huvela.performance.flags.${flag}`)"
        />
      </div>
      <p
        v-if="review.role === 'upper_manager'"
        class="text-sm text-muted"
      >
        {{ t('huvela.performance.review.progress_only') }}
      </p>
      <p
        v-if="review.role === 'reviewee' && review.state !== 'released'"
        class="text-sm text-muted"
      >
        {{ t('huvela.performance.review.not_released') }}
      </p>
    </section>

    <ReviewGoals
      v-if="review.goals && !review.result"
      :snapshot="review.goals.snapshot"
    />
    <p
      v-if="review.potentialRecorded"
      class="text-sm text-muted"
    >
      {{ t('huvela.performance.calibration.potential_notice') }}
    </p>
    <section
      v-if="review.potential?.entry"
      class="flex flex-col gap-2"
    >
      <h3 class="font-semibold">
        {{ t('huvela.performance.calibration.potential') }}
      </h3>
      <p>
        {{ text(review.potential.labels.find(label => label.code === review.potential?.calibrated)?.name ?? {}) }} · {{ review.potential.entry.justification }}
      </p>
    </section>
    <div
      v-if="review.calibration"
      class="flex flex-wrap items-center gap-2"
    >
      <p v-if="review.calibration.returnedReason">
        {{ review.calibration.returnedReason }}
      </p>
      <UBadge
        v-if="review.calibration.overall"
        :label="t('huvela.performance.calibration.current', { value: text(review.calibration.overall.name) })"
      />
      <UBadge
        v-if="review.calibration.waived"
        :label="t('huvela.performance.calibration.actions.waived')"
      />
      <UButton
        v-if="review.role === 'reviewing_manager' && review.calibration.needsOpening"
        :label="t('huvela.performance.calibration.open_change')"
        :loading="commands.openCalibration.pending"
        @click="openCalibration"
      />
    </div>
    <UButton
      v-if="review.role === 'hr' && review.state === 'calibrating' && access.mayUse('huvela.performance.calibrate')"
      class="self-start"
      color="neutral"
      variant="outline"
      :label="t('huvela.performance.calibration.waive')"
      @click="waiverOpen = true"
    />
    <ImansFormSlideover
      v-model:open="waiverOpen"
      form-id="performance-calibration-waiver"
      :title="t('huvela.performance.calibration.waive')"
      :submit-label="t('huvela.performance.calibration.save')"
      :loading="commands.waiveCalibration.pending"
    >
      <form
        id="performance-calibration-waiver"
        class="flex flex-col gap-3"
        @submit.prevent="waive"
      >
        <UFormField :label="t('huvela.performance.calibration.justification')">
          <UTextarea
            v-model="waiverReason"
            class="w-full"
            required
            :maxlength="5000"
          />
        </UFormField>
        <ImansFormError :message="commands.waiveCalibration.message ?? null" />
      </form>
    </ImansFormSlideover>

    <UAlert
      v-if="has('own_form') && formLink && review.ownRater"
      color="neutral"
      variant="outline"
      icon="i-lucide-clipboard-pen"
      :title="t(`huvela.performance.own_form.${review.ownRater.relation}`)"
      :description="t(`huvela.performance.rater_states.${review.ownRater.state}`)"
      :actions="[{ label: t('huvela.performance.own_form.open'), to: formLink, color: 'neutral', variant: 'outline' }]"
    />

    <RaterNomination
      v-if="review.nominations"
      :review="review"
      :nominations="review.nominations"
      @changed="emit('changed')"
    />
    <div :class="sidePane ? 'grid grid-cols-1 gap-6 @3xl:grid-cols-3' : 'flex flex-col gap-6'">
      <div class="flex flex-col gap-6 @3xl:col-span-2">
        <AnonymousInput
          v-if="review.anonymous"
          :review-id="review.id"
          :input="review.anonymous"
          @changed="emit('changed')"
        />
        <AnswersPanel
          v-if="has('manager_answers') && review.managerAnswers"
          :title="t('huvela.performance.answers.manager')"
          :block="review.managerAnswers"
        />
        <AnswersPanel
          v-if="has('self_answers') && review.selfAnswers"
          :title="t('huvela.performance.answers.self')"
          :block="review.selfAnswers"
        />

        <section
          v-if="has('conclusion') && review.conclusion"
          class="flex flex-col gap-2 rounded-md border border-default bg-default p-4"
        >
          <h3 class="font-heading text-base font-semibold text-highlighted">
            {{ t('huvela.performance.conclusion.heading', { revision: review.conclusion.revision }) }}
          </h3>
          <p class="whitespace-pre-line text-default">
            {{ review.conclusion.summary }}
          </p>
          <p
            v-if="review.conclusion.decided"
            class="text-sm text-default"
          >
            {{ t('huvela.performance.conclusion.decided_is', { label: text(review.conclusion.decided.name) }) }}
          </p>
          <p
            v-if="review.conclusion.justification"
            class="whitespace-pre-line text-sm text-muted"
          >
            {{ review.conclusion.justification }}
          </p>
          <UBadge
            class="self-start"
            color="neutral"
            variant="subtle"
            :label="t(`huvela.performance.conclusion_states.${review.conclusion.state}`)"
          />
        </section>

        <div
          v-if="has('conclusion_form')"
          class="flex flex-col gap-2"
        >
          <p
            v-if="review.conclusionState === 'returned'"
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.conclusion.returned') }}
          </p>
          <UButton
            class="min-h-11 self-start"
            icon="i-lucide-pen-line"
            :label="t('huvela.performance.conclusion.write')"
            @click="concluding = true"
          />
          <ConclusionForm
            v-model:open="concluding"
            :review="review"
            @saved="emit('changed')"
          />
        </div>

        <section
          v-if="has('release')"
          class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
        >
          <h3 class="font-heading text-base font-semibold text-highlighted">
            {{ t('huvela.performance.release.heading') }}
          </h3>
          <p class="text-sm text-muted">
            {{ t('huvela.performance.release.help', { until: format.date(review.cycle.releaseUntil) }) }}
          </p>
          <UFormField
            name="conversationHeldOn"
            :label="t('huvela.performance.release.conversation')"
            :hint="t('huvela.performance.form.optional')"
          >
            <UInput
              v-model="conversationHeldOn"
              type="date"
              class="w-full @3xl:w-60"
            />
          </UFormField>
          <UButton
            class="min-h-11 self-start"
            icon="i-lucide-send"
            :loading="commands.release.pending"
            :disabled="review.calibration?.needsOpening"
            :label="t('huvela.performance.release.action')"
            @click="release"
          />
        </section>

        <ResultActions
          :review="review"
          @changed="emit('changed')"
        />
        <ResultDocument
          v-if="has('result_document') && review.result"
          :content="review.result.content"
        />

        <section
          v-if="has('result_summary') && review.resultSummary"
          class="flex flex-col gap-2 rounded-md border border-default bg-default p-4"
        >
          <h3 class="font-heading text-base font-semibold text-highlighted">
            {{ t('huvela.performance.result.summary_heading') }}
          </h3>
          <p
            v-if="review.resultSummary.finalRating"
            class="text-default"
          >
            {{ t('huvela.performance.result.final_rating_is', { label: text(review.resultSummary.finalRating.name) }) }}
          </p>
          <p class="whitespace-pre-line text-sm text-default">
            {{ review.resultSummary.summary }}
          </p>
        </section>

        <section
          v-if="has('acknowledgement') && review.acknowledgement"
          class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
        >
          <h3 class="font-heading text-base font-semibold text-highlighted">
            {{ t('huvela.performance.acknowledgement.heading') }}
          </h3>
          <p
            v-if="review.acknowledgement.conversationHeldOn"
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.acknowledgement.conversation', { date: format.date(review.acknowledgement.conversationHeldOn) }) }}
          </p>
          <template v-if="review.role === 'reviewee' && review.acknowledgement.acceptance">
            <p class="text-sm text-default">
              {{ review.acknowledgement.acceptance.statement }}
            </p>
            <UFormField
              name="reply"
              :label="t('huvela.performance.acknowledgement.reply')"
              :hint="t('huvela.performance.form.optional')"
            >
              <UTextarea
                v-model="reply"
                class="w-full"
                :rows="3"
                :maxlength="5000"
                autoresize
              />
            </UFormField>
            <div class="flex flex-col gap-2 @md:flex-row">
              <UButton
                class="min-h-11 justify-center"
                icon="i-lucide-check"
                :loading="commands.acknowledge.pending"
                :label="t('huvela.performance.acknowledgement.action')"
                @click="acknowledge"
              />
              <UButton
                class="min-h-11 justify-center"
                color="neutral"
                variant="outline"
                :loading="commands.decline.pending"
                :label="t('huvela.performance.acknowledgement.decline')"
                @click="decline"
              />
            </div>
          </template>
          <template v-else>
            <p class="text-sm text-default">
              {{ t(`huvela.performance.acknowledgements.${review.acknowledgement.state ?? 'unavailable'}`) }}
            </p>
            <p
              v-if="review.acknowledgement.reply"
              class="whitespace-pre-line text-sm text-muted"
            >
              {{ review.acknowledgement.reply }}
            </p>
          </template>
        </section>
        <ImansFormError :message="actionError" />
      </div>

      <aside
        v-if="sidePane"
        class="flex flex-col gap-4"
      >
        <section
          v-if="has('computed') && review.computed"
          class="flex flex-col gap-1 rounded-md border border-default bg-default p-4"
        >
          <h3 class="font-heading text-base font-semibold text-highlighted">
            {{ t('huvela.performance.computed.heading') }}
          </h3>
          <p class="text-sm text-default">
            {{ review.computed.suggested ? t('huvela.performance.computed.suggested', { label: text(review.computed.suggested.name) }) : t('huvela.performance.computed.none') }}
          </p>
          <p
            v-if="review.computed.value"
            class="text-xs text-muted"
          >
            {{ t('huvela.performance.computed.value', { value: review.computed.value }) }}
          </p>
          <p class="text-xs text-muted">
            {{ t('huvela.performance.computed.help') }}
          </p>
        </section>
        <section
          v-if="has('raters') && review.raters"
          class="flex flex-col gap-2 rounded-md border border-default bg-default p-4"
        >
          <h3 class="font-heading text-base font-semibold text-highlighted">
            {{ t('huvela.performance.raters.heading') }}
          </h3>
          <ul
            role="list"
            class="flex flex-col gap-2"
          >
            <li
              v-for="rater in review.raters"
              :key="rater.id"
              class="flex flex-col gap-1"
            >
              <span class="text-sm text-default">{{ t(`huvela.performance.relations.${rater.relation}`) }} · {{ rater.displayName }}</span>
              <span class="text-xs text-muted">{{ t(`huvela.performance.rater_states.${rater.state}`) }}</span>
              <UButton
                v-if="review.role === 'hr' && rater.state === 'submitted' && review.state !== 'released'"
                class="self-start"
                color="neutral"
                variant="outline"
                icon="i-lucide-undo-2"
                :label="t('huvela.performance.return.action')"
                @click="openReturn(rater)"
              />
            </li>
          </ul>
        </section>
      </aside>
    </div>

    <ImansFormSlideover
      v-model:open="returnOpen"
      :title="t('huvela.performance.return.title', { name: returnTarget?.name ?? '' })"
      form-id="performance-return"
      :submit-label="t('huvela.performance.return.action')"
      :loading="returning.pending"
      :dirty="returnReason !== ''"
    >
      <template #intro>
        {{ t('huvela.performance.return.intro') }}
      </template>
      <UForm
        id="performance-return"
        :state="{ reason: returnReason }"
        class="flex flex-col gap-4"
        @submit="sendReturn"
      >
        <UFormField
          name="reason"
          :label="t('huvela.performance.return.reason')"
          required
        >
          <UTextarea
            v-model="returnReason"
            class="w-full"
            :rows="4"
            :maxlength="1000"
            autoresize
          />
        </UFormField>
        <ImansFormError :message="returning.message ?? null" />
      </UForm>
    </ImansFormSlideover>
  </div>
</template>
