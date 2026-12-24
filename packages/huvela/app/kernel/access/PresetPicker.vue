<script setup lang="ts">
/**
 * The default profiles offered as starting points: on create, a band above Basics with a button; on
 * edit (`compact`), an outline button for the Capabilities section's heading. Either opens a
 * slideover listing the presets with a search; choosing one emits `apply`, and the editor fills
 * capabilities and Data Classes only, asking first when that replaces picks made by hand.
 */
import { computed, ref } from 'vue';
import type { ProfilePreset } from './catalogue';

const props = withDefaults(defineProps<{
  presets: readonly ProfilePreset[];
  compact?: boolean;
  disabled?: boolean;
}>(), { compact: false, disabled: false });

const emit = defineEmits<{ apply: [preset: ProfilePreset] }>();

const { t, te } = useI18n();
const open = ref(false);
const search = ref('');

const descriptionOf = (preset: ProfilePreset) => (te(`${preset.labelKey}_description`) ? t(`${preset.labelKey}_description`) : '');
const filtered = computed(() => {
  const term = search.value.trim().toLocaleLowerCase();
  if (term === '') return props.presets;
  return props.presets.filter(preset => `${t(preset.labelKey)} ${descriptionOf(preset)}`.toLocaleLowerCase().includes(term));
});

function choose(preset: ProfilePreset): void {
  open.value = false;
  emit('apply', preset);
}
</script>

<template>
  <section
    v-if="presets.length > 0"
    :aria-label="compact ? undefined : t('huvela.access.presets.title')"
  >
    <UButton
      v-if="compact"
      :label="t('huvela.access.presets.browse')"
      icon="i-lucide-layout-grid"
      color="neutral"
      variant="outline"
      :disabled="disabled"
      @click="open = true"
    />
    <div
      v-else
      class="flex flex-col gap-3 rounded-lg border border-default bg-elevated/50 p-4 @3xl:flex-row @3xl:items-center @3xl:justify-between"
    >
      <div class="flex min-w-0 items-start gap-3">
        <UIcon
          name="i-lucide-sparkles"
          class="mt-0.5 size-5 shrink-0 text-primary"
        />
        <div class="flex min-w-0 flex-col gap-0.5">
          <h2 class="text-sm font-medium text-highlighted">
            {{ t('huvela.access.presets.title') }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('huvela.access.presets.description') }}
          </p>
        </div>
      </div>
      <UButton
        :label="t('huvela.access.presets.browse')"
        icon="i-lucide-layout-grid"
        class="shrink-0 justify-center"
        :disabled="disabled"
        @click="open = true"
      />
    </div>
    <USlideover
      v-model:open="open"
      :title="t('huvela.access.presets.slideover_title')"
      :description="t('huvela.access.presets.slideover_description')"
    >
      <template #body>
        <div class="flex flex-col gap-4">
          <UInput
            v-model="search"
            icon="i-lucide-search"
            autocomplete="off"
            class="w-full"
            :placeholder="t('huvela.access.presets.search')"
            :aria-label="t('huvela.access.presets.search')"
          />
          <ImansNoResults
            v-if="filtered.length === 0"
            :action-label="t('huvela.access.picker.clear_search')"
            @clear-filters="search = ''"
          />
          <ul
            v-else
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="preset in filtered"
              :key="preset.id"
            >
              <button
                type="button"
                class="flex w-full items-start gap-3 rounded-md px-2 py-3 text-start hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary motion-safe:transition-colors"
                :aria-label="t('huvela.access.presets.apply', { name: t(preset.labelKey) })"
                @click="choose(preset)"
              >
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="text-sm font-medium text-highlighted">{{ t(preset.labelKey) }}</span>
                  <span
                    v-if="descriptionOf(preset)"
                    class="text-sm text-muted"
                  >{{ descriptionOf(preset) }}</span>
                  <span class="text-xs tabular-nums text-dimmed">
                    {{ t('huvela.access.profiles.capability_count', preset.capabilities.length) }}
                    · {{ t('huvela.access.profiles.class_count', preset.dataClasses.length) }}
                  </span>
                </span>
                <UIcon
                  name="i-lucide-chevron-right"
                  class="mt-0.5 size-4 shrink-0 text-dimmed"
                />
              </button>
            </li>
          </ul>
        </div>
      </template>
    </USlideover>
  </section>
</template>
