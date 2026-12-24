<script setup lang="ts">
/**
 * Publishing a roster: the check of the saved draft, whose findings the grid shows as badges
 * (`findings` event), and the publish slideover with the diff against the version in force, the
 * findings (`late_roster_change` among them, inside the notice window), the reason a hard block
 * that may be overridden needs, and the write. Rendered only for a viewer who publishes.
 */
import { computed, ref, watch } from 'vue';
import { type DiffGroup, DiffPane } from '../../../kernel/visual';
import { useFindingText } from './copy';
import { cellCode, diffMembers } from './grid';
import { usePublicationPreview, usePublishRoster } from './queries';
import type { RosterCell, RosterFinding, RosterView } from './types';

const props = defineProps<{
  view: RosterView;
  /** The page holds unsaved painting: save before publishing. */
  dirty: boolean;
}>();
const emit = defineEmits<{ findings: [RosterFinding[]]; published: [number] }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.rosters';
const open = ref(false);
const reason = ref('');
const formId = 'huvela-roster-publish';

const preview = usePublicationPreview(() => props.view.id, () => props.view.version);
const publish = usePublishRoster(() => props.view.id);

watch(() => preview.data, (data) => {
  emit('findings', data?.findings ?? []);
}, { immediate: true });

watch(open, (opened) => {
  if (opened) reason.value = '';
});

const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }));
const dayLabel = (date: string) => dayFormat.value.format(new Date(`${date}T00:00:00Z`));
const words = computed(() => ({ rest: t(`${KEY}.kinds.rest`), standby: t(`${KEY}.kinds.standby`), work: t(`${KEY}.kinds.work`) }));
const text = (cell: RosterCell | null) => cellCode(cell, props.view.templates, words.value);
const nameOf = (relationshipId: string | null) => props.view.rows.find(row => row.relationshipId === relationshipId)?.name ?? t(`${KEY}.grid.unnamed`);

const groups = computed<DiffGroup[]>(() => diffMembers(props.view.rows, preview.data?.changes ?? [], text).map(member => ({
  key: member.relationshipId,
  label: member.name ?? t(`${KEY}.grid.unnamed`),
  rows: member.lines.map(line => ({
    label: line.late ? `${dayLabel(line.date)} · ${t(`${KEY}.publish.late`)}` : dayLabel(line.date),
    before: line.before,
    after: line.after,
    changed: true,
  })),
})));

const counts = computed(() => {
  const findings = preview.data?.findings ?? [];
  return { block: findings.filter(item => item.severity === 'block').length, warn: findings.filter(item => item.severity === 'warn').length };
});

const lateCount = computed(() => (preview.data?.changes ?? []).filter(change => change.late).length);
const findingText = useFindingText();
const findingWhere = (finding: RosterFinding) => [finding.relationshipId ? nameOf(finding.relationshipId) : null, finding.date ? dayLabel(finding.date) : null].filter(Boolean).join(' · ');
const SEVERITY_ICON = { block: 'i-lucide-octagon-x', warn: 'i-lucide-triangle-alert', info: 'i-lucide-info' } as const;
const SEVERITY_TEXT = { block: 'text-error', warn: 'text-warning', info: 'text-info' } as const;

const canSubmit = computed(() => {
  const data = preview.data;
  if (!data || data.blocked || data.changes.length === 0) return false;
  return !data.needsOverride || reason.value.trim().length > 0;
});

const formError = ref('');

async function onSubmit() {
  formError.value = '';
  if (!canSubmit.value) return;
  const done = await publish.run({ overrideReason: preview.data?.needsOverride ? reason.value.trim() : null }, { expectedVersion: props.view.version });
  if (!done) {
    formError.value = publish.message ?? '';
    return;
  }
  open.value = false;
  emit('published', done.number);
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <UBadge
      v-if="counts.block > 0"
      color="error"
      variant="subtle"
      icon="i-lucide-octagon-x"
    >
      {{ t(`${KEY}.publish.blocks`, { count: counts.block }, counts.block) }}
    </UBadge>
    <UBadge
      v-if="counts.warn > 0"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
    >
      {{ t(`${KEY}.publish.warnings`, { count: counts.warn }, counts.warn) }}
    </UBadge>
    <UButton
      icon="i-lucide-send"
      :disabled="dirty || !view.unpublished"
      @click="open = true"
    >
      {{ t(`${KEY}.publish.open`) }}
    </UButton>

    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${KEY}.publish.title`, { number: preview.data?.number ?? 1 })"
      :form-id="formId"
      :submit-label="t(`${KEY}.publish.submit`)"
      :loading="publish.pending"
    >
      <template #intro>
        {{ t(`${KEY}.publish.intro`) }}
      </template>
      <form
        :id="formId"
        class="flex flex-col gap-6"
        @submit.prevent="onSubmit"
      >
        <template v-if="preview.data">
          <UAlert
            v-if="preview.data.blocked"
            color="error"
            variant="subtle"
            icon="i-lucide-octagon-x"
            :title="t(`${KEY}.publish.blocked`)"
          />
          <UAlert
            v-else-if="lateCount > 0"
            color="warning"
            variant="subtle"
            icon="i-lucide-clock-alert"
            :title="t(`${KEY}.publish.late_title`, { count: lateCount }, lateCount)"
            :description="t(`${KEY}.publish.late_description`)"
          />
          <section class="flex flex-col gap-2">
            <h3 class="font-medium text-highlighted">
              {{ t(`${KEY}.publish.changes`, { count: preview.data.changes.length }, preview.data.changes.length) }}
            </h3>
            <p
              v-if="groups.length === 0"
              class="text-sm text-muted"
            >
              {{ t(`${KEY}.publish.no_changes`) }}
            </p>
            <DiffPane
              v-else
              :groups="groups"
              :before-label="t(`${KEY}.publish.before`)"
              :after-label="t(`${KEY}.publish.after`)"
            />
          </section>
          <section
            v-if="preview.data.findings.length > 0"
            class="flex flex-col gap-2"
          >
            <h3 class="font-medium text-highlighted">
              {{ t(`${KEY}.publish.findings`) }}
            </h3>
            <ul class="flex flex-col gap-2">
              <li
                v-for="(finding, index) in preview.data.findings"
                :key="index"
                class="flex items-start gap-2 text-sm"
              >
                <UIcon
                  :name="SEVERITY_ICON[finding.severity]"
                  :class="SEVERITY_TEXT[finding.severity]"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span class="flex flex-col">
                  <span class="text-default">
                    <span class="font-medium">{{ t(`${KEY}.severity.${finding.severity}`) }}:</span>
                    {{ findingText(finding) }}
                  </span>
                  <span class="text-muted">{{ findingWhere(finding) }}</span>
                </span>
              </li>
            </ul>
          </section>
          <UFormField
            v-if="preview.data.needsOverride"
            name="overrideReason"
            :label="t(`${KEY}.publish.override_reason`)"
            :description="t(`${KEY}.publish.override_help`)"
            required
          >
            <UTextarea
              v-model="reason"
              class="w-full"
              :rows="3"
              :maxlength="1000"
            />
          </UFormField>
        </template>
        <p
          v-else-if="preview.status === 'loading'"
          class="text-sm text-muted"
        >
          {{ t(`${KEY}.publish.checking`) }}
        </p>
        <ImansFormError :message="formError || (preview.status === 'error' || preview.status === 'no-access' ? preview.message ?? '' : '')" />
      </form>
    </ImansFormSlideover>
  </div>
</template>
