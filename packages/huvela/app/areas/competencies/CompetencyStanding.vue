<script setup lang="ts">
/**
 * One relationship's Competency Standing: per competency, the expected level beside the assessed
 * one as two bars on the competency's scale, the gap in words, where the expectation came from, and
 * when the assessment is from. A level on a scale that cannot be compared with the expected one is
 * shown without a gap. When the viewer may not read assessed levels, only the expected ones are
 * shown and a note says why. Each assessed level says its source: a released review result, or a
 * direct assessment by the line manager with its note and the person's response; with
 * `respondable`, the person may answer a direct assessment not yet answered.
 */
import { computed } from 'vue';
import ProfileSourceBadge from './ProfileSourceBadge.vue';
import { type Standing, type StandingEntry, levelPercent, localized } from './model';

const props = withDefaults(defineProps<{ standing: Standing; respondable?: boolean }>(), { respondable: false });
defineEmits<{ respond: [entry: StandingEntry] }>();
const { t, locale } = useI18n();

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

function gapText(gap: number | null, incomparable: boolean): string {
  if (incomparable) return t('huvela.competencies.standing.incomparable');
  if (gap === null) return '';
  if (gap === 0) return t('huvela.competencies.standing.gap_none');
  return gap > 0 ? t('huvela.competencies.standing.gap_above', gap) : t('huvela.competencies.standing.gap_below', -gap);
}

const rows = computed(() => [...props.standing.entries].sort((a, b) => localized(a.name, locale.value).localeCompare(localized(b.name, locale.value))));
</script>

<template>
  <div class="flex flex-col gap-4">
    <UAlert
      v-if="standing.assessedHidden"
      color="neutral"
      variant="subtle"
      icon="i-lucide-eye-off"
      :title="t('huvela.competencies.standing.hidden_title')"
      :description="t('huvela.competencies.standing.hidden_description')"
    />
    <ul class="flex flex-col divide-y divide-default">
      <li
        v-for="entry in rows"
        :key="entry.competencyId"
        class="flex flex-col gap-2 py-3"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium text-highlighted">{{ localized(entry.name, locale) }}</span>
          <ProfileSourceBadge
            v-if="entry.expected"
            :scope="entry.expected.source.scope"
          />
          <UBadge
            v-else
            :label="t('huvela.competencies.standing.not_expected')"
            color="neutral"
            variant="outline"
          />
        </div>
        <div class="grid grid-cols-1 gap-2 @3xl:grid-cols-2">
          <div
            v-if="entry.expected"
            class="flex flex-col gap-1"
          >
            <span class="text-xs text-muted">
              {{ t('huvela.competencies.standing.expected', { level: entry.expected.level, name: localized(entry.expected.levelName, locale) }) }}
            </span>
            <div class="h-2 w-full rounded-full bg-elevated">
              <div
                class="h-2 rounded-full bg-inverted/40"
                :style="{ width: `${levelPercent(entry.expected.level, entry.levelCount)}%` }"
              />
            </div>
          </div>
          <div
            v-if="entry.assessed"
            class="flex flex-col gap-1"
          >
            <span class="text-xs text-muted">
              {{ t('huvela.competencies.standing.assessed', { level: entry.assessed.level, name: localized(entry.assessed.levelName, locale), date: formatDate(entry.assessed.assessedOn) }) }}
            </span>
            <div class="h-2 w-full rounded-full bg-elevated">
              <div
                class="h-2 rounded-full bg-primary"
                :style="{ width: `${levelPercent(entry.assessed.level, entry.levelCount)}%` }"
              />
            </div>
          </div>
          <span
            v-else-if="!standing.assessedHidden"
            class="text-xs text-muted"
          >
            {{ t('huvela.competencies.standing.not_assessed') }}
          </span>
        </div>
        <span
          v-if="entry.assessed && (entry.gap !== null || entry.incomparable)"
          class="text-sm"
        >
          {{ gapText(entry.gap, entry.incomparable) }}
        </span>
        <div
          v-if="entry.assessed"
          class="flex flex-col gap-1 text-sm"
        >
          <span class="flex items-center gap-1 text-xs text-muted">
            <UIcon
              :name="entry.assessed.source.kind === 'direct' ? 'i-lucide-user-check' : 'i-lucide-clipboard-check'"
              class="size-4"
              aria-hidden="true"
            />
            {{ entry.assessed.source.kind === 'direct'
              ? t('huvela.competencies.standing.source_direct', { author: entry.assessed.author ?? t('huvela.competencies.standing.author_unknown') })
              : t('huvela.competencies.standing.source_review') }}
          </span>
          <p v-if="entry.assessed.note">
            {{ entry.assessed.note }}
          </p>
          <p
            v-if="entry.assessed.response"
            class="text-muted"
          >
            {{ t('huvela.competencies.standing.response', { response: entry.assessed.response }) }}
          </p>
          <UButton
            v-else-if="respondable && entry.assessed.source.kind === 'direct'"
            :label="t('huvela.competencies.response.action')"
            icon="i-lucide-message-square-reply"
            color="neutral"
            variant="outline"
            class="self-start"
            @click="$emit('respond', entry)"
          />
        </div>
      </li>
    </ul>
  </div>
</template>
