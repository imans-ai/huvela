<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * A person as a box of the org chart's people view: name, Job and unit, how many people report to
 * them and the kind badge, by how near the viewer is. A person a Visibility Restriction hides is a
 * dashed box that says only that the profile is restricted: the same size, no name, no Job.
 */
import type { GraphZoom } from '../../../kernel/visual';
import type { ReportNode } from './types';

defineProps<{
  node: ReportNode;
  zoom: GraphZoom;
}>();

const { t } = useI18n();
</script>

<template>
  <div
    v-if="node.slot.kind === 'person'"
    class="flex size-full items-center gap-2 rounded-md border border-default bg-default px-3 py-2"
  >
    <PersonAvatar
      v-if="zoom !== 'far'"
      :person-id="node.slot.personId"
      :name="node.slot.name"
      size="sm"
      aria-hidden="true"
    />
    <span class="flex min-w-0 flex-col gap-0.5">
      <span
        class="truncate font-heading font-medium text-highlighted"
        :class="zoom === 'far' ? 'text-lg' : 'text-sm'"
      >
        {{ node.slot.name }}
      </span>
      <template v-if="zoom !== 'far'">
        <span
          v-if="node.slot.jobTitle"
          class="truncate text-xs text-muted"
        >
          {{ node.slot.jobTitle }}
        </span>
        <span
          v-if="node.unitName"
          class="truncate text-xs text-muted"
        >
          {{ node.unitName }}
        </span>
      </template>
      <span
        v-if="zoom === 'near'"
        class="truncate text-xs text-muted"
      >
        {{ [node.slot.badge ? t(`huvela.people.directory.kinds.${node.slot.badge}`) : null, node.childCount > 0 ? t('huvela.people.directory.chart.reports_count', { count: node.childCount }, node.childCount) : null].filter(Boolean).join(' · ') }}
      </span>
    </span>
  </div>
  <div
    v-else
    class="flex size-full items-center gap-2 rounded-md border border-dashed border-default bg-muted px-3 py-2 text-muted"
    :title="t('huvela.people.directory.chart.restricted_reason')"
  >
    <span
      class="flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed border-default"
      aria-hidden="true"
    >
      <UIcon
        name="i-lucide-lock"
        class="size-4"
      />
    </span>
    <span class="flex min-w-0 flex-col gap-0.5">
      <span class="truncate text-sm">{{ t('huvela.people.directory.restricted.name') }}</span>
      <span
        v-if="zoom === 'near'"
        class="truncate text-xs"
      >
        {{ t('huvela.people.directory.chart.restricted_reason') }}
      </span>
    </span>
  </div>
</template>
