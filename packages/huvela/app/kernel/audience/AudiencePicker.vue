<script setup lang="ts">
/**
 * The Audience criteria builder with its live preview: the author edits groups of criteria ("and"
 * inside a group, "or" between groups), names Persons to add, and excludes groups or Persons, which
 * win; the preview beside it shows how many people the draft addresses, one breakdown whose cells
 * under five read "fewer than 5", and names only inside the author's access. A saved Named Audience
 * can be the starting point. The draft is the model; the consumer turns it into a definition with
 * `definitionOf` and defines the version in its own command.
 *
 * An Audience addresses people: it grants nothing, and the copy says so.
 *
 * @example
 * <AudiencePicker v-model="draft" />
 */
import { computed, ref } from 'vue';
import { useI18n } from '#imports';
import AudienceGroups from './AudienceGroups.vue';
import AudiencePersons from './AudiencePersons.vue';
import {
  type AudienceDraft, PREVIEW_DIMENSIONS, type PreviewDimension, definitionOf, draftAddressesAnyone, draftOf, previewRows,
} from './builder';
import { useAudiencePreview, useCriterionOptions, useNamedAudiences, useReadAudience } from './queries';

const props = withDefaults(defineProps<{
  /** The date the preview reads (default today on the server). */
  on?: string | null;
}>(), {
  on: null,
});

const draft = defineModel<AudienceDraft>({ required: true });
const { t, locale } = useI18n();

const options = useCriterionOptions();
const named = useNamedAudiences();
const readAudience = useReadAudience();

/** A select item cannot carry an empty value, so "no breakdown" has a value of its own. */
const TOTAL_ONLY = 'total';
type Breakdown = PreviewDimension | typeof TOTAL_ONLY;
const by = ref<Breakdown>(TOTAL_ONLY);
const byItems = computed<{ value: Breakdown; label: string }[]>(() => [
  { value: TOTAL_ONLY, label: t('huvela.audience.preview.by_none') },
  ...PREVIEW_DIMENSIONS.map(dimension => ({ value: dimension, label: t(`huvela.audience.preview.by.${dimension}`) })),
]);

const definition = computed(() => (draftAddressesAnyone(draft.value) ? definitionOf(draft.value) : null));
const preview = useAudiencePreview(definition, { by: () => (by.value === TOTAL_ONLY ? null : by.value), on: () => props.on });
const rows = computed(() => (preview.preview
  ? previewRows(preview.preview, { labels: options.value.labels, unknownLabel: t('huvela.audience.preview.unknown'), locale: locale.value })
  : []));

const namedItems = computed(() => (named.data ?? []).map(item => ({ value: item.latestVersion, label: item.name })));
const startingFrom = ref<string | undefined>(undefined);
const startFailed = ref(false);

async function startFrom(version: string | undefined): Promise<void> {
  startingFrom.value = version;
  startFailed.value = false;
  if (!version) return;
  try {
    draft.value = draftOf(await readAudience(version));
  }
  catch {
    startFailed.value = true;
  }
}

const groups = computed({
  get: () => draft.value.groups,
  set: (value) => {
    draft.value = { ...draft.value, groups: value };
  },
});
const persons = computed({
  get: () => draft.value.persons,
  set: (value) => {
    draft.value = { ...draft.value, persons: value };
  },
});
const exclusionGroups = computed({
  get: () => draft.value.exclusions.groups,
  set: (value) => {
    draft.value = { ...draft.value, exclusions: { ...draft.value.exclusions, groups: value } };
  },
});
const excludedPersons = computed({
  get: () => draft.value.exclusions.persons,
  set: (value) => {
    draft.value = { ...draft.value, exclusions: { ...draft.value.exclusions, persons: value } };
  },
});
</script>

<template>
  <div class="grid grid-cols-1 gap-6 @3xl:grid-cols-3">
    <div class="flex flex-col gap-6 @3xl:col-span-2">
      <p class="text-sm text-muted">
        {{ t('huvela.audience.picker.addresses_only') }}
      </p>
      <UFormField
        v-if="namedItems.length > 0"
        name="startFrom"
        :label="t('huvela.audience.picker.start_from')"
        :error="startFailed ? t('huvela.audience.picker.start_failed') : undefined"
      >
        <USelect
          :model-value="startingFrom"
          class="w-full"
          :items="namedItems"
          :placeholder="t('huvela.audience.picker.start_from_placeholder')"
          @update:model-value="(value) => startFrom(value as string | undefined)"
        />
      </UFormField>
      <section class="flex flex-col gap-3">
        <ImansSectionHeader
          :title="t('huvela.audience.picker.include')"
          :description="t('huvela.audience.picker.include_help')"
          :level="3"
        />
        <AudienceGroups
          v-model="groups"
          :options="options"
          mode="include"
        />
        <AudiencePersons
          v-model="persons"
          :label="t('huvela.audience.picker.listed')"
          :description="t('huvela.audience.picker.listed_help')"
        />
      </section>
      <section class="flex flex-col gap-3">
        <ImansSectionHeader
          :title="t('huvela.audience.picker.exclude')"
          :description="t('huvela.audience.picker.exclude_help')"
          :level="3"
        />
        <AudienceGroups
          v-model="exclusionGroups"
          :options="options"
          mode="exclude"
        />
        <AudiencePersons
          v-model="excludedPersons"
          :label="t('huvela.audience.picker.excluded')"
          :description="t('huvela.audience.picker.excluded_help')"
        />
      </section>
    </div>
    <aside
      class="flex flex-col gap-3 self-start rounded-md border border-default p-4"
      aria-live="polite"
    >
      <ImansSectionHeader
        :title="t('huvela.audience.preview.title')"
        :level="3"
      />
      <p
        v-if="!definition"
        class="text-sm text-muted"
      >
        {{ t('huvela.audience.preview.nobody_yet') }}
      </p>
      <template v-else-if="preview.preview">
        <p class="font-heading text-highlighted">
          {{ t('huvela.audience.preview.total', { count: preview.preview.total }, preview.preview.total) }}
        </p>
        <UFormField
          name="by"
          :label="t('huvela.audience.preview.breakdown')"
        >
          <USelect
            v-model="by"
            class="w-full"
            :items="byItems"
          />
        </UFormField>
        <ul
          v-if="rows.length > 0"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="row in rows"
            :key="row.key"
            class="flex items-center justify-between gap-2 py-2 text-sm"
          >
            <span class="min-w-0 truncate text-default">{{ row.label }}</span>
            <span
              class="shrink-0"
              :class="row.count === null ? 'text-muted' : 'text-highlighted'"
            >
              {{ row.count ?? (row.hidden === 'fewer_than_minimum'
                ? t('huvela.audience.preview.fewer_than', { minimum: preview.preview.minimum })
                : t('huvela.audience.preview.hidden')) }}
            </span>
          </li>
        </ul>
        <div
          v-if="preview.preview.names.length > 0"
          class="flex flex-col gap-1"
        >
          <p class="text-sm font-medium text-highlighted">
            {{ t('huvela.audience.preview.names') }}
          </p>
          <ul class="flex flex-col gap-0.5 text-sm text-default">
            <li
              v-for="person in preview.preview.names"
              :key="person.personId"
            >
              {{ person.name }}
            </li>
          </ul>
          <p
            v-if="preview.preview.moreNames > 0"
            class="text-xs text-muted"
          >
            {{ t('huvela.audience.preview.more_names', { count: preview.preview.moreNames }, preview.preview.moreNames) }}
          </p>
        </div>
        <p
          v-if="preview.preview.outsideCover > 0"
          class="text-xs text-muted"
        >
          {{ t('huvela.audience.preview.outside_cover', { count: preview.preview.outsideCover }, preview.preview.outsideCover) }}
        </p>
      </template>
      <p
        v-else-if="preview.message"
        class="text-sm text-error"
      >
        {{ preview.message }}
      </p>
      <USkeleton
        v-else
        class="h-16 w-full"
      />
    </aside>
  </div>
</template>
