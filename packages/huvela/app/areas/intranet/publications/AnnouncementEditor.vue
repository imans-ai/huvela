<script setup lang="ts">
/**
 * The announcement editor: the Space (on creation; a Publication never moves), the Issuer it speaks
 * for, category, priority, one text per language with the authoritative one, the Audience and the
 * expiry. Saving keeps a draft; a change of content becomes a new version, and of a published
 * announcement a material or minor one. Publishing is the page's other panel. What it asks of its
 * readers (a Read Confirmation, the common-area flag, a linked Policy Document) is the
 * Announcements group's section. Its images and PDF files are a section of their own, each image
 * with what it shows; a change of them is a change of content.
 */
import { imansRichTextToPlainText } from '@imans/shell/app/utils/richText';
import { computed, ref, watch } from 'vue';
import { type AudienceDraft, AudiencePicker, AudienceSummary, definitionOf, draftAddressesAnyone, draftOf, emptyDraft, useAudienceDescription } from '../../../kernel/audience';
import { useCatalogOptions } from '../../../kernel/catalog';
import { watchScreenData } from '../../../kernel/screens';
import { useSpaces } from '../spaces/queries';
import AnnouncementAsksSection from '../announcements/AnnouncementAsksSection.vue';
import type { AnnouncementAsks } from '../announcements/types';
import AttachmentPicker from './AttachmentPicker.vue';
import SensitiveTextPrompt from './SensitiveTextPrompt.vue';
import { type PickedAttachment, attachmentInputs, keptAttachments } from './attachments';
import IssuerForm from './IssuerForm.vue';
import { localeName, spaceName } from './labels';
import { instantFromLocal, localFromInstant } from './dates';
import { newIdempotencyKey, useAnnouncementCommands, useIssuers } from './queries';
import { type AnnouncementDraft, type AnnouncementInput, type IssuerView, PRIORITIES, type Priority, VARIANT_LOCALES, type VariantLocale } from './types';

const props = withDefaults(defineProps<{
  /** The announcement being edited; none to create one. */
  draft?: AnnouncementDraft | null;
  /** The Space a new announcement goes to (from a Space page). */
  spaceId?: string | null;
}>(), { draft: null, spaceId: null });
const emit = defineEmits<{ saved: [id: string] }>();

const { t, locale } = useI18n();
const formError = ref<string | null>(null);
const submitted = ref(false);
const errors = 'huvela.intranet.publications.errors';
const titleMax = 160;
const bodyMax = 20000;

/** How the Audience is chosen: kept as it is, the Issuer's default, everyone the Space admits, or by criteria. */
type AudienceMode = 'keep' | 'default' | 'everyone' | 'custom';

interface VariantState {
  locale: VariantLocale;
  title: string;
  bodyHtml: string;
}

const space = ref<string>(props.spaceId ?? '');
const issuerId = ref<string>('');
const category = ref<string>('general');
const priority = ref<Priority>('normal');
const commentsOpen = ref(false);
const variants = ref<VariantState[]>([]);
const variantErrors = computed(() => new Map(variants.value.map((variant) => {
  const title = variant.title.trim();
  const body = imansRichTextToPlainText(variant.bodyHtml).trim();
  return [variant.locale, {
    title: !title ? t(`${errors}.title_required`) : title.length > titleMax ? t(`${errors}.title_too_long`, { max: titleMax }) : undefined,
    body: !body ? t(`${errors}.body_required`) : body.length > bodyMax ? t(`${errors}.body_too_long`, { max: bodyMax }) : undefined,
  }] as const;
})));
const authoritative = ref<VariantLocale>('pt-br');
const audienceMode = ref<AudienceMode>('default');
const audience = ref<AudienceDraft>(emptyDraft());
const expires = ref('');
const changeKind = ref<'material' | 'minor'>('material');
const changeNote = ref('');
const NO_ASKS: AnnouncementAsks = { confirmationRequired: false, dueDays: null, enrolment: 'due_date', commonArea: false, policyId: null };
const asks = ref<AnnouncementAsks>(NO_ASKS);
const files = ref<PickedAttachment[]>([]);
const showsChildren = ref(false);
const identifiable = ref(false);
const authorized = ref(false);
const authorizationReference = ref('');
const authorizationDocument = ref('');
const issuerFormOpen = ref(false);
let idempotencyKey = newIdempotencyKey();

const firstLocale = (): VariantLocale => (VARIANT_LOCALES as readonly string[]).includes(locale.value) ? locale.value as VariantLocale : 'pt-br';

function reset() {
  const draft = props.draft;
  issuerId.value = draft?.issuer.id ?? '';
  category.value = draft?.category ?? 'general';
  priority.value = draft?.priority ?? 'normal';
  commentsOpen.value = draft?.commentsOpen ?? false;
  variants.value = draft
    ? draft.variants.map(item => ({ locale: item.locale as VariantLocale, title: item.title, bodyHtml: item.bodyHtml }))
    : [{ locale: firstLocale(), title: '', bodyHtml: '' }];
  authoritative.value = (draft?.authoritativeLocale ?? firstLocale()) as VariantLocale;
  audienceMode.value = draft ? (draft.audienceVersion ? 'keep' : 'everyone') : 'default';
  audience.value = emptyDraft();
  expires.value = localFromInstant(draft?.expiresAt ?? null);
  changeKind.value = 'material';
  changeNote.value = '';
  asks.value = draft?.asks ?? NO_ASKS;
  files.value = keptAttachments(draft?.attachments ?? []);
  showsChildren.value = draft?.showsChildren ?? false;
  identifiable.value = Boolean(draft?.imageAuthorization);
  authorized.value = identifiable.value;
  authorizationReference.value = draft?.imageAuthorization?.reference ?? '';
  authorizationDocument.value = draft?.imageAuthorization?.documentId ?? '';
  formError.value = null;
  submitted.value = false;
  idempotencyKey = newIdempotencyKey();
}
watch(() => props.draft, reset, { immediate: true });

const spaces = useSpaces({ view: 'mine' });
const issuers = useIssuers();
const spaceItems = computed(() => [
  ...(spaces.data?.items ?? []).filter(item => item.canAnnounce && item.kind !== 'welcome').map(item => ({ value: item.id, label: spaceName(item, t) })),
  ...(issuers.data?.length ? [{ value: 'welcome', label: t('huvela.intranet.welcome.title') }] : []),
]);
watchScreenData(() => spaceItems.value, (items) => {
  if (!props.draft && !space.value && items[0]) space.value = items[0].value;
});
const chosenSpace = computed(() => (props.draft ? props.draft.space : spaces.data?.items.find(item => item.id === space.value)) ?? null);
const allowsComments = computed(() => space.value !== 'welcome' && chosenSpace.value?.kind !== 'welcome' && chosenSpace.value?.kind !== 'representatives_board');

const issuerItems = computed(() => {
  const own = (issuers.data ?? []).map(item => ({ value: item.id, label: item.name }));
  const current = props.draft?.issuer;
  return current && !own.some(item => item.value === current.id) ? [{ value: current.id, label: current.name }, ...own] : own;
});
/** A Space owner speaks in the bound unit's name and picks no Issuer. */
const picksIssuer = computed(() => props.draft ? props.draft.authority === 'communicator' : (issuers.data ?? []).length > 0 || chosenSpace.value?.builtIn === true);
async function issuerSaved(issuer: IssuerView) {
  issuerId.value = issuer.id;
  await issuers.refresh();
}

const categories = useCatalogOptions('intranet.announcement_category');
const priorityItems = computed(() => PRIORITIES.map(value => ({
  value,
  label: t(`huvela.intranet.publications.priorities.${value}`),
  description: t(`huvela.intranet.publications.priorities.${value}_help`),
})));
const freeLocales = computed(() => VARIANT_LOCALES.filter(item => !variants.value.some(variant => variant.locale === item)));
const authoritativeItems = computed(() => variants.value.map(item => ({ value: item.locale, label: localeName(item.locale, t) })));
function addVariant(value: VariantLocale) {
  variants.value = [...variants.value, { locale: value, title: '', bodyHtml: '' }];
}
function removeVariant(value: VariantLocale) {
  variants.value = variants.value.filter(item => item.locale !== value);
  if (authoritative.value === value && variants.value[0]) authoritative.value = variants.value[0].locale;
}

const kept = useAudienceDescription(() => (audienceMode.value === 'keep' ? props.draft?.audienceVersion ?? null : null));
const keptAudience = computed(() => kept.value);
const audienceItems = computed(() => [
  ...(props.draft?.audienceVersion ? [{ value: 'keep' as const, label: t('huvela.intranet.publications.audience.keep') }] : []),
  ...(!props.draft ? [{ value: 'default' as const, label: t('huvela.intranet.publications.audience.default') }] : []),
  { value: 'everyone' as const, label: t('huvela.intranet.publications.audience.everyone') },
  { value: 'custom' as const, label: t('huvela.intranet.publications.audience.custom') },
]);
function changeAudience() {
  if (kept.value) audience.value = draftOf(kept.value);
  audienceMode.value = 'custom';
}

const changeKindItems = computed(() => (['material', 'minor'] as const).map(value => ({
  value,
  label: t(`huvela.intranet.publications.change_kinds.${value}`),
  description: t(`huvela.intranet.publications.change_kinds.${value}_help`),
})));

const { create, save } = useAnnouncementCommands(() => props.draft?.id ?? null);
const pending = computed(() => create.pending || save.pending);
const published = computed(() => props.draft?.publishedNumber !== null && props.draft?.publishedNumber !== undefined);

function audienceInput(): { audience?: unknown } {
  if (audienceMode.value === 'everyone') return { audience: null };
  if (audienceMode.value === 'custom') return { audience: definitionOf(audience.value) };
  return {};
}

async function onSubmit() {
  formError.value = null;
  submitted.value = true;
  if ([...variantErrors.value.values()].some(error => error.title || error.body)) return;
  if (audienceMode.value === 'custom' && !draftAddressesAnyone(audience.value)) {
    formError.value = t('huvela.intranet.publications.audience.empty');
    return;
  }
  const input: AnnouncementInput = {
    ...(props.draft ? {} : space.value === 'welcome' ? { welcomeVisible: true } : { spaceId: space.value || null }),
    ...(picksIssuer.value && issuerId.value ? { issuerId: issuerId.value } : {}),
    category: category.value,
    priority: priority.value,
    commentsOpen: allowsComments.value && commentsOpen.value,
    authoritativeLocale: authoritative.value,
    variants: variants.value.map(item => ({ locale: item.locale, title: item.title, bodyHtml: item.bodyHtml })),
    ...audienceInput(),
    expiresAt: instantFromLocal(expires.value),
    ...(published.value ? { changeKind: changeKind.value, changeNote: changeNote.value.trim() || null } : {}),
    readConfirmation: { required: asks.value.confirmationRequired, dueDays: asks.value.dueDays, enrolment: asks.value.enrolment },
    commonArea: asks.value.commonArea,
    policyId: asks.value.policyId,
    attachments: attachmentInputs(files.value),
    showsChildren: showsChildren.value,
    showsIdentifiablePeople: identifiable.value,
    imageAuthorization: (identifiable.value || showsChildren.value) && authorized.value
      ? { reference: authorizationReference.value.trim() || null, documentId: authorizationDocument.value.trim() || null }
      : null,
  };
  const saved = props.draft
    ? await save.run(input, { expectedVersion: props.draft.version })
    : await create.run(input, { idempotencyKey });
  if (!saved) {
    formError.value = (props.draft ? save.message : create.message) ?? null;
    return;
  }
  emit('saved', saved.id);
}
</script>

<template>
  <form
    class="flex flex-col gap-6"
    @submit.prevent="onSubmit"
  >
    <ImansFormError
      v-if="formError"
      :message="formError"
    />
    <ImansFormSection :title="t('huvela.intranet.publications.editor.where')">
      <UFormField
        v-if="!draft"
        name="spaceId"
        :label="t('huvela.intranet.publications.fields.space')"
        :description="t('huvela.intranet.publications.editor.space_help')"
        required
      >
        <USelect
          v-model="space"
          class="w-full"
          :items="spaceItems"
        />
      </UFormField>
      <p
        v-else
        class="text-sm"
      >
        {{ t('huvela.intranet.publications.editor.in_space', { space: spaceName(draft.space, t) }) }}
      </p>
      <div
        v-if="picksIssuer"
        class="flex flex-col gap-2"
      >
        <UFormField
          name="issuerId"
          :label="t('huvela.intranet.publications.fields.issuer')"
          :description="t('huvela.intranet.publications.editor.issuer_help')"
          required
        >
          <USelect
            v-model="issuerId"
            class="w-full"
            :items="issuerItems"
            :disabled="published"
          />
        </UFormField>
        <UButton
          v-if="!published"
          class="self-start"
          color="neutral"
          variant="outline"
          icon="i-lucide-plus"
          :label="t('huvela.intranet.publications.issuer_form.title')"
          @click="issuerFormOpen = true"
        />
      </div>
      <p
        v-else
        class="text-sm text-muted"
      >
        {{ t('huvela.intranet.publications.editor.unit_issuer') }}
      </p>
    </ImansFormSection>

    <ImansFormSection :title="t('huvela.intranet.publications.editor.what')">
      <UFormField
        name="category"
        :label="t('huvela.intranet.publications.fields.category')"
        required
      >
        <USelect
          v-model="category"
          class="w-full"
          :items="categories.options.value"
        />
      </UFormField>
      <UFormField
        name="priority"
        :label="t('huvela.intranet.publications.fields.priority')"
        required
      >
        <URadioGroup
          v-model="priority"
          :items="priorityItems"
        />
      </UFormField>
      <div
        v-for="variant in variants"
        :key="variant.locale"
        class="flex flex-col gap-3 rounded-md border border-default p-4"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="font-medium">{{ localeName(variant.locale, t) }}</span>
          <UButton
            v-if="variants.length > 1"
            color="neutral"
            variant="ghost"
            icon="i-lucide-x"
            :label="t('huvela.intranet.publications.editor.remove_language')"
            @click="removeVariant(variant.locale)"
          />
        </div>
        <UFormField
          :name="`variants.${variant.locale}.title`"
          :label="t('huvela.intranet.publications.fields.title')"
          :error="submitted ? variantErrors.get(variant.locale)?.title : undefined"
          required
        >
          <UInput
            v-model="variant.title"
            class="w-full"
            :lang="variant.locale"
          />
        </UFormField>
        <UFormField
          :name="`variants.${variant.locale}.bodyHtml`"
          :label="t('huvela.intranet.publications.fields.body')"
          :error="submitted ? variantErrors.get(variant.locale)?.body : undefined"
          required
        >
          <ImansRichText
            v-model="variant.bodyHtml"
            :max-length="bodyMax"
          />
        </UFormField>
      </div>
      <div class="flex flex-wrap items-end gap-3">
        <UFormField
          v-if="variants.length > 1"
          name="authoritativeLocale"
          :label="t('huvela.intranet.publications.fields.authoritative')"
          :description="t('huvela.intranet.publications.editor.authoritative_help')"
        >
          <USelect
            v-model="authoritative"
            :items="authoritativeItems"
          />
        </UFormField>
        <UButton
          v-for="free in freeLocales"
          :key="free"
          color="neutral"
          variant="outline"
          icon="i-lucide-languages"
          :label="t('huvela.intranet.publications.editor.add_language', { language: localeName(free, t) })"
          @click="addVariant(free)"
        />
      </div>
    </ImansFormSection>

    <SensitiveTextPrompt :texts="variants.flatMap(item => [item.title, item.bodyHtml])" />

    <ImansFormSection
      :title="t('huvela.intranet.publications.attachments.title')"
      :description="t('huvela.intranet.publications.attachments.editor_help')"
    >
      <AttachmentPicker
        v-model="files"
        alt-text-required
      />
      <UCheckbox
        v-model="identifiable"
        :label="t('huvela.intranet.publications.image_policy.identifiable')"
      />
      <UCheckbox
        v-model="showsChildren"
        :label="t('huvela.intranet.publications.image_policy.children')"
        :description="t('huvela.intranet.publications.image_policy.children_help')"
      />
      <template v-if="identifiable || showsChildren">
        <UCheckbox
          v-model="authorized"
          :label="t('huvela.intranet.publications.image_policy.authorized')"
        />
        <UFormField
          name="imageAuthorization.reference"
          :label="t('huvela.intranet.publications.image_policy.reference')"
        >
          <UInput
            v-model="authorizationReference"
            :maxlength="500"
          />
        </UFormField>
        <UFormField
          name="imageAuthorization.documentId"
          :label="t('huvela.intranet.publications.image_policy.document_id')"
        >
          <UInput v-model="authorizationDocument" />
        </UFormField>
      </template>
    </ImansFormSection>

    <ImansFormSection :title="t('huvela.intranet.publications.editor.who')">
      <URadioGroup
        v-model="audienceMode"
        :items="audienceItems"
      />
      <template v-if="audienceMode === 'keep'">
        <AudienceSummary
          v-if="keptAudience"
          :audience="keptAudience"
        />
        <UButton
          class="self-start"
          color="neutral"
          variant="outline"
          icon="i-lucide-pencil"
          :label="t('huvela.intranet.publications.audience.change')"
          @click="changeAudience()"
        />
      </template>
      <AudiencePicker
        v-if="audienceMode === 'custom'"
        v-model="audience"
      />
      <p class="text-sm text-muted">
        {{ t('huvela.intranet.publications.audience.never_authorises') }}
      </p>
    </ImansFormSection>

    <AnnouncementAsksSection
      v-model="asks"
      :published="published"
    />

    <UCheckbox
      v-if="allowsComments"
      v-model="commentsOpen"
      :label="t('huvela.intranet.publications.editor.allow_comments')"
      :description="t('huvela.intranet.publications.editor.allow_comments_help')"
    />

    <ImansFormSection :title="t('huvela.intranet.publications.editor.when')">
      <UFormField
        name="expiresAt"
        :label="t('huvela.intranet.publications.fields.expires_at')"
        :description="t('huvela.intranet.publications.editor.expires_help')"
      >
        <UInput
          v-model="expires"
          type="datetime-local"
        />
      </UFormField>
      <template v-if="published">
        <UFormField
          name="changeKind"
          :label="t('huvela.intranet.publications.fields.change_kind')"
        >
          <URadioGroup
            v-model="changeKind"
            :items="changeKindItems"
          />
        </UFormField>
        <UFormField
          name="changeNote"
          :label="t('huvela.intranet.publications.fields.change_note')"
        >
          <UInput
            v-model="changeNote"
            class="w-full"
          />
        </UFormField>
      </template>
    </ImansFormSection>

    <div class="flex flex-wrap gap-2">
      <UButton
        type="submit"
        icon="i-lucide-save"
        :loading="pending"
        :label="draft ? t('huvela.intranet.publications.editor.save') : t('huvela.intranet.publications.editor.create')"
      />
    </div>
    <IssuerForm
      v-model:open="issuerFormOpen"
      @saved="issuerSaved"
    />
  </form>
</template>
