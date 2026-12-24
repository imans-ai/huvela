<script setup lang="ts">
/**
 * The Person Record tab Pay: base pay of the relationships the viewer reaches, with history. Listed
 * by the record query only for a viewer whose rule covers `compensation` (a manager never sees it).
 * Below it, the person's pay records (`PayRecordsSection` of the `recurring` group: recurring
 * elements, authorisations, payment account). Contract of a tab: prop `record`.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import PayRecordsSection from '../recurring/PayRecordsSection.vue';
import PayHistory from './PayHistory.vue';
import { usePayOf } from './queries';

const props = defineProps<{ record: { readonly person: { readonly id: string } } }>();

const { t } = useI18n();
const pay = usePayOf(() => props.record.person.id);
</script>

<template>
  <div class="flex flex-col gap-8">
    <HuvelaRegion
      :query="pay"
      :empty="{ icon: 'i-lucide-banknote', title: t('huvela.pay.base.tab.empty_title'), description: t('huvela.pay.base.tab.empty_description') }"
    >
      <template #default="{ data }">
        <PayHistory
          :relationships="data.relationships"
          :hidden="data.hidden"
        />
      </template>
    </HuvelaRegion>
    <PayRecordsSection :person-id="record.person.id" />
  </div>
</template>
