<script setup lang="ts">
/**
 * The Access tab of the Person Record ("Pages and navigation": who can see this person; HR): who
 * reaches the Person today and why (the person themself when they sign in, each line manager, each
 * Grant in force over one of their relationships, a break-glass marked as such), and where the
 * record stands in its retention (in ordinary use; ended, with the profile and emergency contacts
 * out of use and the day the rest is restricted). Lists only, one column under `@3xl`.
 *
 * Props of every Record tab: `record` (the frame's query result). Event: `changed`, never emitted.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { usePersonAccess } from './queries';
import { type AccessGrantRow, type GrantKind, type RecordStage, dayAfter } from './types';

const props = defineProps<{ record: { person: { id: string } } }>();
defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const access = usePersonAccess(() => props.record.person.id);

const profileOf = (grant: AccessGrantRow) => (grant.profileLabelKey ? t(grant.profileLabelKey) : grant.profileName ?? t('huvela.people.identity_lifecycle.access.profile_unnamed'));
const kindColor = (kind: GrantKind) => (kind === 'break_glass' ? 'warning' : 'neutral');

const stageColor = (stage: RecordStage) => (stage.stage === 'active' ? 'success' : stage.stage === 'ended' ? 'warning' : 'neutral');
function stageText(stage: RecordStage): string {
  if (stage.stage === 'ended' && stage.lastDay && stage.restrictedFrom) {
    return t('huvela.people.identity_lifecycle.stage.ended_detail', { since: format.date(dayAfter(stage.lastDay)), restrictedFrom: format.date(stage.restrictedFrom) });
  }
  if (stage.stage === 'restricted') return t('huvela.people.identity_lifecycle.stage.restricted_detail');
  return t('huvela.people.identity_lifecycle.stage.active_detail');
}

const noOne = computed(() => ({
  icon: 'i-lucide-eye-off',
  title: t('huvela.people.identity_lifecycle.access.empty.title'),
  description: t('huvela.people.identity_lifecycle.access.empty.description'),
}));
</script>

<template>
  <HuvelaRegion
    :query="access"
    :empty="noOne"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.people.identity_lifecycle.access.title')"
            :description="t('huvela.people.identity_lifecycle.access.description')"
          />
          <ul class="flex flex-col">
            <li
              v-if="data.self"
              class="flex min-h-16 flex-wrap items-center justify-between gap-2 border-b border-default py-3"
            >
              <div class="flex min-w-0 flex-col">
                <span class="font-medium text-highlighted">{{ t('huvela.people.identity_lifecycle.access.self') }}</span>
                <span class="text-sm text-muted">{{ t('huvela.people.identity_lifecycle.access.self_detail') }}</span>
              </div>
              <UBadge
                :label="t('huvela.people.identity_lifecycle.access.rule_self')"
                color="info"
                variant="subtle"
              />
            </li>
            <li
              v-for="manager in data.managers"
              :key="manager.relationshipId"
              class="flex min-h-16 flex-wrap items-center justify-between gap-2 border-b border-default py-3"
            >
              <div class="flex min-w-0 flex-col">
                <span class="font-medium text-highlighted">{{ manager.managerName ?? t('huvela.people.identity_lifecycle.access.no_manager') }}</span>
                <span class="text-sm text-muted">{{ t(`huvela.people.identity_lifecycle.access.sources.${manager.source}`) }}</span>
              </div>
              <UBadge
                :label="t('huvela.people.identity_lifecycle.access.rule_manager')"
                color="info"
                variant="subtle"
              />
            </li>
            <li
              v-for="grant in data.grants"
              :key="grant.grantId"
              class="flex min-h-16 flex-wrap items-center justify-between gap-2 border-b border-default py-3 last:border-b-0"
            >
              <div class="flex min-w-0 flex-col">
                <span class="font-medium text-highlighted">{{ grant.userName }}</span>
                <span class="text-sm text-muted">
                  {{ profileOf(grant) }}
                  <template v-if="grant.endsAt">
                    · {{ t('huvela.people.identity_lifecycle.access.until', { date: format.instant(grant.endsAt) }) }}
                  </template>
                </span>
              </div>
              <UBadge
                :label="t(`huvela.people.identity_lifecycle.access.kinds.${grant.kind}`)"
                :color="kindColor(grant.kind)"
                variant="subtle"
              />
            </li>
          </ul>
          <p
            v-if="!data.self && data.managers.length === 0 && data.grants.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.people.identity_lifecycle.access.nobody') }}
          </p>
        </section>
        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.people.identity_lifecycle.stage.title')"
            :description="t('huvela.people.identity_lifecycle.stage.description', { days: data.stage.windowDays })"
          />
          <div class="flex flex-wrap items-center gap-3">
            <UBadge
              :label="t(`huvela.people.identity_lifecycle.stage.${data.stage.stage}`)"
              :color="stageColor(data.stage)"
              variant="subtle"
            />
            <p class="text-sm text-default">
              {{ stageText(data.stage) }}
            </p>
          </div>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
