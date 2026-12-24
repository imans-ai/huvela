<script setup lang="ts">
/**
 * Campaigns (`/huvela/assessments/campaigns`): each campaign with its totals only, the invited
 * count and completion as a bucket, and nothing at all below ten invited. Nothing per Person,
 * nothing to the manager; who declined is never shown.
 */
import { ref } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import { useTimeFormat } from '../../kernel/time';
import OfferForm from './OfferForm.vue';
import { type CampaignView, localized } from './model';
import { useCampaigns, useInstruments, useProfessionals } from './queries';

const { t, locale } = useI18n();
const format = useTimeFormat();
const list = useCampaigns();
const instruments = useInstruments();
const professionals = useProfessionals();
const offerOpen = ref(false);

const totalsText = (item: CampaignView) => (item.totals.shown
  ? t('huvela.assessments.campaigns.totals', { invited: item.totals.invited, completion: t(`huvela.assessments.completion.${item.totals.completion}`) })
  : t('huvela.assessments.campaigns.too_small', { minimum: item.totals.minimum }));
</script>

<template>
  <div class="flex flex-col gap-4">
    <ImansToolbar>
      <template #actions>
        <UButton
          :label="t('huvela.assessments.campaigns.new')"
          icon="i-lucide-plus"
          color="primary"
          :disabled="!instruments.data"
          @click="offerOpen = true"
        />
      </template>
    </ImansToolbar>
    <HuvelaRegion
      :query="list"
      :empty="{ icon: 'i-lucide-send', title: t('huvela.assessments.campaigns.empty_title'), description: t('huvela.assessments.campaigns.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="item in data"
            :key="item.id"
            class="flex min-h-16 flex-col gap-1 rounded-md border border-default p-4"
          >
            <span class="font-medium">{{ localized(item.name, locale) }}</span>
            <span class="text-sm text-muted">{{ t('huvela.assessments.campaigns.offered_on', { date: format.instant(item.offeredAt, { dateStyle: 'medium' }) }) }}</span>
            <span class="text-sm">{{ totalsText(item) }}</span>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <OfferForm
      v-model:open="offerOpen"
      :instruments="instruments.data ?? []"
      :professionals="professionals.data ?? []"
      @offered="list.refresh()"
    />
  </div>
</template>
