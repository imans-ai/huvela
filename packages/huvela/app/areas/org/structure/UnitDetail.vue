<script setup lang="ts">
/**
 * One unit as of the date the page reads: what it is, where it sits (its path and sub-units, each a
 * button that selects it), its default Cost Centre and Legal Entity, the panels other areas
 * register (`registerUnitPanel`: the head and members, from `people`), and the history of its
 * versions with what each one changed. Editing opens `UnitForm`; closing opens `DatedActionForm`;
 * "Move to…" asks the screen to open the move form (`move`), the keyboard twin of dragging a unit.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import DatedActionForm from './DatedActionForm.vue';
import UnitForm from './UnitForm.vue';
import VersionHistory from './VersionHistory.vue';
import { type UnitDetail as UnitDetailView, type UnitHistoryRow, unitChanges } from './model';
import { unitPanels } from './panels';
import { useUnit } from './queries';

const props = defineProps<{
  unitId: string;
  on: string;
  /** The label of each unit type, by code. */
  typeLabels: Readonly<Record<string, string>>;
  canManage: boolean;
}>();
const emit = defineEmits<{ changed: [unit: UnitDetailView | null]; select: [id: string]; move: [id: string] }>();

const { t, locale } = useI18n();
const unit = useUnit(() => props.unitId, () => props.on);
const panels = unitPanels();
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

const editOpen = ref(false);
const createOpen = ref(false);
const closeOpen = ref(false);

async function saved(detail: UnitDetailView | null) {
  await unit.refresh();
  emit('changed', detail);
}

function changeSummary(row: UnitHistoryRow, previous: UnitHistoryRow | null): string {
  if (previous === null) return t('huvela.org.structure.units.history.created');
  const changes = unitChanges(previous, row);
  if (changes.length === 0) return t('huvela.org.structure.units.history.no_change');
  return changes.map((change) => {
    switch (change) {
      case 'name':
        return t('huvela.org.structure.units.history.renamed', { from: previous.name, to: row.name });
      case 'parent':
        return row.parentName
          ? t('huvela.org.structure.units.history.moved', { parent: row.parentName })
          : t('huvela.org.structure.units.history.made_root');
      case 'type':
        return t('huvela.org.structure.units.history.retyped', { type: props.typeLabels[row.typeCode] ?? row.typeCode });
      case 'costCentre':
        return row.defaultCostCentreCode
          ? t('huvela.org.structure.units.history.cost_centre', { code: row.defaultCostCentreCode })
          : t('huvela.org.structure.units.history.cost_centre_removed');
      default:
        return row.legalEntityName
          ? t('huvela.org.structure.units.history.restricted', { name: row.legalEntityName })
          : t('huvela.org.structure.units.history.unrestricted');
    }
  }).join(' · ');
}
</script>

<template>
  <HuvelaRegion
    :query="unit"
    :not-found="{ icon: 'i-lucide-folder-x', title: t('huvela.org.structure.units.not_found.title'), description: t('huvela.org.structure.units.not_found.description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <section>
          <nav
            v-if="data.path.length > 0"
            :aria-label="t('huvela.org.structure.units.path_label')"
            class="mb-2 flex flex-wrap items-center gap-1 text-sm text-muted"
          >
            <template
              v-for="(ancestor, index) in data.path"
              :key="ancestor.id"
            >
              <UButton
                :label="ancestor.name"
                color="neutral"
                variant="link"
                class="px-0"
                @click="emit('select', ancestor.id)"
              />
              <UIcon
                v-if="index < data.path.length - 1"
                name="i-lucide-chevron-right"
                class="size-4"
                aria-hidden="true"
              />
            </template>
          </nav>
          <ImansSectionHeader
            :title="data.node?.name ?? data.history.at(-1)?.name ?? ''"
            :description="data.node ? typeLabels[data.node.typeCode] ?? data.node.typeCode : t('huvela.org.structure.units.not_open', { date: formatDate(data.on) })"
          >
            <div
              v-if="canManage && data.closedOn === null"
              class="mt-3 flex flex-wrap gap-2"
            >
              <UButton
                v-if="data.node"
                :label="t('huvela.org.structure.units.add_child')"
                icon="i-lucide-plus"
                color="neutral"
                variant="outline"
                @click="createOpen = true"
              />
              <UButton
                v-if="data.node"
                :label="t('huvela.org.structure.units.edit')"
                icon="i-lucide-pencil"
                color="neutral"
                variant="outline"
                @click="editOpen = true"
              />
              <UButton
                v-if="data.node && data.node.parentId !== null"
                :label="t('huvela.org.structure.units.move')"
                icon="i-lucide-move"
                color="neutral"
                variant="outline"
                @click="emit('move', data.id)"
              />
              <UButton
                v-if="data.node && data.node.parentId !== null"
                :label="t('huvela.org.structure.units.close')"
                icon="i-lucide-archive"
                color="neutral"
                variant="outline"
                @click="closeOpen = true"
              />
            </div>
          </ImansSectionHeader>
          <dl class="grid grid-cols-1 gap-x-6 gap-y-3 text-sm @md:grid-cols-2">
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.structure.fields.legal_entity_restriction') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.node?.legalEntityName ?? t('huvela.org.structure.fields.any_legal_entity') }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.structure.units.fields.default_cost_centre') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.node?.defaultCostCentreCode ? `${data.node.defaultCostCentreCode} · ${data.node.defaultCostCentreName}` : t('huvela.org.structure.fields.none') }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.structure.units.fields.opened_on') }}
              </dt>
              <dd class="text-highlighted">
                {{ formatDate(data.openedOn) }}
              </dd>
            </div>
            <div v-if="data.closedOn">
              <dt class="text-muted">
                {{ t('huvela.org.structure.units.fields.closed_on') }}
              </dt>
              <dd class="text-highlighted">
                {{ formatDate(data.closedOn) }}
              </dd>
            </div>
          </dl>
        </section>

        <section v-if="data.children.length > 0">
          <ImansSectionHeader
            :title="t('huvela.org.structure.units.children')"
            :level="3"
          />
          <ul class="flex flex-wrap gap-2">
            <li
              v-for="child in data.children"
              :key="child.id"
            >
              <UButton
                :label="child.name"
                color="neutral"
                variant="outline"
                trailing-icon="i-lucide-arrow-right"
                @click="emit('select', child.id)"
              />
            </li>
          </ul>
        </section>

        <section
          v-for="panel in panels"
          :key="panel.id"
        >
          <ImansSectionHeader
            :title="t(panel.labelKey)"
            :level="3"
          />
          <component
            :is="panel.component"
            :unit-id="data.id"
            :on="data.on"
          />
        </section>

        <section>
          <ImansSectionHeader
            :title="t('huvela.org.structure.versions.title')"
            :description="t('huvela.org.structure.versions.description')"
            :level="3"
          />
          <VersionHistory
            :rows="data.history"
            :on="data.on"
          >
            <template #version="{ row, previous }">
              <p>{{ changeSummary(row, previous) }}</p>
              <p class="text-muted">
                {{ [row.name, typeLabels[row.typeCode] ?? row.typeCode, row.parentName].filter(Boolean).join(' · ') }}
              </p>
            </template>
          </VersionHistory>
        </section>

        <UnitForm
          v-model:open="editOpen"
          :unit="data.node"
          :on="data.on"
          @saved="saved"
        />
        <UnitForm
          v-model:open="createOpen"
          :on="data.on"
          :parent-id="data.id"
          @saved="saved"
        />
        <DatedActionForm
          v-model:open="closeOpen"
          action="close_unit"
          :record="data.node ? { id: data.id, version: data.version, name: data.node.name } : null"
          :today="data.on"
          @done="saved(null)"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
