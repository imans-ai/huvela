<script setup lang="ts">
import { HuvelaRegion } from '../../../kernel/screens';
import { useMyPlans } from './queries';

const plans = useMyPlans();
const { t } = useI18n();
</script>

<template>
  <HuvelaRegion :query="plans">
    <template #default="{ data }">
      <section
        v-if="data.length"
        class="flex flex-col gap-3"
      >
        <ImansSectionHeader
          :title="t('huvela.climatePlans.published')"
          :level="2"
        />
        <ul class="flex flex-col gap-3">
          <li
            v-for="plan in data"
            :key="plan.id"
            class="flex min-h-16 flex-col items-start gap-2 rounded-md border border-default p-4"
          >
            <h3 class="font-medium">
              {{ plan.title }}
            </h3>
            <UBadge
              color="neutral"
              variant="subtle"
              :label="t(`huvela.action_plans.states.${plan.state}`)"
            />
            <p class="whitespace-pre-line">
              {{ plan.heard }}
            </p>
            <p class="whitespace-pre-line">
              {{ plan.reason ?? plan.willDo }}
            </p>
          </li>
        </ul>
      </section>
    </template>
  </HuvelaRegion>
</template>
