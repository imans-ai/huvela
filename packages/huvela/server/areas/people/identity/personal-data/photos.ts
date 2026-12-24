import { and, eq, inArray } from 'drizzle-orm';
import { type SubjectAuthorizer, issuedAttachedImages, readAttachedImage } from '../../../../kernel/documents';
import { HuvelaError } from '../../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { directoryVisiblePeople } from '../../directory';
import { readAboutPersons } from '../persons/reach';
import { peoplePerson } from '../persons/schema';
import { PROFILE_PHOTO_TYPE, profilePhotoKind } from './kinds';
import { peopleProfile } from './schema';

/** Only published, current, issued images attached to their own Person. Call with visible ids only. */
async function publishedPhotos(ctx: OperationContext, personIds: readonly Id[]) {
  if (personIds.length === 0) return [];
  const profiles = await ctx.tx.select({ personId: peopleProfile.personId, documentId: peopleProfile.photoDocumentId, publication: peopleProfile.publication })
    .from(peopleProfile).where(and(eq(peopleProfile.organizationId, ctx.organization.id), inArray(peopleProfile.personId, personIds)));
  const byDocument = new Map(profiles.flatMap(row => row.documentId && row.publication.photo === true ? [[row.documentId, row.personId] as const] : []));
  return attachedPhotos(ctx, byDocument);
}

async function attachedPhotos(ctx: OperationContext, byDocument: ReadonlyMap<Id, Id>) {
  const images = await issuedAttachedImages(ctx, { kind: profilePhotoKind, type: PROFILE_PHOTO_TYPE, documentIds: [...byDocument.keys()] });
  return images.flatMap(image => image.subjectId && byDocument.get(image.documentId) === image.subjectId ? [{ ...image, personId: image.subjectId }] : []);
}

export const publishedProfilePhotos = {
  id: 'people.profile-photos',
  async published(ctx: OperationContext, { personIds }: { readonly personIds: readonly Id[] }) {
    const visible = await directoryVisiblePeople(ctx, personIds);
    return new Map((await publishedPhotos(ctx, visible)).map(photo => [photo.personId, { photoUrl: `/api/huvela/ui/people/directory/photos/${photo.personId}` }]));
  },
};

/** Document Grants alone never open a profile photo; the profile's own access rules decide. */
export const authorizeProfilePhoto: SubjectAuthorizer = async (ctx, { subjectId, documentId, action }) => {
  if (action !== 'download') return 'denied';
  const visible = await directoryVisiblePeople(ctx, [subjectId]);
  if ((await publishedPhotos(ctx, visible)).some(photo => photo.documentId === documentId)) return 'allowed';
  return (await staffPhotos(ctx, [subjectId])).some(photo => photo.documentId === documentId) ? 'allowed' : 'denied';
};

/** Recheck visibility and publication when the browser opens a previously projected URL. */
export const profilePhoto = defineQuery('people.profilePhoto', async (ctx, input: { personId: Id }) => {
  const [photo] = await publishedPhotos(ctx, await directoryVisiblePeople(ctx, [input.personId]));
  return openPhoto(ctx, photo);
});

async function openPhoto(ctx: OperationContext, photo: { documentId: Id } | undefined) {
  if (!photo) throw new HuvelaError('not_found');
  const image = await readAttachedImage(ctx, { kind: profilePhotoKind, type: PROFILE_PHOTO_TYPE, documentId: photo.documentId });
  if (!image) throw new HuvelaError('not_found');
  return image;
}

/** Staff read the current profile through Person reach and the directory Data Class. */
async function staffPhotos(ctx: OperationContext, personIds: readonly Id[]) {
  if (personIds.length === 0 || !ctx.can('huvela.people.view')) return [];
  try {
    const rows = await readAboutPersons<{ id: Id; photoDocumentId: Id | null }>(ctx, {
      capability: 'huvela.people.view',
      tables: peopleProfile,
      query: ({ reached, access }) => ctx.tx.select({ id: peoplePerson.id, photoDocumentId: peopleProfile.photoDocumentId, ...access })
        .from(peoplePerson)
        .innerJoin(peopleProfile, and(eq(peopleProfile.organizationId, peoplePerson.organizationId), eq(peopleProfile.personId, peoplePerson.id)))
        .where(and(eq(peoplePerson.organizationId, ctx.organization.id), inArray(peoplePerson.id, personIds), reached)),
    });
    return await attachedPhotos(ctx, new Map(rows.flatMap(row => row.photoDocumentId ? [[row.photoDocumentId, row.id] as const] : [])));
  }
  catch (error) {
    if (HuvelaError.is(error) && (error.code === 'no_permission' || error.code === 'no_access')) return [];
    throw error;
  }
}

/** Shared avatar read model: published images first, then staff-visible profiles outside the Directory. */
export const personAvatars = defineQuery('people.personAvatars', async (ctx, input: { ids: readonly Id[] }) => {
  const ids = [...new Set(input.ids)];
  const published = await publishedProfilePhotos.published(ctx, { personIds: ids });
  const photoUrls = new Map([...published].map(([id, photo]) => [id, photo.photoUrl]));
  for (const photo of await staffPhotos(ctx, ids.filter(id => !published.has(id)))) {
    photoUrls.set(photo.personId, `/api/huvela/ui/people/photos/${photo.personId}`);
  }
  return { photoUrls: Object.fromEntries(photoUrls) };
});

export const staffProfilePhoto = defineQuery('people.staffProfilePhoto', async (ctx, input: { personId: Id }) => {
  const [photo] = await staffPhotos(ctx, [input.personId]);
  return openPhoto(ctx, photo);
});
