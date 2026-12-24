<script setup lang="ts">
/**
 * One Grant, read-only: who holds which profile, its state and kind, its population (the Legal
 * Entities by name, or every one, with the justification of a span), its period, its reason, who
 * gave it and when, and, once ended, who ended it, when and why. A Grant issued by an area command
 * also shows the area, the record it is bound to (its code, secondary) and that the area is told
 * when it is ended here; its population is the people that area assigns, and "Given" names the
 * launching actor. A Grant is never changed, only ended, so there is nothing to edit here.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../screens';
import { useTimeFormat } from '../time';
import { profileName } from './forms';
import { areaName, grantDays } from './grant-list';
import { useGrantDetail } from './queries';

const props = defineProps<{ grantId: string }>();

const { t, te } = useI18n();
const format = useTimeFormat();
const grant = useGrantDetail(() => props.grantId);

const STATE_COLORS = { in_force: 'success', scheduled: 'info', expired: 'neutral', ended: 'neutral' } as const;

const period = computed(() => {
  const data = grant.data;
  if (!data) return '';
  const days = grantDays(data);
  if (days === null) return t('huvela.access.grants.period_hours', { from: format.instant(data.startsAt), until: data.endsAt ? format.instant(data.endsAt) : '' });
  return days.until === null
    ? t('huvela.access.grants.period_open', { from: format.date(days.from) })
    : t('huvela.access.grants.period', { from: format.date(days.from), until: format.date(days.until) });
});
</script>

<template>
  <HuvelaRegion :query="grant">
    <template #default="{ data }">
      <dl class="flex flex-col gap-5">
        <div class="flex flex-col gap-1">
          <dt class="label-caps text-dimmed">
            {{ t('huvela.access.fields.state') }}
          </dt>
          <dd class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="t(`huvela.access.grants.states.${data.state}`)"
              :color="STATE_COLORS[data.state]"
              variant="subtle"
            />
            <span class="text-sm text-muted">{{ t(`huvela.access.kinds.${data.kind}`) }}</span>
          </dd>
        </div>
        <div class="flex flex-col gap-1">
          <dt class="label-caps text-dimmed">
            {{ t('huvela.access.fields.user') }}
          </dt>
          <dd class="flex flex-col text-sm">
            <span class="text-highlighted">{{ data.userName ?? data.userId }}</span>
            <span class="text-xs text-dimmed">{{ t('huvela.access.grants.user_id', { id: data.userId }) }}</span>
          </dd>
        </div>
        <div class="flex flex-col gap-1">
          <dt class="label-caps text-dimmed">
            {{ t('huvela.access.fields.profile') }}
          </dt>
          <dd class="text-sm text-default">
            {{ profileName(data.profile, t) }} · {{ t('huvela.access.profiles.version', { number: data.profile.version }) }}
          </dd>
        </div>
        <div class="flex flex-col gap-1">
          <dt class="label-caps text-dimmed">
            {{ t('huvela.access.fields.population') }}
          </dt>
          <dd class="flex flex-col gap-1 text-sm text-default">
            <span v-if="data.issuedBy">{{ t('huvela.access.grants.area_population', { area: areaName(data.issuedBy.area, t, te) }) }}</span>
            <span v-if="data.legalEntities === null && !data.issuedBy">{{ t('huvela.access.grants.every_legal_entity') }}</span>
            <ul
              v-else-if="data.legalEntities !== null"
              class="flex flex-col gap-0.5"
            >
              <li
                v-for="entity in data.legalEntities"
                :key="entity.id"
              >
                {{ entity.name || t('huvela.access.grants.unknown_legal_entity') }}
              </li>
            </ul>
            <span
              v-if="data.unitIds !== null"
              class="text-muted"
            >{{ t('huvela.access.grants.unit_count', data.unitIds.length) }}</span>
            <span
              v-if="data.justification"
              class="text-muted"
            >{{ t('huvela.access.grants.justification', { text: data.justification }) }}</span>
          </dd>
        </div>
        <div
          v-if="data.issuedBy"
          class="flex flex-col gap-1"
        >
          <dt class="label-caps text-dimmed">
            {{ t('huvela.access.grants.issued_by') }}
          </dt>
          <dd class="flex flex-col gap-0.5 text-sm">
            <span class="text-highlighted">{{ areaName(data.issuedBy.area, t, te) }}</span>
            <span class="text-muted">{{ t('huvela.access.grants.issued_bound') }}</span>
            <span class="text-xs text-dimmed">{{ t('huvela.access.grants.issued_record', { kind: data.issuedBy.resource.kind, id: data.issuedBy.resource.id }) }}</span>
          </dd>
        </div>
        <div class="flex flex-col gap-1">
          <dt class="label-caps text-dimmed">
            {{ t('huvela.access.fields.period') }}
          </dt>
          <dd class="text-sm text-default">
            {{ period }}
          </dd>
        </div>
        <div class="flex flex-col gap-1">
          <dt class="label-caps text-dimmed">
            {{ t('huvela.access.fields.reason') }}
          </dt>
          <dd class="whitespace-pre-wrap text-sm text-default">
            {{ data.reason }}
          </dd>
        </div>
        <div class="flex flex-col gap-1">
          <dt class="label-caps text-dimmed">
            {{ t('huvela.access.grants.granted') }}
          </dt>
          <dd class="text-sm text-default">
            {{ t('huvela.access.grants.granted_by', { name: data.grantedByName ?? data.grantedBy, date: format.instant(data.grantedAt) }) }}
          </dd>
        </div>
        <div
          v-if="data.endedAt"
          class="flex flex-col gap-1"
        >
          <dt class="label-caps text-dimmed">
            {{ t('huvela.access.grants.ended') }}
          </dt>
          <dd class="flex flex-col gap-0.5 text-sm text-default">
            <span>{{ t('huvela.access.grants.ended_by', { name: data.endedByName ?? data.endedBy ?? '—', date: format.instant(data.endedAt) }) }}</span>
            <span
              v-if="data.endReason"
              class="text-muted"
            >{{ data.endReason }}</span>
          </dd>
        </div>
      </dl>
    </template>
  </HuvelaRegion>
</template>
