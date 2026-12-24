<script setup lang="ts">
/**
 * A result someone shared with the viewer, read-only: who shared it and until when, the four fixed
 * statements and the disclaimer, and the factor lines. Never the Person's answers or reflection.
 * Opening it is recorded and shown to the Person who shared it.
 */
import { HuvelaRegion } from '../../kernel/screens';
import { useTimeFormat } from '../../kernel/time';
import FactorLines from './FactorLines.vue';
import FixedStatements from './FixedStatements.vue';
import { localized } from './model';
import { useSharedResult } from './queries';

const props = defineProps<{ shareId: string }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const result = useSharedResult(() => props.shareId);
</script>

<template>
  <HuvelaRegion
    :query="result"
    :not-found="{ icon: 'i-lucide-eye-off', title: t('huvela.assessments.shared.ended_title'), description: t('huvela.assessments.shared.ended_description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <ImansSectionHeader
          :title="localized(data.name, locale)"
          :description="t('huvela.assessments.shared.by', { name: data.sharerName, date: format.date(data.completedOn), until: format.date(data.expiresOn) })"
          :level="2"
        />
        <p class="text-sm text-muted">
          {{ t('huvela.assessments.shared.view_recorded', { name: data.sharerName }) }}
        </p>
        <FixedStatements :facts="data" />
        <FactorLines :factors="data.factors" />
      </div>
    </template>
  </HuvelaRegion>
</template>
