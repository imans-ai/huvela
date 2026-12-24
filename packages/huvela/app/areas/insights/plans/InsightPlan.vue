<script setup lang="ts">
import { ref } from 'vue';
import { ActionPlanView } from '../../../kernel/action-plans';
import { SuppressedCell, formatValue } from '../../../kernel/analytics';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import ReviewFinding from './ReviewFinding.vue';
import { useFinding } from './queries';

const props = defineProps<{ planId: string }>();
const { t, locale } = useI18n();
const time = useTimeFormat();
const query = useFinding(() => props.planId);
const reviewing = ref(false);
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <section
          v-if="data.finding"
          class="flex flex-col gap-4"
        >
          <ImansSectionHeader
            :title="t('huvela.insights.plans.finding')"
            :description="t('huvela.insights.plans.noCausality')"
            :level="2"
          />
          <p class="whitespace-pre-line">
            {{ data.finding.finding }}
          </p>
          <p
            v-if="data.finding.hypothesis"
            class="whitespace-pre-line"
          >
            {{ t('huvela.insights.plans.hypothesis') }}: {{ data.finding.hypothesis }}
          </p>
          <dl class="grid gap-4 @3xl:grid-cols-3">
            <div>
              <dt>{{ t('huvela.insights.plans.baseline', { metric: t(data.finding.metric.labelKey), version: data.finding.metric.version }) }}</dt>
              <dd>
                <ULink :to="`/huvela/insights/results/${data.finding.baselineResultId}`">
                  <template v-if="data.finding.baseline.value !== null">
                    {{ formatValue(data.finding.baseline.value, data.finding.unit, locale) }}
                  </template>
                  <SuppressedCell
                    v-else
                    :state="data.finding.baseline.state"
                    :reason="data.finding.baseline.reason"
                  />
                  <span> · {{ time.date(data.finding.baseline.to) }}</span>
                </ULink>
              </dd>
            </div>
            <div v-if="data.finding.expectedEffect">
              <dt>{{ t('huvela.insights.plans.target') }}</dt>
              <dd>{{ formatValue(data.finding.expectedEffect.target, data.finding.unit, locale) }}</dd>
            </div>
            <div>
              <dt>{{ t('huvela.insights.plans.reviewDate') }}</dt>
              <dd>{{ time.date(data.finding.reviewOn) }}</dd>
            </div>
          </dl>
          <UButton
            v-if="data.finding.canRecord"
            class="self-start"
            :label="t('huvela.insights.plans.recordReview')"
            @click="reviewing = true"
          />
          <ReviewFinding
            v-if="data.finding.canRecord"
            v-model:open="reviewing"
            :plan-id="planId"
            :version="data.plan.version"
            :review-on="data.finding.reviewOn"
            @saved="query.refresh()"
          />
          <ul
            v-if="data.finding.reviews.length"
            class="flex flex-col gap-4"
          >
            <li
              v-for="review in data.finding.reviews"
              :key="review.id"
              class="flex flex-col gap-2 border-t border-default pt-4"
            >
              <p class="font-medium">
                {{ time.date(review.on) }} · {{ t(`huvela.insights.plans.judgements.${review.judgement}`) }}
              </p>
              <p class="whitespace-pre-line">
                {{ review.observation }}
              </p>
              <ULink
                :to="`/huvela/insights/results/${review.followUpResultId}`"
                class="self-start"
              >
                {{ t('huvela.insights.plans.followUp') }}:
                <template v-if="review.followUp.value !== null">
                  {{ formatValue(review.followUp.value, data.finding.unit, locale) }}
                </template>
                <SuppressedCell
                  v-else
                  :state="review.followUp.state"
                  :reason="review.followUp.reason"
                />
              </ULink>
              <p v-if="review.change !== null">
                {{ t('huvela.insights.plans.change', { value: formatValue(review.change, data.finding.unit, locale) }) }}
              </p>
              <p
                v-if="review.followUp.provisional || data.finding.baseline.provisional"
                class="text-muted"
              >
                {{ t('huvela.insights.plans.provisional') }}
              </p>
              <p
                v-if="review.definitionChanged"
                class="text-muted"
              >
                {{ t('huvela.insights.plans.definitionChanged') }}
              </p>
              <p
                v-if="review.populationChange === 'above_threshold'"
                class="text-muted"
              >
                {{ t('huvela.insights.plans.populationChanged') }}
              </p>
            </li>
          </ul>
        </section>
        <ActionPlanView
          :plan-id="planId"
          @changed="query.refresh()"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
