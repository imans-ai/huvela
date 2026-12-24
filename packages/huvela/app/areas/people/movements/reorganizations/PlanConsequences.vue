<script setup lang="ts">
/**
 * The consequences of a Reorganization plan, as the server computed them from its rows, in tabs
 * under the canvas: the people the plan moves and the people it would leave in a closing unit,
 * every manager change, who gains or loses access (Grants on closing units with the unit proposed
 * to re-point them to, which the administrator does in the access screens), and the open approvals
 * whose approver changes. A tab's count is printed beside its name. Hidden is a state: a part the
 * viewer may not read says so.
 */
import { computed, ref } from 'vue';
import type { ReorganizationView } from './types';

const props = defineProps<{
  view: ReorganizationView;
  unitName: (id: string | null) => string;
}>();

const TABS = ['people', 'managers', 'access', 'approvals'] as const;
type Tab = (typeof TABS)[number];

const { t } = useI18n();
const tab = ref<Tab>('people');
const prefix = 'huvela.people.movements_reorganizations';

const accessCount = computed(() => (props.view.accessDiff ? props.view.accessDiff.changes.length + props.view.accessDiff.closingUnitGrants.length : 0));
const items = computed(() => [
  { value: 'people', label: t(`${prefix}.planner.consequences.people`), badge: String(props.view.moves.length + props.view.peopleLeft.length) },
  { value: 'managers', label: t(`${prefix}.preview.managers`), badge: props.view.managerChanges === null ? '—' : String(props.view.managerChanges.length) },
  { value: 'access', label: t(`${prefix}.planner.consequences.access`), badge: props.view.accessDiff === null ? '—' : String(accessCount.value) },
  { value: 'approvals', label: t(`${prefix}.planner.consequences.approvals`), badge: String(props.view.reresolved.length) },
]);
const nobody = computed(() => t(`${prefix}.preview.nobody`));
const someone = computed(() => t(`${prefix}.preview.someone`));
/** The names the preview carries, by relationship. */
const names = computed(() => new Map([
  ...props.view.moves.map(move => [move.relationshipId, move.displayName] as const),
  ...props.view.peopleLeft.map(person => [person.relationshipId, person.displayName] as const),
  ...(props.view.managerChanges ?? []).map(change => [change.relationshipId, change.displayName] as const),
]));
const nameOf = (relationshipId: string): string => names.value.get(relationshipId) || someone.value;
/** People by name where the preview names them; the others counted. */
function peopleText(ids: readonly string[]): string {
  const known = ids.flatMap(id => (names.value.get(id) ? [names.value.get(id)!] : []));
  const others = ids.length - known.length;
  if (others === 0) return known.join(', ');
  if (known.length === 0) return t(`${prefix}.planner.consequences.people_count`, { count: others }, others);
  return `${known.join(', ')} ${t(`${prefix}.planner.consequences.and_more`, { count: others }, others)}`;
}
const setTab = (value: string | number) => {
  tab.value = TABS.find(item => item === value) ?? 'people';
};
</script>

<template>
  <section
    class="flex flex-col gap-3"
    :aria-label="t(`${prefix}.planner.consequences.title`)"
  >
    <h3 class="text-sm font-medium text-highlighted">
      {{ t(`${prefix}.planner.consequences.title`) }}
    </h3>
    <UTabs
      :model-value="tab"
      :items="items"
      :content="false"
      variant="link"
      class="w-full overflow-x-auto"
      @update:model-value="setTab"
    />

    <div
      v-if="tab === 'people'"
      class="flex flex-col gap-4"
    >
      <div
        v-if="view.peopleLeft.length > 0"
        class="flex flex-col gap-1"
      >
        <p class="flex items-center gap-2 text-sm font-medium text-error">
          <UIcon
            name="i-lucide-user-round-x"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          {{ t(`${prefix}.planner.consequences.left`, { count: view.peopleLeft.length }, view.peopleLeft.length) }}
        </p>
        <ul class="flex flex-col gap-1 text-sm">
          <li
            v-for="person in view.peopleLeft"
            :key="person.relationshipId"
          >
            {{ t(`${prefix}.planner.consequences.left_item`, { name: person.displayName, unit: unitName(person.unitId) }) }}
          </li>
        </ul>
      </div>
      <p
        v-else
        class="flex items-center gap-2 text-sm text-muted"
      >
        <UIcon
          name="i-lucide-user-round-check"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        {{ t(`${prefix}.planner.consequences.left_none`) }}
      </p>
      <div class="flex flex-col gap-1">
        <p class="text-sm font-medium text-highlighted">
          {{ t(`${prefix}.preview.moves`, { count: view.moves.length }, view.moves.length) }}
        </p>
        <ul class="flex flex-col gap-1 text-sm">
          <li
            v-for="move in view.moves"
            :key="move.relationshipId"
          >
            {{ t(`${prefix}.preview.move`, { name: move.displayName, from: unitName(move.fromUnitId), to: unitName(move.toUnitId) }) }}
          </li>
        </ul>
      </div>
    </div>

    <div v-else-if="tab === 'managers'">
      <p
        v-if="view.managerChanges === null"
        class="text-sm text-muted"
      >
        {{ t(`${prefix}.preview.managers_unavailable`) }}
      </p>
      <p
        v-else-if="view.managerChanges.length === 0"
        class="text-sm text-muted"
      >
        {{ t(`${prefix}.preview.managers_none`) }}
      </p>
      <ul
        v-else
        class="flex flex-col gap-1 text-sm"
      >
        <li
          v-for="change in view.managerChanges"
          :key="change.relationshipId"
        >
          {{ t(`${prefix}.preview.manager_change`, { name: change.displayName, before: change.before?.displayName ?? nobody, after: change.after?.displayName ?? nobody }) }}
        </li>
      </ul>
    </div>

    <div v-else-if="tab === 'access'">
      <p
        v-if="view.accessDiff === null"
        class="flex items-center gap-2 text-sm text-muted"
      >
        <UIcon
          name="i-lucide-eye-off"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        {{ t(`${prefix}.preview.access_hidden`) }}
      </p>
      <template v-else>
        <p
          v-if="accessCount === 0"
          class="text-sm text-muted"
        >
          {{ t(`${prefix}.preview.access_none`) }}
        </p>
        <ul class="flex flex-col gap-2 text-sm">
          <li
            v-for="change in view.accessDiff.changes"
            :key="change.grantId"
            class="flex flex-col gap-1"
          >
            <span class="font-medium text-highlighted">{{ change.userName ?? someone }}</span>
            <span
              v-if="change.gained.length > 0"
              class="flex items-start gap-1"
            >
              <UIcon
                name="i-lucide-user-plus"
                class="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              {{ t(`${prefix}.planner.consequences.gained`, { names: peopleText(change.gained) }) }}
            </span>
            <span
              v-if="change.lost.length > 0"
              class="flex items-start gap-1"
            >
              <UIcon
                name="i-lucide-user-minus"
                class="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              {{ t(`${prefix}.planner.consequences.lost`, { names: peopleText(change.lost) }) }}
            </span>
          </li>
          <li
            v-for="grant in view.accessDiff.closingUnitGrants"
            :key="`closing-${grant.grantId}`"
            class="flex items-start gap-1 text-warning"
          >
            <UIcon
              name="i-lucide-triangle-alert"
              class="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            {{ t(`${prefix}.preview.access_closing`, { user: grant.userName ?? someone, units: grant.closingUnitIds.map((id) => unitName(id)).join(', '), proposal: unitName(grant.proposedUnitId) }) }}
          </li>
        </ul>
      </template>
    </div>

    <div
      v-else
      class="flex flex-col gap-1"
    >
      <p
        v-if="view.reresolved.length === 0"
        class="text-sm text-muted"
      >
        {{ t(`${prefix}.planner.consequences.approvals_none`) }}
      </p>
      <template v-else>
        <p class="text-sm text-muted">
          {{ t(`${prefix}.preview.reresolved`, { count: view.reresolved.length }, view.reresolved.length) }}
        </p>
        <ul class="flex flex-col gap-1 text-sm">
          <li
            v-for="id in view.reresolved"
            :key="id"
          >
            {{ nameOf(id) }}
          </li>
        </ul>
      </template>
    </div>
  </section>
</template>
