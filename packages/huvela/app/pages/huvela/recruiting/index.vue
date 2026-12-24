<script setup lang="ts">
/**
 * The recruiter's worklist (`/huvela/recruiting`): the Openings they recruit for, oldest first,
 * with those open longer than the ageing threshold marked; open Openings whose requisition has no
 * free Slot left (to close); requisitions waiting for direct authorisation; standing requisitions
 * whose validity ends within ten days.
 */
import { useRecruitingWorklist } from '../../../areas/recruiting';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist' }],
  permission: 'huvela.recruiting.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const worklist = useRecruitingWorklist();
</script>

<template>
  <ImansPage
    id="huvela-recruiting"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-list-checks"
        :title="t('huvela.recruiting.nav.worklist')"
        :description="t('huvela.recruiting.openings.worklist.description')"
      />
    </template>
    <HuvelaRegion
      :query="worklist"
      :empty="{ icon: 'i-lucide-list-checks', title: t('huvela.recruiting.openings.worklist.empty_title'), description: t('huvela.recruiting.openings.worklist.empty_description'), actionLabel: t('huvela.recruiting.nav.openings'), actionTo: '/huvela/recruiting/openings' }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <section
            v-if="data.myOpenings.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t('huvela.recruiting.openings.worklist.mine_title')"
              :description="t('huvela.recruiting.openings.worklist.mine_description', { days: data.ageingDays })"
            />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data.myOpenings"
                :key="item.id"
              >
                <NuxtLink
                  :to="`/huvela/recruiting/openings/${item.id}`"
                  class="flex min-h-16 flex-wrap items-center gap-2 py-2"
                >
                  <span class="flex-1 font-medium text-highlighted">{{ item.number }} · {{ item.title }}</span>
                  <UBadge
                    v-if="item.ageing"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-hourglass"
                    :label="t('huvela.recruiting.openings.worklist.ageing')"
                  />
                  <span class="text-sm text-muted">{{ item.ageDays === null ? '—' : t('huvela.recruiting.openings.detail.age', item.ageDays) }}</span>
                </NuxtLink>
              </li>
            </ul>
          </section>
          <section
            v-if="data.filled.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t('huvela.recruiting.openings.worklist.filled_title')"
              :description="t('huvela.recruiting.openings.worklist.filled_description')"
            />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data.filled"
                :key="item.id"
              >
                <NuxtLink
                  :to="`/huvela/recruiting/openings/${item.id}`"
                  class="flex min-h-16 items-center py-2 font-medium text-highlighted"
                >
                  {{ item.number }} · {{ item.title }}
                </NuxtLink>
              </li>
            </ul>
          </section>
          <section
            v-if="data.toAuthorise.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t('huvela.recruiting.openings.worklist.to_authorise_title')"
              :description="t('huvela.recruiting.openings.worklist.to_authorise_description')"
            />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data.toAuthorise"
                :key="item.id"
              >
                <NuxtLink
                  :to="`/huvela/recruiting/requisitions/${item.id}`"
                  class="flex min-h-16 flex-col justify-center gap-1 py-2"
                >
                  <span class="font-medium text-highlighted">{{ item.number }} · {{ item.title }}</span>
                  <span class="text-sm text-muted">{{ item.unit.name ?? '—' }}</span>
                </NuxtLink>
              </li>
            </ul>
          </section>
          <section
            v-if="data.validityEnding.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t('huvela.recruiting.openings.worklist.validity_title')"
              :description="t('huvela.recruiting.openings.worklist.validity_description')"
            />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data.validityEnding"
                :key="item.id"
              >
                <NuxtLink
                  :to="`/huvela/recruiting/requisitions/${item.id}`"
                  class="flex min-h-16 flex-col justify-center gap-1 py-2"
                >
                  <span class="font-medium text-highlighted">{{ item.number }} · {{ item.title }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.recruiting.openings.worklist.valid_until', { date: item.validUntil ? format.date(item.validUntil) : '—' }) }}</span>
                </NuxtLink>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
