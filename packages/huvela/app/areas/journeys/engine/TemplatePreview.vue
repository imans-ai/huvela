<script setup lang="ts">
/**
 * The editor's preview "for this relationship and date": it calls the real resolver on the
 * template's saved draft (else its version in force) and shows what a Journey would get, the Pack
 * Block's items first, each included, left out or unresolved with the reason, and whether the
 * template would have been selected for that person at all.
 */
import { ref } from 'vue';
import { PersonPicker } from '../../people';
import { useTimeFormat } from '../../../kernel/time';
import { useResolution } from './queries';

const props = defineProps<{ templateId: string | null }>();

const { t } = useI18n();
const format = useTimeFormat();
const preview = useResolution();
const personId = ref<string | null>(null);
const relationshipId = ref<string | null>(null);
const date = ref(new Date().toISOString().slice(0, 10));

async function run(): Promise<void> {
  if (!props.templateId || !relationshipId.value || !date.value) return;
  await preview.run({ templateId: props.templateId, relationshipId: relationshipId.value, date: date.value });
}

defineExpose({ run });

const titleOf = (item: { title: string; titleKey?: string | null }) => (item.titleKey ? t(item.titleKey) : item.title);
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-md border border-default p-4"
    :aria-label="t('huvela.journeys.engine.preview.title')"
  >
    <ImansSectionHeader
      :title="t('huvela.journeys.engine.preview.title')"
      :description="t('huvela.journeys.engine.preview.intro')"
      :level="3"
    />
    <p
      v-if="!templateId"
      class="text-sm text-muted"
    >
      {{ t('huvela.journeys.engine.preview.save_first') }}
    </p>
    <template v-else>
      <PersonPicker
        v-model="personId"
        :label="t('huvela.journeys.engine.preview.person')"
        @select="(item) => relationshipId = item?.relationshipId ?? null"
      />
      <UFormField :label="t('huvela.journeys.engine.preview.date')">
        <UInput
          v-model="date"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UButton
        :label="t('huvela.journeys.engine.preview.run')"
        icon="i-lucide-scan-eye"
        color="neutral"
        variant="outline"
        :loading="preview.pending.value"
        :disabled="!relationshipId || !date"
        @click="run"
      />
      <ImansFormError :message="preview.message.value" />
      <div
        v-if="preview.data.value"
        class="flex flex-col gap-3"
      >
        <p class="text-sm text-muted">
          {{ t('huvela.journeys.engine.preview.on', { date: format.date(preview.data.value.on) }) }}
        </p>
        <ul
          role="list"
          class="flex flex-col gap-1 text-sm"
        >
          <li
            v-for="entry in preview.data.value.explanations.templates"
            :key="entry.templateId"
          >
            <span class="text-highlighted">{{ entry.name }}</span>
            · {{ t(`huvela.journeys.engine.preview.template_outcomes.${entry.outcome}`) }}
          </li>
        </ul>
        <ul
          role="list"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="entry in preview.data.value.explanations.items"
            :key="entry.key"
            class="flex flex-col gap-1 py-2"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span :class="entry.outcome === 'excluded' ? 'text-muted line-through' : 'font-medium text-highlighted'">{{ titleOf(entry) }}</span>
              <UBadge
                :label="t(`huvela.journeys.engine.outcomes.${entry.outcome}`)"
                :icon="entry.outcome === 'included' ? 'i-lucide-check' : entry.outcome === 'excluded' ? 'i-lucide-minus' : 'i-lucide-circle-help'"
                :color="entry.outcome === 'included' ? 'success' : entry.outcome === 'excluded' ? 'neutral' : 'warning'"
                variant="subtle"
              />
              <UBadge
                v-if="entry.origin === 'pack'"
                :label="t('huvela.journeys.engine.origins.pack')"
                color="info"
                variant="outline"
              />
            </div>
            <span
              v-if="entry.reasons.length > 1"
              class="text-sm text-muted"
            >
              {{ entry.reasons.filter((reason) => reason !== 'template' && reason !== 'pack_block').map((reason) => t(`huvela.journeys.engine.reasons.${reason}`)).join(' · ') }}
              <template v-if="entry.predicates.length > 0">
                ({{ entry.predicates.map((kind) => t(`huvela.journeys.engine.predicates.${kind}`)).join(', ') }})
              </template>
            </span>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>
