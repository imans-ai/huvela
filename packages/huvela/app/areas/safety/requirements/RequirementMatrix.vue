<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAccess } from '../../../kernel/access';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { HeatGrid, type HeatGridCell } from '../../../kernel/visual';

const kinds = ['exam', 'training', 'equipment', 'instruction', 'restricted'] as const;
const priority = ['overdue', 'unknown', 'unsupported', 'required', 'pending', 'exempt', 'satisfied'] as const;
type Finding = { key: string; state: string; target?: string; blocks?: string[] };
type Row = { relationshipId: string; label: string | null; cells: Record<typeof kinds[number], Finding[]> };
const { t } = useI18n();
const site = ref('');
const date = ref('');
const grid = ref(true);
const access = useAccess();
const code = ref('');
const target = ref('');
const kind = ref<'equipment' | 'training' | 'instruction'>('equipment');
const existing = useHuvelaQuery<{ code: string; kind: string; target: string; version: number }[]>('/api/huvela/ui/safety/requirement-rules', { query: () => ({ date: date.value }), isEmpty: rules => rules.length === 0 });
const save = useHuvelaCommand<Record<string, unknown>, unknown>('POST', '/api/huvela/ui/safety/requirement-rules');
const ruleKinds = computed(() => (['equipment', 'training', 'instruction'] as const).map(value => ({ value, label: t(`huvela.safety.ppe.${value}`) })));
async function saveRule() {
  const version = existing.data?.find(rule => rule.code === code.value)?.version;
  if (!await save.run({ code: code.value, target: target.value, kind: kind.value, from: date.value, establishmentId: site.value }, { expectedVersion: version })) return;
  code.value = '';
  target.value = '';
  await Promise.all([existing.refresh(), rows.refresh()]);
}
const rows = useHuvelaQuery<Row[]>('/api/huvela/ui/safety/requirement-matrix', { query: () => ({ establishmentId: site.value, date: date.value }), isEmpty: rows => rows.length === 0 });
const columns = computed(() => kinds.map(key => ({ key, label: t(`huvela.safety.ppe.${key}`) })));
const states = computed(() => Object.fromEntries([...priority, 'none'].map(key => [key, { label: t(`huvela.safety.ppe.${key}`) }])));
function cells(rows: Row[]): HeatGridCell[] {
  return rows.flatMap(row => kinds.map(kind => ({ row: row.relationshipId, column: kind, state: priority.find(state => row.cells[kind].some(f => f.state === state)) ?? 'none' })));
}
function details(rows: Row[], cell: HeatGridCell) {
  const kind = kinds.find(kind => kind === cell.column);
  return kind ? rows.find(row => row.relationshipId === cell.row)?.cells[kind] ?? [] : [];
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <StructurePicker
      v-model="site"
      kind="establishment"
      name="establishmentId"
      :label="t('huvela.safety.ppe.site')"
    />
    <UFormField :label="t('huvela.safety.ppe.date')">
      <UInput
        v-model="date"
        type="date"
      />
    </UFormField>
    <HuvelaRegion
      v-if="site && date"
      :query="rows"
      :empty="{ icon: 'i-lucide-list-checks', title: t('huvela.safety.ppe.empty') }"
    >
      <template #default="{ data }">
        <UButton
          class="hidden self-start @3xl:inline-flex"
          variant="outline"
          :label="t(grid ? 'huvela.safety.ppe.list' : 'huvela.safety.ppe.grid')"
          @click="grid = !grid"
        />
        <div
          v-if="grid"
          class="hidden @3xl:block"
        >
          <HeatGrid
            :rows="data.map((row) => ({ key: row.relationshipId, label: row.label ?? '—' }))"
            :columns="columns"
            :cells="cells(data)"
            :bins="{ thresholds: [] }"
            :states="states"
            :caption="t('huvela.safety.nav.requirements')"
          >
            <template #popover="{ cell }">
              <ul>
                <li
                  v-for="finding in details(data, cell)"
                  :key="finding.key"
                >
                  {{ finding.target || t('huvela.safety.ppe.restricted') }} · {{ t(`huvela.safety.ppe.${finding.state}`) }}
                  <span v-if="finding.blocks?.length"> — {{ finding.blocks.join(', ') }}</span>
                </li>
              </ul>
            </template>
          </HeatGrid>
        </div>
        <ul :class="grid ? 'space-y-4 @3xl:hidden' : 'space-y-4'">
          <li
            v-for="row in data"
            :key="row.relationshipId"
            class="rounded-lg border border-default p-4"
          >
            <p class="font-medium">
              {{ row.label }}
            </p>
            <ul class="flex flex-wrap gap-2">
              <template
                v-for="kind in kinds"
                :key="kind"
              >
                <li
                  v-for="finding in row.cells[kind]"
                  :key="finding.key"
                >
                  <UBadge
                    color="neutral"
                    variant="subtle"
                  >
                    {{ finding.target || t('huvela.safety.ppe.restricted') }} · {{ t(`huvela.safety.ppe.${finding.state}`) }}<span v-if="finding.blocks?.length"> — {{ finding.blocks.join(', ') }}</span>
                  </UBadge>
                </li>
              </template>
            </ul>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <section
      v-if="site && date"
      class="space-y-4"
    >
      <ImansSectionHeader :title="t('huvela.safety.ppe.rules')" />
      <HuvelaRegion
        :query="existing"
        :empty="{ icon: 'i-lucide-list-checks', title: t('huvela.safety.ppe.empty') }"
      >
        <template #default="{ data }">
          <ul class="space-y-2">
            <li
              v-for="rule in data"
              :key="rule.code"
            >
              {{ rule.code }} · {{ t(`huvela.safety.ppe.${rule.kind}`) }} · {{ rule.target }}
            </li>
          </ul>
        </template>
      </HuvelaRegion>
      <form
        v-if="access.mayOpen('huvela.safety.exposure_manage')"
        class="flex flex-col gap-3"
        @submit.prevent="saveRule"
      >
        <UFormField :label="t('huvela.safety.ppe.rule_code')">
          <UInput
            v-model="code"
            required
          />
        </UFormField>
        <UFormField :label="t('huvela.safety.ppe.type')">
          <USelect
            v-model="kind"
            :items="ruleKinds"
          />
        </UFormField>
        <UFormField :label="t('huvela.safety.ppe.rule_target')">
          <UInput
            v-model="target"
            required
          />
        </UFormField>
        <UAlert
          v-if="save.message"
          color="error"
          :title="save.message"
        />
        <UButton
          type="submit"
          class="self-start"
          :label="t('huvela.safety.ppe.save_rule')"
        />
      </form>
    </section>
  </section>
</template>
