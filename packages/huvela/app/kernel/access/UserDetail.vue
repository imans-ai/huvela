<script setup lang="ts">
/**
 * One Host User for the users list's detail slideover: who they are, the Person they are linked to
 * (link or unlink, each through its audited command; unlinking is confirmed with their name) and
 * their current Grants, each with its profile, state and period. The Grants themselves are given
 * and ended on the Grants page.
 */
import { computed } from 'vue';
import { PersonAvatar } from '../people-port';
import { HuvelaRegion } from '../screens';
import { useTimeFormat } from '../time';
import { type GrantRow, type SeenUserRow, profileName } from './forms';
import { grantDays } from './grant-list';
import { useEnd, useUserGrants } from './queries';

const props = defineProps<{ user: SeenUserRow; canManage: boolean }>();
const emit = defineEmits<{ link: []; changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const grants = useUserGrants(() => props.user.userId);
const unlinking = useEnd('links');
const STATE_COLORS = { scheduled: 'info', in_force: 'success', expired: 'neutral', ended: 'neutral' } as const;
const grantsPath = computed(() => ({ path: '/huvela/settings/access/grants', query: { q: props.user.name } }));

function period(grant: GrantRow): string {
  const days = grantDays(grant);
  if (days === null) return t('huvela.access.grants.period_hours', { from: format.instant(grant.startsAt), until: grant.endsAt ? format.instant(grant.endsAt) : '' });
  return days.until === null
    ? t('huvela.access.grants.period_open', { from: format.date(days.from) })
    : t('huvela.access.grants.period', { from: format.date(days.from), until: format.date(days.until) });
}

async function unlink(): Promise<void> {
  const link = props.user.link;
  if (!link) return;
  if (await unlinking.run(link, props.user.name)) emit('changed');
}

const empty = computed(() => ({
  icon: 'i-lucide-key-round',
  title: t('huvela.access.users.detail.no_grants'),
  description: t('huvela.access.users.detail.no_grants_description'),
}));
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex items-center gap-3">
      <PersonAvatar
        :person-id="user.personId"
        :name="user.name"
        size="lg"
      />
      <div class="flex min-w-0 flex-col">
        <span class="break-words font-medium text-highlighted">{{ user.name }}</span>
        <span
          v-if="user.email"
          class="break-words text-sm text-muted"
        >{{ user.email }}</span>
        <span class="text-sm text-muted">{{ t('huvela.access.users.detail.last_seen', { date: format.instant(user.lastSeenAt) }) }}</span>
      </div>
    </div>
    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.access.fields.person')"
        :description="t('huvela.access.links.description')"
      />
      <div
        v-if="user.link"
        class="flex flex-col gap-1"
      >
        <span class="font-medium text-highlighted">{{ user.personName ?? t('huvela.access.links.unnamed_person') }}</span>
        <span class="text-sm text-muted">{{ t('huvela.access.users.detail.linked_on', { date: format.instant(user.link.linkedAt) }) }}</span>
        <span
          v-if="user.link.reason"
          class="break-words text-sm text-muted"
        >{{ user.link.reason }}</span>
        <UButton
          v-if="canManage"
          class="mt-2 self-start"
          :label="t('huvela.access.links.end')"
          :aria-label="t('huvela.access.links.end_named', { name: user.name })"
          icon="i-lucide-unlink"
          color="neutral"
          variant="outline"
          :loading="unlinking.pending"
          @click="unlink()"
        />
      </div>
      <div
        v-else
        class="flex flex-col gap-2"
      >
        <span class="text-muted">{{ t('huvela.access.users.not_linked') }}</span>
        <UButton
          v-if="canManage"
          class="self-start"
          :label="t('huvela.access.links.new')"
          icon="i-lucide-link"
          color="neutral"
          variant="outline"
          @click="emit('link')"
        />
      </div>
    </section>
    <section class="flex flex-col gap-3">
      <ImansSectionHeader :title="t('huvela.access.fields.grants')" />
      <HuvelaRegion
        :query="grants"
        :empty="empty"
        :skeleton-rows="2"
      >
        <template #default="{ data }">
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="grant in data.items"
              :key="grant.id"
              class="flex flex-col gap-1 py-2"
            >
              <span class="font-medium text-highlighted">{{ profileName(grant.profile, t) }}</span>
              <span class="flex flex-wrap items-center gap-2 text-sm text-muted">
                <UBadge
                  :label="t(`huvela.access.grants.states.${grant.state}`)"
                  :color="STATE_COLORS[grant.state]"
                  variant="subtle"
                />
                {{ period(grant) }}
              </span>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
      <UButton
        class="self-start"
        :label="t('huvela.access.users.detail.open_grants')"
        :to="grantsPath"
        icon="i-lucide-arrow-right"
        color="neutral"
        variant="ghost"
      />
    </section>
  </div>
</template>
