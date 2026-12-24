<script setup lang="ts">
/**
 * One competency (`/huvela/competencies/[id]`): its current version or an older one chosen from the
 * version list, with its group, kind, description, Behaviours and the levels of its scale with the
 * anchors that apply (its own or the scale's), and for a value the Company Value it cites. Those who
 * manage the library write the next version or retire it; a retired competency is read-only.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand } from '../../kernel/screens';
import CompetencyForm from './CompetencyForm.vue';
import { companyValueLabel, groupLabel, lacksCompanyValue, localized } from './model';
import { useCompetency, useProficiencyScales } from './queries';

const props = defineProps<{ competencyId: string }>();

const { t, locale } = useI18n();
const session = useImansSession();
const confirm = useImansConfirm();
const canManage = computed(() => session.can('huvela.competencies.manage'));

const version = ref<number | null>(null);
const competency = useCompetency(() => props.competencyId, version);
const scales = useProficiencyScales();
const editOpen = ref(false);
const { setBreadcrumbTitle } = useImansBreadcrumbs();

watch(() => competency.data, (data) => {
  if (data) setBreadcrumbTitle(localized(data.current.name, locale.value));
}, { immediate: true });

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium' }));
const formatInstant = (instant: string) => dateFormat.value.format(new Date(instant));

const versionItems = computed(() => (competency.data?.versions ?? []).map(item => ({
  value: item.number,
  label: t('huvela.competencies.detail.version_item', { number: item.number, date: formatInstant(item.publishedAt) }),
})));
const showingOld = computed(() => Boolean(competency.data && competency.data.shown.number !== competency.data.current.number));

const retire = useHuvelaCommand<{ reason: string | null }, unknown>('POST', () => `/api/huvela/ui/competencies/${props.competencyId}/retire`);
async function onRetire() {
  const data = competency.data;
  if (!data) return;
  const ok = await confirm({
    title: t('huvela.competencies.detail.retire_title', { name: localized(data.current.name, locale.value) }),
    description: t('huvela.competencies.detail.retire_description'),
    confirmLabel: t('huvela.competencies.detail.retire'),
    destructive: true,
  });
  if (!ok) return;
  const done = await retire.run({ reason: null }, { expectedVersion: data.version });
  if (done) await competency.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="competency"
    :not-found="{ icon: 'i-lucide-puzzle', title: t('huvela.competencies.detail.not_found') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <ImansSectionHeader
          :title="localized(data.shown.name, locale)"
          :description="localized(data.shown.description, locale)"
          :level="2"
        >
          <template #actions>
            <UButton
              v-if="canManage && data.state === 'active'"
              :label="t('huvela.competencies.detail.edit')"
              icon="i-lucide-pencil"
              color="primary"
              @click="editOpen = true"
            />
            <UButton
              v-if="canManage && data.state === 'active'"
              :label="t('huvela.competencies.detail.retire')"
              icon="i-lucide-archive"
              color="neutral"
              variant="outline"
              :loading="retire.pending"
              @click="onRetire"
            />
          </template>
        </ImansSectionHeader>
        <UAlert
          v-if="retire.message"
          color="error"
          variant="subtle"
          :title="retire.message"
        />
        <div class="flex flex-wrap items-center gap-2">
          <UBadge
            :label="groupLabel(data.groups.find(group => group.code === data.shown.groupCode), locale, t)"
            color="neutral"
            variant="subtle"
          />
          <UBadge
            :label="data.shown.kind ? t(`huvela.competencies.kinds.${data.shown.kind}`) : t('huvela.competencies.kinds.none')"
            color="neutral"
            variant="outline"
          />
          <UBadge
            v-if="data.state === 'retired'"
            :label="t('huvela.competencies.states.retired')"
            color="warning"
            variant="subtle"
          />
          <UBadge
            v-if="data.shown.companyValue"
            :label="t('huvela.competencies.detail.company_value', { value: companyValueLabel(data.shown.companyValue, locale, t) })"
            icon="i-lucide-heart-handshake"
            color="info"
            variant="subtle"
          />
          <span class="text-sm text-muted">{{ t('huvela.competencies.library.code', { code: data.code }) }}</span>
        </div>
        <UAlert
          v-if="lacksCompanyValue(data)"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="t('huvela.competencies.fields.company_value_missing')"
        />
        <UFormField
          name="version"
          :label="t('huvela.competencies.detail.version')"
          class="max-w-sm"
        >
          <USelect
            :model-value="data.shown.number"
            :items="versionItems"
            class="w-full"
            @update:model-value="version = Number($event) === data.current.number ? null : Number($event)"
          />
        </UFormField>
        <UAlert
          v-if="showingOld"
          color="info"
          variant="subtle"
          icon="i-lucide-history"
          :title="t('huvela.competencies.detail.old_version', { number: data.shown.number })"
        />
        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.competencies.detail.behaviours')"
            :level="2"
          />
          <p
            v-if="data.shown.behaviours.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.competencies.detail.no_behaviours') }}
          </p>
          <ol
            v-else
            class="flex list-decimal flex-col gap-1 ps-6"
          >
            <li
              v-for="behaviour in data.shown.behaviours"
              :key="behaviour.id"
            >
              {{ localized(behaviour.text, locale) }}
            </li>
          </ol>
        </section>
        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.competencies.detail.levels', { name: localized(data.scale.name, locale), number: data.scale.number })"
            :level="2"
          />
          <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
            <li
              v-for="level in data.shown.levels"
              :key="level.level"
              class="flex flex-col gap-1 p-3"
            >
              <span class="font-medium text-highlighted">
                {{ t('huvela.competencies.levels.numbered', { level: level.level, name: localized(level.name, locale) }) }}
              </span>
              <span class="text-sm">{{ localized(level.anchor, locale) }}</span>
              <span
                v-if="level.ownAnchor"
                class="text-xs text-muted"
              >
                {{ t('huvela.competencies.detail.own_anchor') }}
              </span>
            </li>
          </ul>
        </section>
      </div>
      <CompetencyForm
        v-model:open="editOpen"
        :competency="data"
        :groups="data.groups"
        :scales="scales.data ?? []"
        @saved="competency.refresh()"
      />
    </template>
  </HuvelaRegion>
</template>
