<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useCloseRound, useDecision, useEvaluation } from './queries';
import EvaluationSetup from './EvaluationSetup.vue';

const props = defineProps<{ candidacyId: string }>();
const { t } = useI18n();
const key = 'huvela.recruiting.evaluation';
const query = useEvaluation(() => props.candidacyId);
const decide = useDecision();
const form = ref(false);
const outcome = ref<'advance_to_offer' | 'reject' | 'hold'>('hold');
const rationale = ref('');
const conflictNote = ref('');
const sittingOn = ref('');
const closing = ref('');
const reason = ref('');
const closeRound = useCloseRound(closing);
const outcomes = computed(() => (['advance_to_offer', 'reject', 'hold'] as const).map(value => ({ value, label: t(`${key}.outcomes.${value}`) })));

async function save() {
  if (await decide.run({ candidacyId: props.candidacyId, outcome: outcome.value, rationale: rationale.value, conflictNote: conflictNote.value, sittingOn: sittingOn.value || null })) {
    form.value = false;
    rationale.value = '';
    conflictNote.value = '';
    await query.refresh();
  }
}

async function release(version: number) {
  if (await closeRound.run({ reason: reason.value }, { expectedVersion: version })) {
    closing.value = '';
    reason.value = '';
    await query.refresh();
  }
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <section class="flex flex-col gap-4">
        <ImansSectionHeader :title="t(`${key}.interviews`)" />
        <EvaluationSetup
          v-if="data.team.length"
          :candidacy-id="candidacyId"
          :team="data.team"
          :actions="data.actions"
          @changed="query.refresh()"
        />
        <p
          v-if="data.interviews.length === 0"
          class="text-muted"
        >
          {{ t(`${key}.noInterviews`) }}
        </p>
        <ul
          v-else
          class="divide-y divide-default"
        >
          <li
            v-for="item in data.interviews"
            :key="item.id"
            class="py-2"
          >
            {{ new Date(item.startsAt).toLocaleString(undefined, { timeZone: item.timeZone }) }} · {{ t(`${key}.interviewStates.${item.state}`) }}
          </li>
        </ul>
        <ImansSectionHeader :title="t(`${key}.scorecards`)" />
        <p
          v-if="data.rounds.length === 0"
          class="text-muted"
        >
          {{ t(`${key}.noScorecards`) }}
        </p>
        <section
          v-for="round in data.rounds"
          :key="round.id"
          class="flex flex-col gap-2"
        >
          <p class="font-medium">
            {{ round.kit.name }} · {{ t(`${key}.roundStates.${round.state}`) }}
          </p>
          <p
            v-if="round.hidden > 0"
            class="text-muted"
          >
            {{ t(`${key}.privateScorecards`) }}
          </p>
          <template v-if="round.actions.includes('close')">
            <UButton
              v-if="closing !== round.id"
              variant="outline"
              :label="t(`${key}.releaseRound`)"
              @click="closing = round.id; reason = ''"
            />
            <form
              v-else
              class="flex flex-col gap-2"
              @submit.prevent="release(round.version)"
            >
              <UFormField
                :label="t(`${key}.releaseReason`)"
                :description="t(`${key}.releaseHint`)"
                required
              >
                <UTextarea
                  v-model="reason"
                  required
                  :maxlength="4000"
                  class="w-full"
                />
              </UFormField>
              <ImansFormError :message="closeRound.message" />
              <UButton
                type="submit"
                :loading="closeRound.pending"
                :disabled="!reason.trim()"
                :label="t(`${key}.releaseRound`)"
              />
            </form>
          </template>
          <ul class="divide-y divide-default">
            <li
              v-for="card in round.scorecards"
              :key="card.id"
              class="flex flex-col gap-2 py-2"
            >
              <p>{{ card.evaluator.name ?? '—' }} · {{ t(`${key}.scorecardStates.${card.state}`) }}</p>
              <UButton
                v-if="(card.state === 'draft' || card.state === 'requested') && (card.mine || round.actions.includes('record_on_behalf'))"
                :to="`/huvela/me/interviews/scorecards/${card.id}`"
                variant="outline"
                :label="t(`${key}.${card.mine ? 'openScorecard' : 'recordScorecard'}`)"
              />
              <template v-if="card.content">
                <p v-if="card.content.recommendation">
                  {{ t(`${key}.recommendation`) }}: {{ t(`${key}.recommendations.${card.content.recommendation}`) }}
                </p>
                <p
                  v-if="card.content.onBehalf"
                  class="text-muted"
                >
                  {{ t(`${key}.recordedByStaff`) }} · {{ t(`${key}.means.${card.content.onBehalf.means}`) }}
                </p>
                <dl class="flex flex-col gap-2">
                  <div
                    v-for="answer in card.content.answers"
                    :key="answer.questionId"
                  >
                    <dt class="text-sm text-muted">
                      {{ answer.text }}
                    </dt>
                    <dd>{{ answer.value === 'not_observed' ? t(`${key}.notObserved`) : (answer.value ?? '—') }}</dd>
                  </div>
                </dl>
                <p
                  v-if="card.content.comment"
                  class="whitespace-pre-line"
                >
                  {{ card.content.comment }}
                </p>
              </template>
            </li>
          </ul>
        </section>
        <section
          v-if="data.decision"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`${key}.decision`)" />
          <p>{{ data.decision.outcome ? t(`${key}.outcomes.${data.decision.outcome}`) : t(`${key}.decisionStates.${data.decision.state}`) }}</p>
          <ul
            v-if="data.decisions?.length"
            class="divide-y divide-default"
          >
            <li
              v-for="entry in data.decisions"
              :key="entry.id"
              class="py-2"
            >
              <p>{{ entry.decider.name ?? '—' }} · {{ t(`${key}.outcomes.${entry.outcome}`) }}</p>
              <p
                v-if="entry.rationale"
                class="whitespace-pre-line text-muted"
              >
                {{ entry.rationale }}
              </p>
            </li>
          </ul>
          <UButton
            v-if="data.decideAs && !form"
            :label="t(`${key}.recordDecision`)"
            @click="form = true"
          />
          <form
            v-if="data.decideAs && form"
            class="flex flex-col gap-3"
            @submit.prevent="save"
          >
            <UFormField :label="t(`${key}.decision`)">
              <USelect
                v-model="outcome"
                :items="outcomes"
              />
            </UFormField>
            <UFormField
              :label="t(`${key}.rationale`)"
              :required="outcome !== 'hold'"
            >
              <UTextarea
                v-model="rationale"
                :maxlength="4000"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t(`${key}.conflictNote`)">
              <UTextarea
                v-model="conflictNote"
                :maxlength="4000"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t(`${key}.sittingOn`)">
              <UInput
                v-model="sittingOn"
                type="date"
              />
            </UFormField>
            <ImansFormError :message="decide.message" />
            <UButton
              type="submit"
              :loading="decide.pending"
              :disabled="decide.pending || (outcome !== 'hold' && !rationale.trim())"
              :label="t(`${key}.recordDecision`)"
            />
          </form>
        </section>
      </section>
    </template>
  </HuvelaRegion>
</template>
