<script setup lang="ts">
/**
 * One Space (`/huvela/spaces/[id]`): its name, what it is for, its owners (the Unit Head of the
 * bound unit, by derivation), and its feed. An owner or a communicator starts an announcement for
 * it. Member lists are never shown for a Rule-bound Space: membership is an Audience, read at read
 * time.
 */
import { computed } from 'vue';
import { FeedList, bylineName, spaceName, useSpace } from '../../../areas/intranet';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.spaces', to: '/huvela/spaces' }, { labelKey: 'huvela.intranet.breadcrumbs.space' }],
  permission: 'huvela.intranet.view',
});

const { t } = useI18n();
const route = useRoute();
const id = computed(() => String(route.params.id));
const space = useSpace(id);
const filter = computed(() => ({ tab: 'all' as const, spaceId: id.value }));
const endpoint = (action: string) => `/api/huvela/ui/intranet/communities/${id.value}/${action}`;
const join = useHuvelaCommand<Record<string, never>, { version: number }>('POST', () => endpoint('join'));
const leave = useHuvelaCommand<Record<string, never>, { version: number }>('POST', () => endpoint('leave'));
const decide = useHuvelaCommand<{ personId: string; approve: boolean }, { version: number }>('POST', () => endpoint('decision'));
async function membership(action: 'join' | 'leave', version: number) {
  if (await (action === 'join' ? join : leave).run({}, { expectedVersion: version })) await space.refresh();
}
async function decision(personId: string, approve: boolean, version: number) {
  if (await decide.run({ personId, approve }, { expectedVersion: version })) await space.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-spaces-id"
    width="medium"
  >
    <HuvelaRegion :query="space">
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <header class="flex flex-col gap-2">
            <h2 class="font-heading text-xl font-semibold text-highlighted">
              {{ spaceName(data, t) }}
            </h2>
            <p
              v-if="data.builtIn || data.description"
              class="text-sm"
            >
              {{ data.builtIn ? t('huvela.intranet.spaces.company_description') : data.description }}
            </p>
            <p
              v-if="data.owners.length > 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.intranet.spaces.owned_by', { names: data.owners.map(owner => bylineName(owner, t)).join(', ') }) }}
            </p>
            <UButton
              v-if="data.canAnnounce"
              class="self-start"
              icon="i-lucide-plus"
              :label="t('huvela.intranet.feed.new_announcement')"
              :to="`/huvela/intranet/announcements/new?space=${data.id}`"
            />
          </header>
          <template v-if="data.kind === 'community'">
            <ImansFormError
              v-if="join.message || leave.message || decide.message"
              :message="join.message || leave.message || decide.message || ''"
            />
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="data.state === 'active' && (data.membership === null || data.membership === 'removed' || data.membership === 'invited')"
                :label="t(`huvela.intranet.communities.${data.joinMode === 'open' || data.membership === 'invited' ? 'join' : 'request_join'}`)"
                :loading="join.pending"
                @click="membership('join', data.version)"
              />
              <UButton
                v-if="data.membership === 'member' || data.membership === 'requested'"
                :label="t(`huvela.intranet.communities.${data.membership === 'member' ? 'leave' : 'withdraw'}`)"
                color="neutral"
                variant="outline"
                :loading="leave.pending"
                @click="membership('leave', data.version)"
              />
            </div>
            <ul
              v-if="data.requests.length"
              class="flex flex-col gap-3"
              :aria-label="t('huvela.intranet.communities.requests')"
            >
              <li
                v-for="person in data.requests"
                :key="person.personId"
                class="flex flex-wrap items-center gap-2"
              >
                <span>{{ bylineName(person, t) }}</span>
                <UButton
                  :label="t('huvela.intranet.communities.approve')"
                  :disabled="decide.pending"
                  @click="decision(person.personId, true, data.version)"
                />
                <UButton
                  :label="t('huvela.intranet.communities.decline')"
                  color="neutral"
                  variant="outline"
                  :disabled="decide.pending"
                  @click="decision(person.personId, false, data.version)"
                />
              </li>
            </ul>
            <ul
              v-if="data.members?.length"
              class="flex flex-col gap-2"
              :aria-label="t('huvela.intranet.communities.members')"
            >
              <li
                v-for="person in data.members"
                :key="person.personId"
              >
                {{ bylineName(person, t) }}
              </li>
            </ul>
            <p v-if="!data.canRead">
              {{ t('huvela.intranet.communities.closed_notice') }}
            </p>
          </template>
          <FeedList
            v-if="data.canRead"
            :filter="filter"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
