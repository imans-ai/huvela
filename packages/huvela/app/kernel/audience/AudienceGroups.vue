<script setup lang="ts">
/**
 * The groups of an Audience draft, to include or to exclude: inside a group every criterion holds
 * for the same Employment Relationship ("and"); groups add up ("or"). Used by `AudiencePicker`.
 */
import { computed } from 'vue';
import { useI18n } from '#imports';
import { CRITERION_KINDS, type CriterionKind, type DraftCriterion, fixedValues, newCriterion, valueSource } from './builder';
import type { CriterionOptions, PickerOption } from './queries';

const props = defineProps<{
  options: CriterionOptions;
  /** `exclude` words the buttons for exclusions and starts no group by itself. */
  mode: 'include' | 'exclude';
  maxGroups?: number;
  maxCriteria?: number;
  removeEmptyGroups?: boolean;
}>();

const groups = defineModel<DraftCriterion[][]>({ required: true });
const { t } = useI18n();

const kindItems = computed(() => CRITERION_KINDS.map(kind => ({ value: kind, label: t(`huvela.audience.criteria.${kind}`) })));

function itemsOf(criterion: DraftCriterion): readonly PickerOption[] {
  const source = valueSource(criterion.kind);
  if (source === 'fixed') return fixedValues(criterion.kind).map(value => ({ value, label: t(`huvela.audience.values.${criterion.kind}.${value}`) }));
  if (source === 'codes' || source === 'none') return [];
  return props.options.items[source] ?? [];
}

function update(group: number, change: (criteria: DraftCriterion[]) => DraftCriterion[]): void {
  groups.value = groups.value.map((criteria, index) => (index === group ? change(criteria) : criteria));
}

function setCriterion(group: number, position: number, patch: Partial<DraftCriterion>): void {
  update(group, criteria => criteria.map((criterion, index) => (index === position ? { ...criterion, ...patch } : criterion)));
}

function setKind(group: number, position: number, kind: CriterionKind): void {
  update(group, criteria => criteria.map((criterion, index) => (index === position ? newCriterion(kind) : criterion)));
}

function removeCriterion(group: number, position: number): void {
  if (props.removeEmptyGroups && groups.value[group]?.length === 1) return removeGroup(group);
  update(group, criteria => criteria.filter((_, index) => index !== position));
}

function addCriterion(group: number): void {
  update(group, criteria => [...criteria, newCriterion()]);
}

function removeGroup(group: number): void {
  groups.value = groups.value.filter((_, index) => index !== group);
}

function addGroup(): void {
  groups.value = [...groups.value, [newCriterion()]];
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <template
      v-for="(group, g) in groups"
      :key="g"
    >
      <p
        v-if="g > 0"
        class="text-sm font-medium text-muted"
      >
        {{ t('huvela.audience.picker.or') }}
      </p>
      <div class="flex flex-col gap-3 rounded-md border border-default p-3">
        <div class="flex items-center justify-between gap-2">
          <p class="text-sm font-medium text-highlighted">
            {{ t('huvela.audience.picker.group', { number: g + 1 }) }}
          </p>
          <ImansIconButton
            icon="i-lucide-trash-2"
            :label="t('huvela.audience.picker.remove_group')"
            @click="removeGroup(g)"
          />
        </div>
        <p
          v-if="group.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.audience.picker.everyone') }}
        </p>
        <div
          v-for="(criterion, c) in group"
          :key="c"
          class="flex flex-col gap-2"
        >
          <p
            v-if="c > 0"
            class="text-xs text-muted"
          >
            {{ t('huvela.audience.picker.and') }}
          </p>
          <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-start">
            <USelect
              :model-value="criterion.kind"
              class="w-full @3xl:w-56"
              :items="kindItems"
              :aria-label="t('huvela.audience.picker.criterion')"
              @update:model-value="(value) => setKind(g, c, value as CriterionKind)"
            />
            <UInputTags
              v-if="valueSource(criterion.kind) === 'codes'"
              :model-value="criterion.values"
              class="w-full"
              :placeholder="t('huvela.audience.picker.codes')"
              :aria-label="t('huvela.audience.picker.values')"
              @update:model-value="(value) => setCriterion(g, c, { values: [...(value as string[])] })"
            />
            <USelectMenu
              v-else-if="valueSource(criterion.kind) !== 'none'"
              :model-value="criterion.values"
              class="w-full"
              multiple
              value-key="value"
              :items="[...itemsOf(criterion)]"
              :placeholder="t('huvela.audience.picker.choose')"
              :aria-label="t('huvela.audience.picker.values')"
              @update:model-value="(value) => setCriterion(g, c, { values: [...(value as string[])] })"
            />
            <ImansIconButton
              icon="i-lucide-x"
              :label="t('huvela.audience.picker.remove_criterion')"
              @click="removeCriterion(g, c)"
            />
          </div>
          <USwitch
            v-if="criterion.kind === 'unit'"
            :model-value="criterion.descendants"
            :label="t('huvela.audience.picker.descendants')"
            @update:model-value="(value) => setCriterion(g, c, { descendants: Boolean(value) })"
          />
        </div>
        <UButton
          class="self-start"
          variant="outline"
          color="neutral"
          icon="i-lucide-plus"
          :label="t('huvela.audience.picker.add_criterion')"
          :disabled="maxCriteria !== undefined && group.length >= maxCriteria"
          @click="addCriterion(g)"
        />
      </div>
    </template>
    <UButton
      class="self-start"
      variant="outline"
      color="neutral"
      icon="i-lucide-plus"
      :label="mode === 'include' ? t('huvela.audience.picker.add_group') : t('huvela.audience.picker.add_exclusion_group')"
      :disabled="maxGroups !== undefined && groups.length >= maxGroups"
      @click="addGroup"
    />
  </div>
</template>
