<script setup lang="ts">
import { BenefitOperations, InvoiceIntake, useInvoiceVariances } from '../../../areas/benefits';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.benefits.nav.overview', to: '/huvela/benefits' }, { labelKey: 'huvela.benefits.nav.providers' }],
  permission: 'huvela.benefits.view',
});

const { t } = useI18n();
const session = useImansSession();
const open = ref(false);
const invoiceId = ref('');
const variances = useInvoiceVariances(invoiceId);
</script>

<template>
  <ImansPage
    id="huvela-benefits-providers"
    width="full"
  >
    <template #actions>
      <UButton
        v-if="session.can('huvela.import.prepare') && session.can('huvela.benefits.manage')"
        to="/huvela/people/imports"
        variant="outline"
        :label="t('huvela.benefits.invoice_sheet.title')"
      />
      <UButton
        v-if="session.can('huvela.benefits.manage')"
        icon="i-lucide-upload"
        :label="t('huvela.benefits.invoice.upload')"
        @click="open = true"
      />
    </template>
    <BenefitOperations group="providers" />
    <HuvelaRegion
      :query="variances"
      :empty="{ icon: 'i-lucide-clipboard-check', title: t('huvela.benefits.invoice.empty'), description: t('huvela.benefits.invoice.aggregate_only') }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="py-3"
          >
            {{ row.kind ? t(`huvela.benefits.invoice.variance.${row.kind}`) : '—' }}
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <InvoiceIntake
      v-model:open="open"
      @reconciled="invoiceId = $event"
    />
  </ImansPage>
</template>
