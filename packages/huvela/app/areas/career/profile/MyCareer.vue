<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import CareerConversations from '../conversations/CareerConversations.vue';
import CareerPostings from '../eligibility/CareerPostings.vue';
import MyOpportunities from '../opportunities/MyOpportunities.vue';
import MyPromotions from '../promotions/MyPromotions.vue';
import ExploreCareer from '../possibilities/ExploreCareer.vue';

const { t } = useI18n();
const route = useRoute();
type Part = 'aspiration' | 'interests' | 'mobility';
type Audience = 'manager' | 'hr';
type Relocation = 'no' | 'named_places' | 'open';
type Direction = 'leadership' | 'specialist' | 'lateral' | 'broaden' | 'stay';
interface CareerProfile {
  version: number;
  stale: boolean;
  aspiration: string | null;
  mobility: { relocation: Relocation; places?: string[]; openToOpportunities: boolean | 'unknown' } | null;
  interests: { id: string; target: { kind: string; ref: string }; note?: string; state: string }[];
  sharing: { manager: Partial<Record<Part, string>>; hr: Partial<Record<Part, boolean>> };
}
interface CareerLens { profile: CareerProfile | null; relationships: { relationshipId: string; managerPersonId: string | null }[] }

const query = useHuvelaQuery<CareerLens>('/api/huvela/ui/career/my-career', { isEmpty: data => !data.relationships.length });
const relationshipId = computed(() => query.data?.relationships[0]?.relationshipId ?? '');
const manager = computed(() => query.data?.relationships[0]?.managerPersonId ?? null);
const current = computed(() => query.data?.profile);
const tabs = computed(() => [
  ...['profile', 'explore', 'postings', 'conversations'].map(value => ({ value, label: t(`huvela.career_profile.tabs.${value}`) })),
  { value: 'promotions', label: t('huvela.career_promotions.title') },
]);
const tab = ref(route.query.posting ? 'postings' : 'profile');
const aspiration = ref('');
const relocation = ref<Relocation>('no');
const places = ref('');
const open = ref(false);
const direction = ref<Direction>();
const directions: Direction[] = ['leadership', 'specialist', 'lateral', 'broaden', 'stay'];
const parts: Part[] = ['aspiration', 'interests', 'mobility'];
const audiences: Audience[] = ['manager', 'hr'];
watch(current, (row) => {
  aspiration.value = row?.aspiration ?? '';
  relocation.value = row?.mobility?.relocation ?? 'no';
  places.value = row?.mobility?.places?.join(', ') ?? '';
  open.value = row?.mobility?.openToOpportunities === true;
}, { immediate: true });

const save = useHuvelaCommand<{ relationshipId: string; aspiration: string; mobility: { relocation: Relocation; places?: string[]; openToOpportunities: boolean }; interest?: { target: { kind: 'direction'; ref: Direction } } }, unknown>('POST', '/api/huvela/ui/career/profile');
const sharing = useHuvelaCommand<{ relationshipId: string; part: Part; audience: Audience; enabled: boolean }, unknown>('POST', '/api/huvela/ui/career/share');
const confirm = useHuvelaCommand<{ relationshipId: string; interestId: string; accept: boolean }, unknown>('POST', '/api/huvela/ui/career/confirm-interest');
const version = () => ({ expectedVersion: current.value?.version ?? 0 });
async function submit() {
  const listed = places.value.split(',').map(place => place.trim()).filter(Boolean);
  const mobility = { relocation: relocation.value, openToOpportunities: open.value, places: relocation.value === 'named_places' ? listed : undefined };
  if (await save.run({ relationshipId: relationshipId.value, aspiration: aspiration.value, mobility,
    interest: direction.value ? { target: { kind: 'direction', ref: direction.value } } : undefined }, version())) {
    direction.value = undefined;
    await query.refresh();
  }
}
function enabled(part: Part, audience: Audience) {
  return !!current.value?.sharing[audience][part];
}
async function changeShare(part: Part, audience: Audience) {
  if (await sharing.run({ relationshipId: relationshipId.value, part, audience, enabled: !enabled(part, audience) }, version())) await query.refresh();
}
async function confirmInterest(interestId: string, accept: boolean) {
  if (await confirm.run({ relationshipId: relationshipId.value, interestId, accept }, version())) await query.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-route', title: t('huvela.career_profile.empty') }"
  >
    <UTabs
      v-model="tab"
      :items="tabs"
      :content="false"
    />
    <div
      v-if="tab === 'profile'"
      class="space-y-6"
    >
      <p>{{ t('huvela.career_profile.private') }}</p>
      <p v-if="current?.stale">
        {{ t('huvela.career_profile.stale') }}
      </p>
      <UForm
        :state="{ aspiration, relocation, places }"
        class="space-y-4"
        @submit="submit"
      >
        <UFormField
          name="aspiration"
          :label="t('huvela.career_profile.parts.aspiration')"
        >
          <UTextarea
            v-model="aspiration"
            class="w-full"
            :maxlength="4000"
          />
        </UFormField>
        <UFormField :label="t('huvela.career_profile.parts.interests')">
          <USelect
            v-model="direction"
            :items="directions.map((value) => ({ value, label: t(`huvela.career_profile.directions.${value}`) }))"
            :placeholder="t('huvela.career_profile.add_interest')"
          />
        </UFormField>
        <UFormField
          name="relocation"
          :label="t('huvela.career_profile.parts.mobility')"
        >
          <USelect
            v-model="relocation"
            :items="(['no', 'named_places', 'open'] as const).map((value) => ({ value, label: t(`huvela.career_profile.relocation.${value}`) }))"
          />
        </UFormField>
        <UFormField
          v-if="relocation === 'named_places'"
          name="places"
          :label="t('huvela.career_profile.places')"
        >
          <UInput
            v-model="places"
            class="w-full"
          />
        </UFormField>
        <USwitch
          v-model="open"
          :label="t('huvela.career_profile.open')"
        />
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
        <UButton
          type="submit"
          class="min-h-16"
          :loading="save.pending"
          :label="t('huvela.career_profile.save')"
        />
      </UForm>
      <ul
        v-if="current?.interests.length"
        class="space-y-3"
      >
        <li
          v-for="interest in current.interests.filter((item) => item.state !== 'withdrawn')"
          :key="interest.id"
        >
          {{ interest.target.kind === 'direction' ? t(`huvela.career_profile.directions.${interest.target.ref}`) : interest.note ?? t('huvela.career_profile.parts.interests') }}
          <div
            v-if="interest.state === 'proposed'"
            class="flex flex-wrap gap-2"
          >
            <UButton
              class="min-h-16"
              :loading="confirm.pending"
              :label="t('huvela.career_profile.confirm')"
              @click="confirmInterest(interest.id, true)"
            />
            <UButton
              class="min-h-16"
              variant="outline"
              :disabled="confirm.pending"
              :label="t('huvela.career_profile.decline')"
              @click="confirmInterest(interest.id, false)"
            />
          </div>
        </li>
      </ul>
      <ImansFormError
        v-if="confirm.message || sharing.message"
        :message="confirm.message ?? sharing.message ?? ''"
      />
      <fieldset
        v-if="current"
        class="space-y-3"
      >
        <legend>{{ t('huvela.career_profile.sharing') }}</legend>
        <div
          v-for="part in parts"
          :key="part"
          class="space-y-2"
        >
          <h3>{{ t(`huvela.career_profile.parts.${part}`) }}</h3>
          <USwitch
            v-for="audience in audiences"
            :key="audience"
            :model-value="enabled(part, audience)"
            :disabled="sharing.pending || (audience === 'manager' && !manager)"
            :label="t(`huvela.career_profile.audiences.${audience}`)"
            @update:model-value="changeShare(part, audience)"
          />
        </div>
      </fieldset>
    </div>
    <ExploreCareer
      v-else-if="tab === 'explore' && relationshipId"
      :relationship-id="relationshipId"
    />
    <div
      v-else-if="tab === 'postings' && relationshipId"
      class="space-y-6"
    >
      <MyOpportunities :relationship-id="relationshipId" />
      <CareerPostings :relationship-id="relationshipId" />
    </div>
    <MyPromotions
      v-else-if="tab === 'promotions' && relationshipId"
      :relationship-id="relationshipId"
    />
    <CareerConversations
      v-else-if="tab === 'conversations' && relationshipId"
      :relationship-id="relationshipId"
      :manager-id="manager"
    />
  </HuvelaRegion>
</template>
