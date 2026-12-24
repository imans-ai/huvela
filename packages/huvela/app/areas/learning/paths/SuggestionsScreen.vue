<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

type Reason = { kind: 'gap'; name: Record<string, string> } | { kind: 'interest' | 'job' | 'level' };
type Suggestion = { id: string; title: string; kind: 'item' | 'path'; reasons: Reason[] };
const { t, locale } = useI18n();
const k = 'huvela.learningPaths';
const query = useHuvelaQuery<Suggestion[]>('/api/huvela/ui/learning/suggestions', { isEmpty: rows => rows.length === 0 });
const text = (reason: Reason) => reason.kind === 'gap'
  ? t(`${k}.reason.gap`, { name: reason.name[locale.value] ?? reason.name.en ?? Object.values(reason.name)[0] ?? '' })
  : t(`${k}.reason.${reason.kind}`);
</script>

<template>
  <div class="space-y-4">
    <p>{{ t(`${k}.suggestionsDescription`) }}</p>
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-lightbulb', title: t(`${k}.noSuggestions`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="suggestion in data"
            :key="`${suggestion.kind}:${suggestion.id}`"
            class="min-h-16 space-y-2 py-3"
          >
            <ImansSectionHeader :title="suggestion.title" />
            <UBadge variant="subtle">
              {{ t(`${k}.${suggestion.kind}`) }}
            </UBadge>
            <ul class="space-y-1 text-muted">
              <li
                v-for="(reason, index) in suggestion.reasons"
                :key="index"
              >
                {{ text(reason) }}
              </li>
            </ul>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </div>
</template>
