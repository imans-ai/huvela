<script setup lang="ts">
/**
 * Settings → Obligations (`/huvela/settings/obligations`), per Legal Entity:
 *
 * - starting the register: from a month on, the people facts and the recurring obligations of the
 *   definitions open Obligations, and the month after is opened each month. Until it starts the DP
 *   calendar shows the recurring obligations from the definitions. Starting again keeps the start.
 * - who files each Filing Family from a date: the external processor or the employer's own team
 *   (Huvela transmits nothing in this release; periodic events need an authoritative engine).
 * - the definitions that apply: the Country Pack's, marked statutory and never editable or
 *   waivable, with their source and what is not confirmed; and the Organization's own, created and
 *   changed here, always waivable.
 *
 * The picker hides itself while there is one Legal Entity.
 */
import {
  DefinitionForm, type DefinitionView, FilerForm, type FilerRow, definitionName, ruleText, triggerText, useDefinitions, useFilers, useSettingsCommands,
} from '../../../areas/obligations';
import { HuvelaRegion, HuvelaTable, watchScreenData } from '../../../kernel/screens';
import { StructurePicker, useStructureChoices } from '../../../kernel/structure';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.obligations.nav.settings' }],
  permission: 'huvela.obligations.configure',
});

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const today = new Date().toISOString().slice(0, 10);

const structure = useStructureChoices();
const legalEntityId = ref('');
watchScreenData(() => structure.data?.legalEntities[0]?.id, (first) => {
  if (first && !legalEntityId.value) legalEntityId.value = first;
});

const filers = useFilers(legalEntityId);
const definitions = useDefinitions(legalEntityId);
const commands = useSettingsCommands(null);

const startFrom = ref(today.slice(0, 7));
async function startRegister() {
  const done = await commands.startRegister.run({ from: `${startFrom.value}-01` });
  if (!done) {
    toast.add({ title: commands.startRegister.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.obligations.definitions.start.done', { count: done.opened }), color: 'success', icon: 'i-lucide-check' });
}

const filerColumns = computed(() => [
  { accessorKey: 'filingFamily', header: t('huvela.obligations.definitions.filers.columns.family') },
  { accessorKey: 'filer', header: t('huvela.obligations.definitions.filers.columns.filer') },
  { accessorKey: 'from', header: t('huvela.obligations.definitions.filers.columns.from') },
  { id: 'actions', header: '' },
]);
const editingFiler = ref<FilerRow | null>(null);
const filerOpen = ref(false);
function editFiler(row: FilerRow) {
  editingFiler.value = row;
  filerOpen.value = true;
}

const editingDefinition = ref<DefinitionView | null>(null);
const definitionOpen = ref(false);
function newDefinition() {
  editingDefinition.value = null;
  definitionOpen.value = true;
}
function editDefinition(definition: DefinitionView) {
  editingDefinition.value = definition;
  definitionOpen.value = true;
}

const counterparty = (definition: DefinitionView) => (definition.counterpartyKey ? t(definition.counterpartyKey) : definition.counterparty);

const noStructure = computed(() => ({
  icon: 'i-lucide-building-2',
  title: t('huvela.obligations.definitions.no_structure.title'),
  description: t('huvela.obligations.definitions.no_structure.description'),
}));
const noFamilies = computed(() => ({
  icon: 'i-lucide-file-up',
  title: t('huvela.obligations.definitions.filers.empty.title'),
  description: t('huvela.obligations.definitions.filers.empty.description'),
}));
const noDefinitions = computed(() => ({
  icon: 'i-lucide-calendar-plus',
  title: t('huvela.obligations.definitions.list.empty.title'),
  description: t('huvela.obligations.definitions.list.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-settings-obligations"
    width="medium"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #leading>
          <StructurePicker
            v-model="legalEntityId"
            kind="legal_entity"
            name="legalEntityId"
            :label="t('huvela.obligations.definitions.legal_entity')"
          />
        </template>
      </ImansToolbar>
    </template>
    <p class="text-muted">
      {{ t('huvela.obligations.definitions.intro') }}
    </p>
    <HuvelaRegion
      :query="structure"
      :empty="noStructure"
    >
      <template #default>
        <div
          v-if="legalEntityId"
          class="flex flex-col gap-8"
        >
          <section class="flex flex-col gap-4">
            <ImansSectionHeader
              :title="t('huvela.obligations.definitions.start.title')"
              :description="t('huvela.obligations.definitions.start.description')"
            />
            <div class="flex flex-wrap items-end gap-3">
              <UFormField
                name="startFrom"
                :label="t('huvela.obligations.definitions.start.from')"
              >
                <UInput
                  v-model="startFrom"
                  type="month"
                  :max="today.slice(0, 7)"
                />
              </UFormField>
              <UButton
                :label="t('huvela.obligations.definitions.start.action')"
                icon="i-lucide-play"
                color="primary"
                :loading="commands.startRegister.pending"
                @click="startRegister"
              />
            </div>
          </section>
          <section class="flex flex-col gap-4">
            <ImansSectionHeader
              :title="t('huvela.obligations.definitions.filers.title')"
              :description="t('huvela.obligations.definitions.filers.description')"
            />
            <HuvelaRegion
              :query="filers"
              :empty="noFamilies"
            >
              <template #default="{ data }">
                <HuvelaTable
                  :data="data.rows"
                  :caption="t('huvela.obligations.definitions.filers.title')"
                >
                  <template #table>
                    <UTable
                      :data="[...data.rows]"
                      :columns="filerColumns"
                      :caption="t('huvela.obligations.definitions.filers.title')"
                    >
                      <template #filingFamily-cell="{ row }">
                        {{ row.original.eventType ? `${row.original.eventType} · ` : '' }}{{ t(row.original.labelKey) }}
                      </template>
                      <template #filer-cell="{ row }">
                        <span>{{ t(`huvela.obligations.definitions.filers.${row.original.filer}`) }}</span>
                        <span
                          v-if="row.original.isDefault"
                          class="block text-xs text-muted"
                        >{{ t('huvela.obligations.definitions.filers.default') }}</span>
                        <span
                          v-if="row.original.next"
                          class="block text-xs text-muted"
                        >{{ t('huvela.obligations.definitions.filers.next', { who: t(`huvela.obligations.definitions.filers.${row.original.next.filer}`), date: format.date(row.original.next.from) }) }}</span>
                      </template>
                      <template #from-cell="{ row }">
                        {{ row.original.from ? format.date(row.original.from) : '' }}
                      </template>
                      <template #actions-cell="{ row }">
                        <UButton
                          :label="t('huvela.obligations.definitions.filers.change')"
                          color="neutral"
                          variant="outline"
                          @click="editFiler(row.original)"
                        />
                      </template>
                    </UTable>
                  </template>
                  <template #card="{ row }">
                    <div class="flex flex-col gap-1 py-3">
                      <span class="font-medium text-highlighted">{{ row.eventType ? `${row.eventType} · ` : '' }}{{ t(row.labelKey) }}</span>
                      <span class="text-sm text-muted">{{ t(`huvela.obligations.definitions.filers.${row.filer}`) }}</span>
                      <span
                        v-if="row.from"
                        class="text-sm text-muted"
                      >{{ t('huvela.obligations.definitions.filers.since', { date: format.date(row.from) }) }}</span>
                      <UButton
                        :label="t('huvela.obligations.definitions.filers.change')"
                        color="neutral"
                        variant="outline"
                        class="self-start"
                        @click="editFiler(row)"
                      />
                    </div>
                  </template>
                </HuvelaTable>
              </template>
            </HuvelaRegion>
          </section>
          <section class="flex flex-col gap-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <ImansSectionHeader
                :title="t('huvela.obligations.definitions.list.title')"
                :description="t('huvela.obligations.definitions.list.description')"
              />
              <UButton
                :label="t('huvela.obligations.definitions.list.add')"
                icon="i-lucide-plus"
                color="primary"
                @click="newDefinition"
              />
            </div>
            <HuvelaRegion
              :query="definitions"
              :empty="noDefinitions"
            >
              <template #default="{ data }">
                <UAlert
                  v-if="data.recordsOnly"
                  color="neutral"
                  variant="subtle"
                  icon="i-lucide-info"
                  class="mb-4"
                  :title="t('huvela.obligations.definitions.list.records_only')"
                />
                <UAlert
                  v-if="data.stale"
                  color="warning"
                  variant="subtle"
                  icon="i-lucide-triangle-alert"
                  class="mb-4"
                  :title="t('huvela.obligations.definitions.list.stale')"
                />
                <ul class="flex flex-col divide-y divide-default">
                  <li
                    v-for="definition in data.definitions"
                    :key="definition.code"
                    class="flex flex-wrap items-start justify-between gap-3 py-3"
                  >
                    <div class="flex min-w-0 flex-col gap-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="font-medium text-highlighted">{{ definitionName(definition, t) }}</span>
                        <UBadge
                          :label="definition.source === 'pack' ? t('huvela.obligations.definitions.list.statutory') : t('huvela.obligations.definitions.list.organization')"
                          color="neutral"
                          variant="outline"
                        />
                      </div>
                      <span class="text-sm text-muted">
                        {{ counterparty(definition) }} · {{ triggerText(definition.trigger, t) }}<template v-if="definition.eventType"> · {{ definition.eventType }}</template>
                      </span>
                      <span class="text-sm">{{ ruleText(definition.rule, definition.anchor, t) }}</span>
                      <span class="text-sm text-muted">{{ t('huvela.obligations.definitions.list.completion', { evidence: t(`huvela.obligations.register.completion.${definition.completion}`) }) }}</span>
                      <span
                        v-if="definition.legalReference"
                        class="text-xs text-muted"
                      >{{ t('huvela.obligations.definitions.list.source', { source: definition.legalReference }) }}</span>
                      <span
                        v-if="definition.unconfirmed"
                        class="text-xs text-warning"
                      >{{ t('huvela.obligations.definitions.list.unconfirmed', { note: definition.unconfirmed }) }}</span>
                    </div>
                    <UButton
                      v-if="definition.source === 'organization'"
                      :label="t('huvela.obligations.definitions.list.edit')"
                      color="neutral"
                      variant="outline"
                      @click="editDefinition(definition)"
                    />
                  </li>
                </ul>
              </template>
            </HuvelaRegion>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <FilerForm
      v-model:open="filerOpen"
      :legal-entity-id="legalEntityId"
      :row="editingFiler"
      :today="today"
      @saved="filers.refresh()"
    />
    <DefinitionForm
      v-model:open="definitionOpen"
      :legal-entity-id="legalEntityId"
      :definition="editingDefinition"
      :today="today"
      @saved="definitions.refresh()"
    />
  </ImansPage>
</template>
