<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useAccess } from '../../../kernel/access';

interface Group { id: string; name: string; code: string; version: number }
interface Environment { id: string; name: string; description: string; establishmentId: string }
interface Version { id: string; activities: string; hazards: { code: string }[] }
interface Proposal { groupId: string; groupVersionId: string }
interface Review { id: string; personName: string | null; state: string; effectiveOn: string; version: number; proposals: Proposal[] }
const props = defineProps<{ mode: 'groups' | 'environments' | 'reviews' | 'overview'; groupId?: string }>();
const { t } = useI18n();
const access = useAccess();
const path = '/api/huvela/ui/safety';
const register = useHuvelaQuery<{ groups: Group[]; environments: Environment[]; versions: Version[] }>(`${path}/register`, {
  query: () => ({ groupId: props.groupId }),
  isEmpty: data => props.groupId ? !data.versions.length : props.mode === 'environments' ? !data.environments.length : !data.groups.length,
});
const reviews = useHuvelaQuery<Review[]>(`${path}/reviews`, { isEmpty: rows => !rows.length });
const form = reactive({ establishmentId: '', name: '', description: '', from: '' });
const draft = ref(false);
const selected = ref<Review | null>(null);
const profileInput = reactive({ establishmentId: '', date: '' });
const profile = useHuvelaQuery<{ riskGrade: number | null; riskStatus: string }>(`${path}/profile`, {
  query: () => ({ establishmentId: profileInput.establishmentId || undefined, date: profileInput.date || undefined }),
});
const save = useHuvelaCommand<typeof form, Environment>('POST', `${path}/environments`);
const confirm = useHuvelaCommand<{ reviewId: string; decisions: (Proposal & { action: 'confirm' })[] }, { id: string }>('POST', `${path}/reviews`);
const revision = reactive({ groupVersionId: '', date: '' });
const preview = useHuvelaQuery<{ affected: string[]; added: string[]; removed: string[] }>(`${path}/revisions`, {
  query: () => ({ groupId: props.groupId, groupVersionId: revision.groupVersionId || undefined, date: revision.date || undefined }),
});
const publish = useHuvelaCommand<{ groupId: string; groupVersionId: string; date: string }, { id: string }>('POST', `${path}/revisions`);
async function publishRevision(group: Group) {
  if (!await publish.run({ ...revision, groupId: group.id }, { expectedVersion: group.version })) return;
  revision.groupVersionId = '';
  revision.date = '';
  await register.refresh();
}
const empty = computed(() => ({ icon: 'i-lucide-hard-hat', title: t('huvela.safety.register.empty_title'), description: t('huvela.safety.register.empty_description') }));
async function saveEnvironment() {
  if (!await save.run({ ...form })) return;
  draft.value = false;
  await register.refresh();
}
async function confirmReview(review: Review) {
  if (!await confirm.run({ reviewId: review.id, decisions: review.proposals.map(proposal => ({ ...proposal, action: 'confirm' })) }, { expectedVersion: review.version })) return;
  selected.value = null;
  await reviews.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div
      v-if="mode === 'overview' || (mode === 'groups' && !groupId)"
      class="flex flex-wrap gap-2"
    >
      <UButton
        v-if="mode === 'overview'"
        to="/huvela/safety/exposure"
        variant="outline"
      >
        {{ t('huvela.safety.nav.exposure') }}
      </UButton>
      <UButton
        to="/huvela/safety/exposure/environments"
        variant="outline"
      >
        {{ t('huvela.safety.breadcrumbs.environments') }}
      </UButton>
      <UButton
        to="/huvela/safety/exposure/reviews"
        variant="outline"
      >
        {{ t('huvela.safety.breadcrumbs.exposure_reviews') }}
      </UButton>
    </div>
    <HuvelaRegion
      v-if="mode === 'reviews'"
      :query="reviews"
      :empty="empty"
    >
      <template #default="{ data }">
        <ul
          class="flex flex-col divide-y divide-default"
          role="list"
        >
          <li
            v-for="row in data"
            :key="row.id"
            class="flex flex-col gap-2 py-3"
          >
            <strong v-if="row.personName">{{ row.personName }}</strong>
            <span>{{ row.effectiveOn }} · {{ t(`huvela.safety.register.${row.state}`) }}</span>
            <UButton
              v-if="access.mayUse('huvela.safety.exposure_manage') && ['open', 'proposed'].includes(row.state)"
              class="self-start"
              variant="outline"
              @click="selected = row"
            >
              {{ t('huvela.safety.register.confirm') }}
            </UButton>
            <div
              v-if="selected?.id === row.id"
              class="flex flex-col gap-2"
            >
              <span
                v-for="proposal in row.proposals"
                :key="proposal.groupId"
              >{{ register.data?.groups.find((group) => group.id === proposal.groupId)?.name }}</span>
              <UButton
                class="self-start"
                :loading="confirm.pending"
                @click="confirmReview(row)"
              >
                {{ t('huvela.safety.register.save') }}
              </UButton>
              <ImansFormError
                v-if="confirm.message"
                :message="confirm.message"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <template v-else>
      <UButton
        v-if="mode === 'environments' && access.mayOpen('huvela.safety.exposure_manage')"
        class="self-start"
        @click="draft = !draft"
      >
        {{ t('huvela.safety.register.add_environment') }}
      </UButton>
      <UForm
        v-if="draft"
        :state="form"
        class="flex flex-col gap-3"
        @submit="saveEnvironment"
      >
        <UFormField :label="t('huvela.safety.register.establishment')">
          <UInput
            v-model="form.establishmentId"
            required
          />
        </UFormField>
        <UFormField :label="t('huvela.safety.register.name')">
          <UInput
            v-model="form.name"
            required
          />
        </UFormField>
        <UFormField :label="t('huvela.safety.register.description')">
          <UTextarea
            v-model="form.description"
            required
          />
        </UFormField>
        <UFormField :label="t('huvela.safety.register.effective')">
          <UInput
            v-model="form.from"
            type="date"
            required
          />
        </UFormField>
        <UButton
          type="submit"
          class="self-start"
          :loading="save.pending"
        >
          {{ t('huvela.safety.register.save') }}
        </UButton>
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
      </UForm>
      <HuvelaRegion
        :query="register"
        :empty="empty"
      >
        <template #default="{ data }">
          <template v-if="mode === 'overview'">
            <ImansSectionHeader :title="t('huvela.safety.register.profile')" />
            <UFormField :label="t('huvela.safety.register.establishment')">
              <USelect
                v-model="profileInput.establishmentId"
                :items="data.environments.filter((row, i, all) => all.findIndex((other) => other.establishmentId === row.establishmentId) === i).map((row) => ({ label: row.name, value: row.establishmentId }))"
              />
            </UFormField>
            <UFormField :label="t('huvela.safety.register.effective')">
              <UInput
                v-model="profileInput.date"
                type="date"
              />
            </UFormField>
            <HuvelaRegion
              v-if="profileInput.establishmentId && profileInput.date"
              :query="profile"
              :empty="empty"
            >
              <template #default="{ data: record }">
                {{ record.riskGrade === null ? t(`huvela.safety.register.${record.riskStatus}`) : t('huvela.safety.register.risk_grade', { grade: record.riskGrade }) }}
              </template>
            </HuvelaRegion>
          </template>
          <ul
            class="flex flex-col divide-y divide-default"
            role="list"
          >
            <template v-if="mode === 'environments'">
              <li
                v-for="row in data.environments"
                :key="row.id"
                class="flex flex-col py-3"
              >
                <strong>{{ row.name }}</strong><span>{{ row.description }}</span>
              </li>
            </template>
            <template v-else-if="groupId">
              <li
                v-for="row in data.versions"
                :key="row.id"
                class="py-3"
              >
                <strong>{{ row.activities }}</strong>
                <ul role="list">
                  <li
                    v-for="hazard in row.hazards"
                    :key="hazard.code"
                  >
                    {{ hazard.code }}
                  </li>
                </ul>
                <UButton
                  v-if="access.mayUse('huvela.safety.exposure_manage') && revision.groupVersionId !== row.id"
                  variant="outline"
                  @click="revision.groupVersionId = row.id"
                >
                  {{ t('huvela.safety.register.preview_revision') }}
                </UButton>
                <template v-if="revision.groupVersionId === row.id && data.groups[0]">
                  <UFormField :label="t('huvela.safety.register.effective')">
                    <UInput
                      v-model="revision.date"
                      type="date"
                    />
                  </UFormField>
                  <HuvelaRegion
                    v-if="revision.date"
                    :query="preview"
                    :empty="empty"
                  >
                    <template #default="{ data: change }">
                      <p>{{ t('huvela.safety.register.affected', change.affected.length) }}</p>
                      <p>{{ t('huvela.safety.register.added') }}: {{ change.added.join(', ') }}</p>
                      <p>{{ t('huvela.safety.register.removed') }}: {{ change.removed.join(', ') }}</p>
                      <UButton
                        :loading="publish.pending"
                        @click="publishRevision(data.groups[0])"
                      >
                        {{ t('huvela.safety.register.publish_revision') }}
                      </UButton>
                      <ImansFormError
                        v-if="publish.message"
                        :message="publish.message"
                      />
                    </template>
                  </HuvelaRegion>
                </template>
              </li>
            </template>
            <template v-else-if="mode === 'groups'">
              <li
                v-for="row in data.groups"
                :key="row.id"
              >
                <NuxtLink
                  :to="`/huvela/safety/exposure/groups/${row.id}`"
                  class="flex min-h-16 items-center hover:underline"
                >{{ row.name }}</NuxtLink>
              </li>
            </template>
          </ul>
        </template>
      </HuvelaRegion>
    </template>
  </div>
</template>
