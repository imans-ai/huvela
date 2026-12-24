<script setup lang="ts">
/**
 * My team › Pay (`/huvela/team/pay`): my direct reports today, each with their Job and range where
 * the structure shares ranges with managers. Pay itself is shown to a manager only through a Grant
 * covering pay, and until the `pay` area answers pay the page says so. Someone who manages nobody
 * sees the "nothing here for you" state.
 */
import { HuvelaNothingForYou, HuvelaRegion } from '../../../kernel/screens';
import RangeShownBlock from './RangeShownBlock.vue';
import { useTeamPay } from './queries';

const { t } = useI18n();
const pay = useTeamPay();
</script>

<template>
  <HuvelaRegion :query="pay">
    <template #default="{ data }">
      <HuvelaNothingForYou
        v-if="!data.manages"
        :title="t('huvela.compensation.team.nothing.title')"
        :description="t('huvela.compensation.team.nothing.description')"
      />
      <div
        v-else
        class="flex flex-col gap-4"
      >
        <p class="text-sm text-muted">
          {{ data.pay === 'supported' ? t('huvela.compensation.team.pay_needs_grant') : t('huvela.compensation.team.pay_not_recorded') }}
        </p>
        <ul class="flex flex-col gap-4">
          <li
            v-for="row in data.rows"
            :key="row.relationshipId"
            class="flex flex-col gap-3 rounded-md border border-default p-4"
          >
            <div class="flex flex-col">
              <span class="font-medium text-highlighted">{{ row.name }}</span>
              <span class="text-sm text-muted">{{ row.jobTitle ?? t('huvela.compensation.me.no_job') }}</span>
            </div>
            <RangeShownBlock :range="row.range" />
          </li>
        </ul>
      </div>
    </template>
  </HuvelaRegion>
</template>
