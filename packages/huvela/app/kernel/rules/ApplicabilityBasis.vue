<script setup lang="ts">
/**
 * One cell of the applicability grid opened: the Applicability Decision that holds for an
 * agreement at an Establishment, with its basis (what the Country Pack proposed and why, the
 * evidence a person relied on, since when), and "Decide", which asks the page to open the decision
 * form filled in. Shown in the grid's popover and, on a phone, in a slideover. Reads only; the form
 * records the decision.
 */
import { useTimeFormat } from '../time';
import { APPLICABILITY_CELL_ICONS, type ApplicabilityCell } from './applicability-grid';

defineProps<{
  cell: ApplicabilityCell;
  establishment: string;
  agreement: string;
  canConfirm: boolean;
}>();
const emit = defineEmits<{ decide: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
</script>

<template>
  <div class="flex flex-col gap-3 text-sm">
    <div class="flex flex-col gap-1">
      <span class="text-muted">{{ establishment }}</span>
      <ULink
        class="font-medium text-highlighted underline"
        :to="`/huvela/administration/agreements/${cell.column}`"
      >
        {{ agreement }}
      </ULink>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <UIcon
        :name="APPLICABILITY_CELL_ICONS[cell.state]"
        class="size-4"
        aria-hidden="true"
      />
      <span class="font-medium text-highlighted">{{ t(`huvela.agreements.grid.states.${cell.state}`) }}</span>
      <UBadge
        v-if="cell.decision && cell.decision.trigger !== 'proposal'"
        :label="t(`huvela.agreements.triggers.${cell.decision.trigger}`)"
        color="neutral"
        variant="outline"
      />
    </div>
    <template v-if="cell.decision">
      <span class="text-muted">{{ t('huvela.agreements.list.from', { from: format.date(cell.decision.from) }) }}</span>
      <span>{{ t('huvela.agreements.decide.proposed', { outcome: t(`huvela.agreements.outcomes.${cell.decision.proposed}`) }) }}</span>
      <ul
        v-if="cell.decision.reasons.length > 0"
        class="flex flex-col gap-1 text-muted"
      >
        <li
          v-for="reason in cell.decision.reasons"
          :key="reason"
        >
          {{ t(reason) }}
        </li>
      </ul>
      <p v-if="cell.decision.evidence">
        {{ t('huvela.agreements.decide.evidence') }}: {{ cell.decision.evidence }}
      </p>
      <p
        v-else-if="cell.decision.evidence === undefined"
        class="text-muted"
      >
        {{ t('huvela.agreements.decide.evidence') }}: — {{ t('huvela.agreements.grid.evidence_hidden') }}
      </p>
      <div
        v-if="canConfirm"
        class="flex flex-wrap gap-2"
      >
        <UButton
          :label="t('huvela.agreements.decide.action')"
          :aria-label="t('huvela.agreements.decide.action_named', { name: `${establishment} · ${agreement}` })"
          icon="i-lucide-gavel"
          color="primary"
          @click="emit('decide')"
        />
      </div>
    </template>
    <p
      v-else-if="cell.state === 'not_proposed'"
      class="text-muted"
    >
      {{ t('huvela.agreements.grid.not_proposed_help') }}
    </p>
    <p
      v-else
      class="text-muted"
    >
      {{ t('huvela.agreements.reasons.establishment_not_in_scope') }}
    </p>
  </div>
</template>
