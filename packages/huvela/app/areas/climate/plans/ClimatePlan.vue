<script setup lang="ts">
import { computed, ref } from 'vue';
import { ActionPlanView } from '../../../kernel/action-plans';
import { HuvelaRegion } from '../../../kernel/screens';
import { signed } from '../results/model';
import { OUTCOMES, useClimatePlan, useRecordOutcome } from './queries';

const props = defineProps<{ planId: string }>();
const { t } = useI18n();
const plan = useClimatePlan(() => props.planId);
const record = useRecordOutcome(() => props.planId);
const outcome = ref<typeof OUTCOMES[number]>();
const items = computed(() => OUTCOMES.map(value => ({ value, label: t(`huvela.climatePlans.outcomes.${value}`) })));
const texts = ['heard', 'objective', 'willDo'] as const;

async function submit(version: number) {
  if (outcome.value && await record.run({ outcome: outcome.value }, { expectedVersion: version })) await plan.refresh();
}
</script>

<template>
  <HuvelaRegion :query="plan">
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <section
          v-if="data.finding"
          class="flex flex-col gap-4"
        >
          <ImansSectionHeader
            :title="t('huvela.climatePlans.finding')"
            :description="t('huvela.climatePlans.risk')"
            :level="2"
          />
          <dl class="flex flex-col gap-3">
            <div
              v-for="field in texts"
              :key="field"
            >
              <dt class="font-medium">
                {{ t(`huvela.climatePlans.fields.${field}`) }}
              </dt>
              <dd class="whitespace-pre-line text-muted">
                {{ data.finding[field] }}
              </dd>
            </div>
          </dl>
          <UAlert
            v-if="data.finding.ownerLeft"
            color="warning"
            variant="subtle"
            :description="t('huvela.climatePlans.ownerLeft')"
          />
          <ULink
            v-if="data.finding.source"
            :to="data.finding.source.href"
            class="self-start"
          >
            {{ t('huvela.climatePlans.source') }}
          </ULink>
          <p v-if="data.finding.comparison">
            {{ t('huvela.climatePlans.observed', { ...data.finding.comparison, points: signed(data.finding.comparison.delta.points) }) }}
            <span v-if="data.finding.comparison.delta.small"> · {{ t('huvela.climatePlans.small') }}</span>
          </p>
          <p
            v-else
            class="text-muted"
          >
            {{ t('huvela.climatePlans.noComparison') }}
          </p>
          <p v-if="data.finding.outcome">
            {{ t('huvela.climatePlans.outcome') }}: {{ t(`huvela.climatePlans.outcomes.${data.finding.outcome}`) }}
          </p>
          <form
            v-if="data.finding.canRecord"
            class="flex flex-col items-start gap-3"
            @submit.prevent="submit(data.finding.version)"
          >
            <UFormField :label="t('huvela.climatePlans.outcome')">
              <USelect
                v-model="outcome"
                :items="items"
              />
            </UFormField>
            <UButton
              type="submit"
              :disabled="!outcome"
              :loading="record.pending"
              :label="t('huvela.climatePlans.record')"
            />
            <ImansFormError :message="record.message" />
          </form>
        </section>
        <ActionPlanView
          :plan-id="planId"
          @changed="plan.refresh()"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
