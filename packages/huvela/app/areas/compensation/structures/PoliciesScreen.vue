<script setup lang="ts">
/**
 * The compensation policies page body (`/huvela/compensation/policies`): each policy Rule Parameter
 * (hiring position, promotion increases and landing, red-circle treatment, exception threshold)
 * with the Company Policy each Legal Entity set, read through the `rules` kernel. Values are set on
 * the Company Policies page in Settings, the one place a Rule Parameter is set; a policy with no
 * value is not applied.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import type { PolicyValue } from './model';
import { usePolicies } from './queries';

const { t, locale } = useI18n();
const session = useImansSession();
const policies = usePolicies();
const canEditPolicies = computed(() => session.can('huvela.policies.view'));
const RED_CIRCLE = ['allow', 'freeze', 'lump_sum'] as const;
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

function shown(key: string, type: string, value: PolicyValue | null): string {
  if (value === null) return t('huvela.compensation.policies.not_set');
  if (type === 'boolean') return value ? t('huvela.compensation.policies.yes') : t('huvela.compensation.policies.no');
  if (key === 'compensation.red_circle_treatment') {
    const treatment = RED_CIRCLE[Number(value)];
    return treatment ? t(`huvela.compensation.policies.red_circle.${treatment}`) : String(value);
  }
  if (type === 'rate') return new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }).format(Number(value));
  return String(value);
}
</script>

<template>
  <HuvelaRegion :query="policies">
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <UAlert
          icon="i-lucide-info"
          color="neutral"
          variant="subtle"
          :description="t('huvela.compensation.policies.where_set')"
          :actions="canEditPolicies ? [{ label: t('huvela.compensation.policies.open_settings'), to: '/huvela/settings/policies', color: 'neutral', variant: 'outline' }] : undefined"
        />
        <section
          v-for="row in data.rows"
          :key="row.key"
        >
          <ImansSectionHeader
            :title="t(row.labelKey)"
            :description="t(`huvela.compensation.policies.help.${row.key.replace('compensation.', '')}`)"
            :level="2"
          />
          <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
            <li
              v-for="cell in row.cells"
              :key="cell.legalEntityId"
              class="flex min-h-16 flex-col justify-center gap-1 p-3 @md:flex-row @md:items-center @md:justify-between"
            >
              <span class="text-default">{{ cell.legalEntityName }}</span>
              <span class="flex flex-col @md:items-end">
                <span :class="cell.value === null ? 'text-muted' : 'font-medium text-highlighted tabular-nums'">
                  {{ shown(row.key, row.type, cell.value) }}
                </span>
                <span
                  v-if="cell.from"
                  class="text-xs text-muted"
                >
                  {{ t('huvela.compensation.policies.since', { date: formatDate(cell.from) }) }}
                </span>
              </span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
