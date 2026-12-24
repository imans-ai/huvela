<script setup lang="ts">
import { reactive } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

defineOptions({ name: 'RecruitingReferrals' });

const { t } = useI18n();
const key = 'huvela.recruiting.intake';
const base = '/api/huvela/ui/recruiting/referrals';
const query = useHuvelaQuery<{ id: string; status: string }[]>(base, { isEmpty: rows => rows.length === 0 });
const postings = useHuvelaQuery<{ versionId: string; title: string }[]>('/api/huvela/ui/recruiting/internal-postings');
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', base);
const form = reactive({ name: '', email: '', phone: '', note: '', agreed: false, postingVersionId: undefined as string | undefined });

async function submit() {
  if (!await command.run({ ...form, channel: 'referral' }, { idempotencyKey: crypto.randomUUID() })) return;
  Object.assign(form, { name: '', email: '', phone: '', note: '', agreed: false, postingVersionId: undefined });
  await query.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <h2>{{ t(`${key}.referrals`) }}</h2>
    <UForm
      :state="form"
      class="flex flex-col gap-3"
      @submit="submit"
    >
      <UFormField :label="t(`${key}.sheet.name`)">
        <UInput v-model="form.name" />
      </UFormField>
      <UFormField :label="t(`${key}.sheet.email`)">
        <UInput
          v-model="form.email"
          type="email"
        />
      </UFormField>
      <UFormField :label="t(`${key}.sheet.phone`)">
        <UInput
          v-model="form.phone"
          type="tel"
        />
      </UFormField>
      <UFormField :label="t(`${key}.sheet.opening_number`)">
        <USelect
          v-model="form.postingVersionId"
          :items="(postings.data ?? []).map((item) => ({ value: item.versionId, label: item.title }))"
          :placeholder="t(`${key}.any_opening`)"
        />
      </UFormField>
      <UFormField :label="t(`${key}.note`)">
        <UTextarea v-model="form.note" />
      </UFormField>
      <UCheckbox
        v-model="form.agreed"
        :label="t(`${key}.agreed`)"
      />
      <UButton
        type="submit"
        class="self-start"
        :disabled="!form.agreed || !form.name.trim() || !(form.email.trim() || form.phone.trim())"
        :loading="command.pending"
        :label="t(`${key}.refer`)"
      />
      <ImansFormError
        v-if="command.message"
        :message="command.message"
      />
    </UForm>
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-inbox', title: t(`${key}.empty`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="flex min-h-16 items-center"
          >
            <UBadge :label="t(`${key}.states.${row.status}`)" />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
