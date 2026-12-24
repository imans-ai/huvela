<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * One report (`/huvela/team/[relationshipId]`): the employment basics the viewer may read today
 * (Legal Entity, unit, Job, dates, status, the manager and how they were found, the work contact).
 * A former report, or anyone outside the viewer's population, is the no-access state. The page adds
 * the history and the way to start a Movement request.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useTeamMember } from './queries';
import { type TeamMember, sourceKey } from './types';

const props = defineProps<{ relationshipId: string }>();

const { t } = useI18n();
const format = useTimeFormat();
const member = useTeamMember(() => props.relationshipId);

const rows = (data: TeamMember) => [
  { key: 'legal_entity', value: data.legalEntity?.name ?? null },
  { key: 'unit', value: data.unit?.name ?? null },
  { key: 'job', value: data.job?.title ?? null },
  { key: 'start', value: data.start ? format.date(data.start) : null },
  { key: 'end', value: data.end ? format.date(data.end) : null },
  { key: 'state', value: data.state ? t(`huvela.people.management.states.${data.state}`) : null },
  { key: 'work_email', value: data.workEmail },
  { key: 'work_phone', value: data.workPhone },
].filter(row => row.value !== null && row.value !== '');

const notFound = computed(() => ({
  icon: 'i-lucide-user-x',
  title: t('huvela.people.management.member.not_found.title'),
  description: t('huvela.people.management.member.not_found.description'),
  actionLabel: t('huvela.people.management.member.not_found.action'),
  actionTo: '/huvela/team',
}));
</script>

<template>
  <HuvelaRegion
    :query="member"
    :not-found="notFound"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <div class="flex items-center gap-3">
          <PersonAvatar
            :person-id="data.personId"
            :name="data.name ?? ''"
            size="lg"
            aria-hidden="true"
          />
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="truncate text-lg font-semibold text-highlighted">
              {{ data.name ?? t('huvela.people.management.unknown_person') }}
            </h2>
            <p class="text-sm text-muted">
              <template v-if="data.manager.current">
                {{ t('huvela.people.management.member.reports_to', { name: data.manager.current.name ?? '' }) }}
                · {{ t(sourceKey(data.manager.source)) }}
              </template>
              <template v-else>
                {{ t('huvela.people.management.member.no_manager') }}
              </template>
            </p>
            <p
              v-if="data.manager.source === 'acting' && data.manager.substantive"
              class="text-sm text-muted"
            >
              {{ t('huvela.people.management.member.covering_for', { name: data.manager.substantive.name ?? '' }) }}
            </p>
          </div>
        </div>
        <dl class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
          <div
            v-for="row in rows(data)"
            :key="row.key"
            class="flex flex-col gap-1"
          >
            <dt class="text-sm text-muted">
              {{ t(`huvela.people.management.member.fields.${row.key}`) }}
            </dt>
            <dd class="text-sm text-highlighted">
              {{ row.value }}
            </dd>
          </div>
        </dl>
        <p
          v-if="data.hidden.length > 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.people.management.member.hidden') }}
        </p>
      </div>
    </template>
  </HuvelaRegion>
</template>
