<script setup lang="ts">
/**
 * For me › Time › Receipts (`/huvela/me/time/receipts`): every punch receipt of mine, newest first,
 * a page at a time, each with its HTML file. Kept as long as the punch.
 */
import { onMounted } from 'vue';
import { ReceiptCard, useMyReceipts } from '../../../../areas/timeclock';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.timeclock.nav.my_time', to: '/huvela/me/time' }, { labelKey: 'huvela.timeclock.breadcrumbs.receipts' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const route = useRoute();
const relationshipId = typeof route.query.relationshipId === 'string' ? route.query.relationshipId : undefined;
const receipts = useMyReceipts(relationshipId);

onMounted(() => {
  void receipts.load(true);
});
</script>

<template>
  <ImansPage
    id="huvela-me-time-receipts"
    width="medium"
  >
    <div class="flex flex-col gap-4">
      <ImansSectionHeader
        :title="t('huvela.timeclock.journal.receipts_page.title')"
        :description="t('huvela.timeclock.journal.receipts_page.description')"
      />
      <UAlert
        v-if="receipts.failure.value"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="t(receipts.failure.value.i18nKey, { ...receipts.failure.value.params })"
      />
      <ImansEmptyState
        v-else-if="!receipts.pending.value && receipts.items.value.length === 0"
        icon="i-lucide-receipt-text"
        :heading-level="2"
        :title="t('huvela.timeclock.journal.receipts_page.empty.title')"
        :description="t('huvela.timeclock.journal.receipts_page.empty.description')"
      />
      <ul
        v-else
        role="list"
        class="grid grid-cols-1 gap-3"
      >
        <li
          v-for="receipt in receipts.items.value"
          :key="receipt.journalId"
        >
          <ReceiptCard :receipt="receipt" />
        </li>
      </ul>
      <div v-if="!receipts.done.value">
        <UButton
          :label="t('huvela.timeclock.journal.receipts_page.more')"
          icon="i-lucide-chevrons-down"
          variant="outline"
          color="neutral"
          class="min-h-16 justify-center"
          :loading="receipts.pending.value"
          @click="receipts.load()"
        />
      </div>
    </div>
  </ImansPage>
</template>
