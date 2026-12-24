<script setup lang="ts">
/**
 * For me › Time (`/huvela/me/time`): phone first. The punch with the server's clock and zone,
 * today's marks with their receipts, the receipts of the last 48 hours (at least what arts. 79 and
 * 80 ask), and a relationship switcher when the person has two. The `worktime` area contributes
 * today's expectation and what needs attention through the page's sections. A viewer not linked to
 * a person, or with no relationship that tracks time, sees why.
 */
import { computed, ref } from 'vue';
import { type MyTimeView, PunchButton, ReceiptCard, myTimeSections, useMyTime } from '../../../../areas/timeclock';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.timeclock.nav.my_time' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const chosen = ref<string | undefined>(undefined);
const time = useMyTime(chosen);
const sections = myTimeSections();

const before = computed(() => sections.filter(section => (section.order ?? 0) < 100));
const after = computed(() => sections.filter(section => (section.order ?? 0) >= 100));

function selected(data: MyTimeView) {
  return data.relationships.find(item => item.id === data.selectedId) ?? null;
}

function choices(data: MyTimeView) {
  return data.relationships.map(item => ({
    label: item.registrationNumber ? `${item.legalEntityName} · ${item.registrationNumber}` : item.legalEntityName,
    value: item.id,
  }));
}

async function recorded(): Promise<void> {
  await time.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-time"
    width="medium"
  >
    <HuvelaRegion :query="time">
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="!data.linked"
          icon="i-lucide-clock"
          :title="t('huvela.timeclock.journal.page.unlinked.title')"
          :description="t('huvela.timeclock.journal.page.unlinked.description')"
        />
        <HuvelaNothingForYou
          v-else-if="data.relationships.length === 0 || !selected(data)"
          icon="i-lucide-clock"
          :title="t('huvela.timeclock.journal.page.none.title')"
          :description="t('huvela.timeclock.journal.page.none.description')"
        />
        <div
          v-else
          class="flex flex-col gap-6"
        >
          <UFormField
            v-if="data.relationships.length > 1"
            :label="t('huvela.timeclock.journal.page.relationship')"
            name="relationship"
          >
            <USelect
              :model-value="data.selectedId ?? undefined"
              :items="choices(data)"
              class="w-full"
              @update:model-value="(value: string) => { chosen = value; }"
            />
          </UFormField>

          <component
            :is="section.component"
            v-for="section in before"
            :key="section.id"
            :relationship-id="data.selectedId"
            :local-date="selected(data)!.localDate"
          />

          <PunchButton
            :relationship="selected(data)!"
            :server-now="data.serverNow"
            :can-punch="data.canPunch"
            @recorded="recorded"
          />

          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="t('huvela.timeclock.journal.page.today')" />
            <p
              v-if="data.today.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.timeclock.journal.page.today_empty') }}
            </p>
            <ul
              v-else
              role="list"
              class="grid grid-cols-1 gap-3"
            >
              <li
                v-for="receipt in data.today"
                :key="receipt.journalId"
              >
                <ReceiptCard :receipt="receipt" />
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.timeclock.journal.page.recent')"
              :description="t('huvela.timeclock.journal.page.recent_description')"
            />
            <p
              v-if="data.recent.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.timeclock.journal.page.recent_empty') }}
            </p>
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.timeclock.journal.page.recent_count', data.recent.length) }}
            </p>
            <div>
              <UButton
                :label="t('huvela.timeclock.journal.page.all_receipts')"
                icon="i-lucide-receipt-text"
                variant="outline"
                color="neutral"
                class="min-h-16 justify-center"
                :to="data.selectedId ? `/huvela/me/time/receipts?relationshipId=${data.selectedId}` : '/huvela/me/time/receipts'"
              />
            </div>
          </section>

          <component
            :is="section.component"
            v-for="section in after"
            :key="section.id"
            :relationship-id="data.selectedId"
            :local-date="selected(data)!.localDate"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
