<script setup lang="ts">
/**
 * Routing in the Services settings: the routing gaps first (each rule, or default Desk, whose Desk
 * has nobody covering the people it receives: fix it with a Grant, a member or another rule;
 * nothing widens by itself), then each Desk Service with its default Desk and its ordered rules. A
 * Service's rules are edited in a slideover: one condition per rule (an Establishment, a Legal
 * Entity or a country) and the Desk it sends to, moved with up and down buttons, since the first
 * rule that holds wins. A table from `@3xl`, one block per Service below it.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { deskServiceName } from '../requests/labels';
import { RULE_KINDS, type RuleState, moved, rulesInputOf, stateOf } from './routing';
import { useRoutingGaps, useServiceRouting, useSetRouting } from './worklist-queries';
import type { RoutingCondition, ServiceRoutingView } from './worklist-types';

const { t, locale } = useI18n();
const toast = useToast();
const KEY = 'huvela.services.worklist.routing';
const gaps = useRoutingGaps();
const routing = useServiceRouting();
const editing = ref<ServiceRoutingView | null>(null);
const open = ref(false);
const rules = ref<RuleState[]>([]);
const failure = ref<string | null>(null);
const save = useSetRouting(() => editing.value?.serviceKey ?? '');
const formId = 'huvela-services-routing-form';

const places = computed(() => routing.data?.places);
const deskName = (key: string | null) => places.value?.desks.find(desk => desk.key === key)?.name ?? '—';
const kindItems = computed(() => RULE_KINDS.map(value => ({ value, label: t(`${KEY}.kinds.${value}`) })));
const deskItems = computed(() => (places.value?.desks ?? []).map(desk => ({ value: desk.key, label: desk.name })));
const establishmentItems = computed(() => (places.value?.establishments ?? []).map(item => ({ value: item.id, label: item.name })));
const entityItems = computed(() => (places.value?.legalEntities ?? []).map(item => ({ value: item.id, label: item.name })));
const columns = computed(() => [
  { accessorKey: 'service', header: t(`${KEY}.columns.service`) },
  { accessorKey: 'defaultDesk', header: t(`${KEY}.columns.default_desk`) },
  { accessorKey: 'rules', header: t(`${KEY}.columns.rules`) },
]);

/** A rule in words: "Escritório Lisboa → RH Lisboa". */
function describe(when: RoutingCondition): string {
  const parts: string[] = [];
  if (when.establishmentId) parts.push(places.value?.establishments.find(item => item.id === when.establishmentId)?.name ?? t(`${KEY}.unknown_place`));
  if (when.legalEntityId) parts.push(places.value?.legalEntities.find(item => item.id === when.legalEntityId)?.name ?? t(`${KEY}.unknown_place`));
  if (when.country) parts.push(when.country);
  return parts.join(' · ');
}

function edit(service: ServiceRoutingView) {
  editing.value = service;
  open.value = true;
}

watch(open, (opened) => {
  if (!opened || !editing.value) return;
  rules.value = editing.value.rules.map(stateOf);
  failure.value = null;
});

function addRule() {
  rules.value = [...rules.value, { kind: 'establishment', value: '', desk: editing.value?.defaultDesk ?? '', when: null }];
}

/** An edited condition replaces the stored ones; a new kind starts with no value. */
function forget(rule: RuleState, kindChanged: boolean) {
  rule.when = null;
  if (kindChanged) rule.value = '';
}

async function onSubmit() {
  const service = editing.value;
  if (!service) return;
  failure.value = null;
  const saved = await save.run({ rules: rulesInputOf(rules.value) }, { expectedVersion: service.version });
  if (!saved) {
    failure.value = save.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: t(`${KEY}.saved`), color: 'success', icon: 'i-lucide-check' });
  await Promise.all([routing.refresh(), gaps.refresh()]);
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <section
      class="flex flex-col gap-3"
      :aria-label="t(`${KEY}.gaps_title`)"
    >
      <ImansSectionHeader
        :title="t(`${KEY}.gaps_title`)"
        :description="t(`${KEY}.gaps_description`)"
      />
      <HuvelaRegion
        :query="gaps"
        :empty="{ icon: 'i-lucide-route', title: t(`${KEY}.no_gaps.title`), description: t(`${KEY}.no_gaps.description`) }"
      >
        <template #default="{ data }">
          <ul
            role="list"
            class="flex flex-col divide-y divide-default rounded-md border border-default"
          >
            <li
              v-for="(gap, index) in data.items"
              :key="index"
              class="flex min-h-16 flex-col gap-1 px-4 py-3"
            >
              <span class="flex flex-wrap items-center gap-2 font-medium text-highlighted">
                <UIcon
                  name="i-lucide-route-off"
                  class="size-4 text-warning"
                  aria-hidden="true"
                />
                {{ deskServiceName(gap.labels, locale, t) }}
              </span>
              <span class="text-sm text-muted">
                {{ gap.rule === null ? t(`${KEY}.default_desk`) : t(`${KEY}.rule_n`, { number: gap.rule }) }} ·
                {{ t(`${KEY}.gap_line`, { desk: gap.desk.name, entity: gap.legalEntity.name }) }}
              </span>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>
    <section
      class="flex flex-col gap-3"
      :aria-label="t(`${KEY}.rules_title`)"
    >
      <ImansSectionHeader :title="t(`${KEY}.rules_title`)" />
      <HuvelaRegion
        :query="routing"
        :empty="{ icon: 'i-lucide-route', title: t(`${KEY}.no_services.title`), description: t(`${KEY}.no_services.description`) }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data.items"
            :caption="t(`${KEY}.rules_title`)"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="t(`${KEY}.rules_title`)"
              >
                <template #service-cell="{ row }">
                  <button
                    type="button"
                    class="rounded-md text-start font-medium text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    @click="edit(row.original)"
                  >
                    {{ deskServiceName(row.original.labels, locale, t) }}
                  </button>
                </template>
                <template #defaultDesk-cell="{ row }">
                  {{ deskName(row.original.defaultDesk) }}
                </template>
                <template #rules-cell="{ row }">
                  <ol
                    v-if="row.original.rules.length > 0"
                    class="flex flex-col gap-1 text-sm"
                  >
                    <li
                      v-for="(rule, index) in row.original.rules"
                      :key="index"
                    >
                      {{ index + 1 }}. {{ describe(rule.when) }} → {{ deskName(rule.desk) }}
                    </li>
                  </ol>
                  <span
                    v-else
                    class="text-muted"
                  >{{ t(`${KEY}.no_rules`) }}</span>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <button
                type="button"
                class="flex min-h-16 w-full flex-col gap-1 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                @click="edit(row)"
              >
                <span class="font-medium text-highlighted">{{ deskServiceName(row.labels, locale, t) }}</span>
                <span class="text-sm text-muted">{{ t(`${KEY}.columns.default_desk`) }}: {{ deskName(row.defaultDesk) }}</span>
                <span class="text-sm">{{ t(`${KEY}.rules_count`, { count: row.rules.length }, row.rules.length) }}</span>
              </button>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </section>
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${KEY}.edit`, { name: editing ? deskServiceName(editing.labels, locale, t) : '' })"
      :form-id="formId"
      :submit-label="t(`${KEY}.save`)"
      :loading="save.pending"
    >
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="onSubmit"
      >
        <ImansFormError
          v-if="failure"
          :message="failure"
        />
        <p class="text-sm text-muted">
          {{ t(`${KEY}.order_hint`, { desk: deskName(editing?.defaultDesk ?? null) }) }}
        </p>
        <UAlert
          v-if="editing?.restricted"
          color="warning"
          variant="subtle"
          icon="i-lucide-lock"
          :description="t(`${KEY}.restricted_hint`)"
        />
        <ol class="flex flex-col gap-3">
          <li
            v-for="(rule, index) in rules"
            :key="index"
            class="flex flex-col gap-3 rounded-md border border-default p-3"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-medium text-highlighted">{{ t(`${KEY}.rule_n`, { number: index + 1 }) }}</span>
              <div class="flex gap-1">
                <ImansIconButton
                  icon="i-lucide-arrow-up"
                  :label="t(`${KEY}.move_up`, { number: index + 1 })"
                  variant="ghost"
                  :disabled="index === 0"
                  @click="rules = moved(rules, index, -1)"
                />
                <ImansIconButton
                  icon="i-lucide-arrow-down"
                  :label="t(`${KEY}.move_down`, { number: index + 1 })"
                  variant="ghost"
                  :disabled="index === rules.length - 1"
                  @click="rules = moved(rules, index, 1)"
                />
                <ImansIconButton
                  icon="i-lucide-trash-2"
                  :label="t(`${KEY}.remove`, { number: index + 1 })"
                  variant="ghost"
                  @click="rules = rules.filter((_, at) => at !== index)"
                />
              </div>
            </div>
            <p
              v-if="rule.when"
              class="text-sm text-muted"
            >
              {{ describe(rule.when) }}
            </p>
            <UFormField
              :name="`rules.${index}.kind`"
              :label="t(`${KEY}.condition`)"
            >
              <USelect
                v-model="rule.kind"
                class="w-full"
                :items="kindItems"
                @update:model-value="forget(rule, true)"
              />
            </UFormField>
            <UFormField
              :name="`rules.${index}.when`"
              :label="t(`${KEY}.kinds.${rule.kind}`)"
            >
              <USelect
                v-if="rule.kind !== 'country'"
                v-model="rule.value"
                class="w-full"
                :items="rule.kind === 'establishment' ? establishmentItems : entityItems"
                @update:model-value="forget(rule, false)"
              />
              <UInput
                v-else
                v-model="rule.value"
                class="w-full"
                maxlength="2"
                :placeholder="t(`${KEY}.country_placeholder`)"
                @update:model-value="forget(rule, false)"
              />
            </UFormField>
            <UFormField
              :name="`rules.${index}.desk`"
              :label="t(`${KEY}.desk`)"
            >
              <USelect
                v-model="rule.desk"
                class="w-full"
                :items="deskItems"
              />
            </UFormField>
          </li>
        </ol>
        <UButton
          variant="outline"
          color="neutral"
          icon="i-lucide-plus"
          class="self-start"
          :label="t(`${KEY}.add_rule`)"
          @click="addRule"
        />
      </form>
    </ImansFormSlideover>
  </div>
</template>
