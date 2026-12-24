<script setup lang="ts">
/**
 * The "records only" notice a screen shows above a feature its country's pack does not support:
 * Huvela keeps the records but calculates nothing from the country's rules. For a partly supported
 * feature it says so, with the pack's notes. Nothing is shown when the feature is supported.
 *
 * @example
 * const capabilities = useCountryCapabilities(() => entity.country);
 * <HuvelaRecordsOnlyNotice v-if="capabilities.data" :level="capabilities.data.level('payroll.grossToNet')"
 *   :notes="capabilities.data.notes('payroll.grossToNet')" />
 */
import type { CapabilityLevel } from './capabilities';

withDefaults(defineProps<{
  level: CapabilityLevel;
  /** The pack's notes, as copy keys. */
  notes?: readonly string[];
}>(), {
  notes: () => [],
});

const { t } = useI18n();
</script>

<template>
  <UAlert
    v-if="level !== 'supported'"
    color="info"
    variant="subtle"
    icon="i-lucide-info"
    :title="level === 'partial' ? t('huvela.country.records_only.partial_title') : t('huvela.country.records_only.title')"
    :description="level === 'partial' ? notes.map(note => t(note)).join(' ') : t('huvela.country.records_only.description')"
  />
</template>
