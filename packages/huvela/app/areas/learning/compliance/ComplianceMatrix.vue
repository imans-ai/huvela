<script setup lang="ts">
import { useTimeFormat } from '../../../kernel/time';
import { HeatGrid } from '../../../kernel/visual';
import { CertificationBadge } from '../certifications';
import type { MatrixRow } from './model';

const props = defineProps<{ rows: MatrixRow[] }>();
const { t, te, n } = useI18n();
const format = useTimeFormat();
function title(row: MatrixRow) {
  if (row.title !== row.certificationCode) return row.title;
  const key = `huvela.learning.compliance_view.certification_names.${row.certificationCode}`;
  return te(key) ? t(key) : t('huvela.learning.compliance_view.unnamed_certification', { code: row.certificationCode });
}
const groupOf = (row: MatrixRow) => row.groupId ?? 'unplaced';
const groups = computed(() => [...new Map(props.rows.map(row => [groupOf(row), { key: groupOf(row), label: row.groupLabel ?? t('huvela.learning.compliance_view.unplaced') }])).values()]);
const certifications = computed(() => [...new Map(props.rows.map(row => [row.certificationCode, { key: row.certificationCode, label: title(row) }])).values()]);
const cells = computed(() => {
  const buckets = new Map<string, MatrixRow[]>();
  for (const row of props.rows) {
    const key = `${groupOf(row)}:${row.certificationCode}`;
    const bucket = buckets.get(key) ?? [];
    bucket.push(row);
    buckets.set(key, bucket);
  }
  return buckets;
});
const members = (row: string, column: string) => cells.value.get(`${row}:${column}`) ?? [];
const summary = (rows: MatrixRow[]) => [...new Set(rows.map(row => row.status))].map(status => `${t(`huvela.learning.compliance_view.${status}`)}: ${n(rows.filter(row => row.status === status).length)}`).join(' · ');
const grid = computed(() => groups.value.flatMap(({ key: row }) => certifications.value.flatMap(({ key: column }) => {
  const entries = members(row, column);
  return entries.length ? [{ row, column, value: summary(entries) }] : [];
})));
const due = computed(() => props.rows.filter(row => !['met', 'exempt'].includes(row.status)));
</script>

<template>
  <div class="@container space-y-6">
    <div class="hidden @3xl:block">
      <HeatGrid
        :rows="groups"
        :columns="certifications"
        :cells="grid"
        :bins="{ thresholds: [] }"
        :caption="t('huvela.learning.nav.compliance')"
      >
        <template #popover="{ cell }">
          <ul class="space-y-2">
            <li
              v-for="row in members(cell.row, cell.column)"
              :key="row.relationshipId"
            >
              {{ row.name ?? '—' }} <CertificationBadge
                :status="row.status"
                :until="row.validUntil"
              />
            </li>
          </ul>
        </template>
      </HeatGrid>
    </div>
    <div class="space-y-3 @3xl:hidden">
      <details
        v-for="certification in certifications"
        :key="certification.key"
        class="rounded-md border border-default p-3"
      >
        <summary class="min-h-11 cursor-pointer">
          {{ certification.label }} · {{ summary(rows.filter((row) => row.certificationCode === certification.key)) }}
        </summary>
        <ul class="divide-y divide-default">
          <li
            v-for="row in rows.filter((entry) => entry.certificationCode === certification.key)"
            :key="row.relationshipId"
            class="py-2"
          >
            {{ row.name ?? '—' }} <CertificationBadge
              :status="row.status"
              :until="row.validUntil"
            />
          </li>
        </ul>
      </details>
    </div>
    <section>
      <h2>{{ t('huvela.learning.compliance_view.who_due') }}</h2>
      <p v-if="!due.length">
        {{ t('huvela.learning.screen.empty') }}
      </p>
      <ul class="divide-y divide-default">
        <li
          v-for="row in due"
          :key="`${row.relationshipId}:${row.certificationCode}`"
          class="flex flex-wrap items-center gap-3 py-3"
        >
          <span>{{ row.name ?? '—' }} · {{ title(row) }} · {{ format.date(row.due) }}</span>
          <CertificationBadge
            :status="row.status"
            :until="row.validUntil"
          />
        </li>
      </ul>
    </section>
  </div>
</template>
