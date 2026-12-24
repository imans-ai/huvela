<script setup lang="ts">
/**
 * For me › My statements: the Person's published statements by year, newest first, with their
 * period, kind and employer, a switcher when they have more than one relationship, and a replaced
 * statement marked as such. Workers and former workers alike (ADR 0081). Phone first: one large
 * row per statement, no table. A user linked to no Person is told so.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { statementsByYear } from './grouping';
import { useMyStatements } from './queries';

const ALL = 'all';
const { t } = useI18n();
const dates = useTimeFormat();
const statements = useMyStatements();
const relationship = ref<string>(ALL);

const relationshipItems = computed(() => [
  { value: ALL, label: t('huvela.payroll.mine.all_relationships') },
  ...(statements.data?.relationships ?? []).map(item => ({ value: item.relationshipId, label: item.legalEntityName })),
]);
const years = computed(() => statementsByYear(statements.data?.statements ?? [], relationship.value === ALL ? null : relationship.value));
const unlinked = computed(() => statements.data !== undefined && !statements.data.linked);
</script>

<template>
  <HuvelaRegion
    :query="statements"
    :empty="{
      icon: 'i-lucide-receipt-text',
      title: unlinked ? t('huvela.payroll.mine.unlinked_title') : t('huvela.payroll.mine.empty_title'),
      description: unlinked ? t('huvela.payroll.mine.unlinked_description') : t('huvela.payroll.mine.empty_description'),
    }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <UFormField
          v-if="data.relationships.length > 1"
          name="relationship"
          :label="t('huvela.payroll.mine.relationship')"
        >
          <USelect
            v-model="relationship"
            class="w-full"
            :items="relationshipItems"
          />
        </UFormField>
        <section
          v-for="group in years"
          :key="group.year"
          class="flex flex-col gap-2"
        >
          <h2 class="font-medium text-highlighted">
            {{ group.year }}
          </h2>
          <ul class="flex flex-col gap-2">
            <li
              v-for="item in group.items"
              :key="item.id"
            >
              <NuxtLink
                :to="`/huvela/me/statements/${item.id}`"
                class="flex min-h-16 flex-col justify-center gap-1 rounded-md border border-default px-4 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span class="font-medium text-highlighted">{{ t(`huvela.payroll.statement_kinds.${item.kind}`) }} · {{ item.periodKey }}</span>
                <span class="text-sm text-muted">
                  {{ item.legalEntityName }}<template v-if="item.publishedAt"> · {{ t('huvela.payroll.mine.published_on', { date: dates.instant(item.publishedAt) }) }}</template>
                </span>
                <span class="flex flex-wrap items-center gap-2">
                  <UBadge
                    v-if="item.state === 'superseded'"
                    color="neutral"
                    variant="subtle"
                    icon="i-lucide-replace"
                    :label="t('huvela.payroll.mine.superseded')"
                  />
                  <span
                    v-if="item.questions > 0"
                    class="text-sm text-muted"
                  >{{ t('huvela.payroll.mine.questions', item.questions) }}</span>
                </span>
              </NuxtLink>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
