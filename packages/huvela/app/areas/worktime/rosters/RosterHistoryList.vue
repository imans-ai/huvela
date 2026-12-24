<script setup lang="ts">
/**
 * The Roster Versions of a roster, newest first: when each was published, how many dates it
 * changed (and how many inside the notice window), its findings and the reason that overrode a
 * hard block. Versions are immutable; only the members the viewer plans are listed.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useFindingText } from './copy';
import { useRosterVersions } from './queries';
import type { RosterFinding, RosterMemberRow } from './types';

const props = defineProps<{ rosterId: string; rows: RosterMemberRow[] }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.rosters';
const versions = useRosterVersions(() => props.rosterId);

const when = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }));
const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', timeZone: 'UTC' }));
const nameOf = (id: string | null) => props.rows.find(row => row.relationshipId === id)?.name ?? t(`${KEY}.grid.unnamed`);
const findingText = useFindingText();
const where = (finding: RosterFinding) => [finding.relationshipId ? nameOf(finding.relationshipId) : null, finding.date ? dayFormat.value.format(new Date(`${finding.date}T00:00:00Z`)) : null].filter(Boolean).join(' · ');
const empty = computed(() => ({ icon: 'i-lucide-history', title: t(`${KEY}.history.empty_title`), description: t(`${KEY}.history.empty_description`) }));
</script>

<template>
  <HuvelaRegion
    :query="versions"
    :empty="empty"
  >
    <template #default="{ data }">
      <ol class="flex flex-col gap-4">
        <li
          v-for="version in data"
          :key="version.id"
          class="flex flex-col gap-2 rounded-md border border-default p-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-medium text-highlighted">{{ t(`${KEY}.history.version`, { number: version.number }) }}</span>
            <span class="text-sm text-muted">{{ when.format(new Date(version.publishedAt)) }}</span>
          </div>
          <p class="text-sm text-default">
            {{ t(`${KEY}.history.changes`, { count: version.changes.length }, version.changes.length) }}
            <template v-if="version.changes.some(change => change.late)">
              · {{ t(`${KEY}.history.late`, { count: version.changes.filter(change => change.late).length }, version.changes.filter(change => change.late).length) }}
            </template>
          </p>
          <p
            v-if="version.overrideReason"
            class="text-sm text-default"
          >
            <span class="font-medium">{{ t(`${KEY}.history.override`) }}:</span> {{ version.overrideReason }}
          </p>
          <ul
            v-if="version.findings.length > 0"
            class="flex flex-col gap-1 text-sm"
          >
            <li
              v-for="(finding, index) in version.findings"
              :key="index"
              class="flex flex-col"
            >
              <span class="text-default"><span class="font-medium">{{ t(`${KEY}.severity.${finding.severity}`) }}:</span> {{ findingText(finding) }}</span>
              <span class="text-muted">{{ where(finding) }}</span>
            </li>
          </ul>
        </li>
      </ol>
    </template>
  </HuvelaRegion>
</template>
