<script setup lang="ts">
import { type LapsedClause, LapsedClauseForm } from '../../pay';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

const { t } = useI18n();
const session = useImansSession();
const format = useTimeFormat();
const reviews = useHuvelaQuery<LapsedClause[]>('/api/huvela/ui/benefits/lapse-reviews', { isEmpty: rows => rows.length === 0 });
const selected = shallowRef<LapsedClause | null>(null);
const open = ref(false);
function select(row: LapsedClause) {
  selected.value = row;
  open.value = true;
}
</script>

<template>
  <ImansSectionHeader :title="t('huvela.pay.adjustments.lapsed.title')" />
  <HuvelaRegion
    :query="reviews"
    :empty="{ icon: 'i-lucide-calendar-check', title: t('huvela.benefits.lapse.empty') }"
  >
    <template #default="{ data }">
      <ul class="divide-y divide-default">
        <li
          v-for="row in data"
          :key="`${row.legalEntityId}:${row.clauseId}`"
          class="flex flex-wrap items-center justify-between gap-3 py-4"
        >
          <div>
            <p class="font-medium">
              {{ row.clauseTitle }}
            </p>
            <p class="text-muted">
              {{ row.legalEntityName }} · {{ row.agreementTitle }} · {{ format.date(row.lapsedOn) }}
            </p>
            <p>{{ row.decision ? t(`huvela.pay.adjustments.lapsed.decisions.${row.decision.decision}`) : t('huvela.benefits.lapse.finding') }}</p>
          </div>
          <UButton
            v-if="session.can('huvela.benefits.manage')"
            :label="t('huvela.pay.adjustments.lapsed.form_title')"
            @click="select(row)"
          />
        </li>
      </ul>
    </template>
  </HuvelaRegion>
  <LapsedClauseForm
    v-model:open="open"
    :clause="selected"
    scope="benefits"
    @saved="reviews.refresh()"
  />
</template>
