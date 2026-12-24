<script setup lang="ts">
/**
 * One Decision Package as its deciders and compensation read it: the Legal Entity, whether it holds
 * the rows of its deciders (part 2), its revision and state, how many rows it decides, and the
 * facts its route reads: budget exceeded, exceptions, the highest increase, promotions. The
 * Approval Case opens from it. Fits a phone.
 */
import { computed } from 'vue';
import type { PackageState, PackageView } from './model';

const props = defineProps<{
  pkg: PackageView;
  /** The Legal Entity's name. */
  entityName: string;
}>();

const { t } = useI18n();

const STATE_COLOR: Record<PackageState, 'neutral' | 'info' | 'success' | 'error' | 'warning'> = {
  pending: 'info',
  approved: 'success',
  rejected: 'error',
  returned: 'warning',
  withdrawn: 'neutral',
};

const facts = computed(() => {
  const value = props.pkg.facts;
  return [
    { key: 'budget_exceeded', text: value.budget_exceeded === true ? t('huvela.compensation.reviews.package.budget_exceeded') : t('huvela.compensation.reviews.package.within_budget') },
    { key: 'exception_count', text: t('huvela.compensation.reviews.package.exceptions', { count: Number(value.exception_count ?? 0) }, Number(value.exception_count ?? 0)) },
    { key: 'max_increase_percent', text: t('huvela.compensation.reviews.package.max_increase', { percent: String(value.max_increase_percent ?? 0) }) },
    { key: 'promotion_count', text: t('huvela.compensation.reviews.package.promotions', { count: Number(value.promotion_count ?? 0) }, Number(value.promotion_count ?? 0)) },
  ];
});
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-md border border-default p-4"
    :aria-label="t('huvela.compensation.reviews.package.label', { entity: entityName })"
  >
    <div class="flex flex-wrap items-center gap-2">
      <h3 class="font-medium text-highlighted">
        {{ entityName }}
      </h3>
      <UBadge
        :label="t(`huvela.compensation.reviews.package_states.${pkg.state}`)"
        :color="STATE_COLOR[pkg.state]"
        variant="subtle"
      />
      <UBadge
        v-if="pkg.part === 2"
        :label="t('huvela.compensation.reviews.package.deciders_part')"
        color="neutral"
        variant="outline"
      />
    </div>
    <p class="text-sm text-muted">
      {{ t('huvela.compensation.reviews.package.rows', { count: pkg.rows, revision: pkg.revision }, pkg.rows) }}
    </p>
    <ul class="flex flex-col gap-1 text-sm">
      <li
        v-for="fact in facts"
        :key="fact.key"
      >
        {{ fact.text }}
      </li>
    </ul>
    <UButton
      v-if="pkg.approvalCaseId"
      class="self-start"
      :to="`/huvela/approvals/${pkg.approvalCaseId}`"
      :label="t('huvela.compensation.reviews.package.open_case')"
      icon="i-lucide-stamp"
      color="neutral"
      variant="outline"
    />
  </section>
</template>
