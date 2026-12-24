/**
 * What this group feeds back to `identity/persons`: the profile's preferred names for the
 * `everyday` and `initials` names, and the contact group's personal e-mails and phones as signals
 * for duplicate candidates. Both read the stored values directly: the persons group decides who
 * sees the names and the candidates.
 */
import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import type { Id } from '../../../../kernel/ids';
import type { ContactSignalSource, PreferredNameSource } from '../persons/ports';
import { peopleContact, peopleProfile } from './schema';

const digits = (value: string) => value.replace(/\D/g, '');

export const preferredNames: PreferredNameSource = {
  id: 'identity-personal-data.profile',
  async preferredNames(ctx, personIds) {
    if (personIds.length === 0) return new Map();
    const rows = await ctx.tx.select({ personId: peopleProfile.personId, preferredName: peopleProfile.preferredName }).from(peopleProfile)
      .where(and(eq(peopleProfile.organizationId, ctx.organization.id), inArray(peopleProfile.personId, [...personIds]), isNotNull(peopleProfile.preferredName)));
    return new Map(rows.filter(row => row.preferredName).map(row => [row.personId, row.preferredName!]));
  },
};

export const contactSignals: ContactSignalSource = {
  id: 'identity-personal-data.contact',
  async contactsOf(ctx, personIds) {
    const found = new Map<Id, { emails: string[]; phones: string[] }>();
    if (personIds.length === 0) return found;
    const rows = await ctx.tx.select({ personId: peopleContact.subjectId, email: peopleContact.personalEmail, phone: peopleContact.personalPhone, other: peopleContact.otherPhone }).from(peopleContact)
      .where(and(eq(peopleContact.organizationId, ctx.organization.id), inArray(peopleContact.subjectId, [...personIds]), isNull(peopleContact.supersededAt)));
    for (const row of rows) {
      const entry = found.get(row.personId) ?? { emails: [], phones: [] };
      if (row.email && !entry.emails.includes(row.email)) entry.emails.push(row.email);
      for (const phone of [row.phone, row.other]) if (phone && !entry.phones.includes(digits(phone))) entry.phones.push(digits(phone));
      found.set(row.personId, entry);
    }
    return found;
  },
  async personsWith(ctx, input) {
    const emails = input.emails.map(email => email.trim().toLowerCase()).filter(Boolean);
    const phones = input.phones.map(digits).filter(phone => phone.length >= 6);
    if (emails.length === 0 && phones.length === 0) return [];
    const rows = await ctx.tx.select({ personId: peopleContact.subjectId, phone: peopleContact.personalPhone, other: peopleContact.otherPhone, email: peopleContact.personalEmail }).from(peopleContact)
      .where(and(
        eq(peopleContact.organizationId, ctx.organization.id),
        isNull(peopleContact.supersededAt),
        or(
          emails.length > 0 ? inArray(peopleContact.personalEmail, emails) : undefined,
          phones.length > 0 ? or(isNotNull(peopleContact.personalPhone), isNotNull(peopleContact.otherPhone)) : undefined,
        ),
      ));
    const matched = rows.filter(row => (row.email && emails.includes(row.email)) || [row.phone, row.other].some(phone => phone && phones.includes(digits(phone))));
    return [...new Set(matched.map(row => row.personId))];
  },
};
