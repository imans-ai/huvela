/**
 * Operation group `moderation`'s part of the `intranet` area's demo: the queue made visible,
 * through the group's own commands as the people of the story.
 *
 * - One case with an appeal: an operator's post (a placeholder phrase stands for the offence)
 *   reported by three colleagues of three units, hidden by the threshold, removed by the
 *   administrator persona with a reason, and appealed by its author: it waits for someone who did
 *   not remove it.
 * - A dismissed report: a post reported as spam, kept.
 * - A comment held by the word list, waiting in the queue.
 * - A Publishing Restriction in the Mural that ended early.
 * - The HR generalist persona has never confirmed the Community Guidelines.
 *
 * The cast sign in as in the interactions part. Over a people port without the cast nothing is
 * written.
 */
import { and, eq } from 'drizzle-orm';
import { type DemoStory, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Duration } from '../../../kernel/quantities';
import { Instant, TimeZone } from '../../../kernel/time';
import { findPublication } from '../publications/announcements';
import { attachmentsOfVersion } from '../publications/attachments';
import { writePost } from '../publications/posts';
import { type Who, castPresent, demoActors } from '../interactions/demo';
import { writeComment } from '../interactions/comments';
import { confirmGuidelines } from '../interactions/guidelines';
import { writeAppeal, writeDecision, writeReport } from './cases';
import { writeRestriction, writeRestrictionEnd } from './restrictions';
import { intranetModerationCase } from './schema';
import { saveWordList } from './words';

const p = (...paragraphs: string[]) => paragraphs.map(text => `<p>${text}</p>`).join('');
const MODERATOR = ['huvela.intranet.view', 'huvela.intranet.post', 'huvela.intranet.moderate', 'huvela.intranet.configure'] as const;
const when = (story: DemoStory, days: number, hour: number) => Instant.plus(Instant.startOfDay(story.date({ days }), TimeZone.utc), Duration.hours(hour));

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    if (!await castPresent(ctx, story)) return;
    const actors = demoActors(ctx, story);
    const admin: Who = { persona: 'administrator' };
    const author: Who = { cast: 'operator-6' };
    const reporters: readonly Who[] = [{ cast: 'operator-2' }, { cast: 'developer' }, { cast: 'sales-representative' }];
    for (const who of [admin, author, ...reporters, { cast: 'operator-7' }, { cast: 'finance-assistant' }] as Who[]) await actors.sign(who);
    const moderator = (past: CommandContext) => actors.as(past, admin, MODERATOR);
    const caseOf = async (past: CommandContext, targetId: Id) => {
      const [row] = await past.tx.select().from(intranetModerationCase)
        .where(and(eq(intranetModerationCase.organizationId, past.organization.id), eq(intranetModerationCase.targetId, targetId)));
      return row!;
    };

    // The word list the administrator set up.
    await at(ctx, when(story, -20, 9), async past => saveWordList(moderator(past), { terms: ['palavra proibida exemplo'] }));

    // A post that breaks the guidelines (the placeholder stands for the offence), reported three times.
    const offending = await at(ctx, when(story, -7, 14), async (past) => {
      await confirmGuidelines(actors.as(past, author), { version: 1 });
      return writePost(actors.as(past, author), {
        newId: story.id('intranet:post:ofensa'),
        bodyHtml: p('[frase de exemplo que desrespeita colegas de outro setor]'),
        locale: 'pt-br',
      });
    });
    for (const [index, who] of reporters.entries()) {
      await at(ctx, when(story, -7, 15 + index), async (past) => {
        await confirmGuidelines(actors.as(past, who), { version: 1 });
        return writeReport(actors.as(past, who, ['huvela.intranet.view']), actors.personOf(who), {
          target: { kind: 'publication', id: offending.row.id },
          reason: 'offensive',
          note: index === 0 ? 'Desrespeitoso com a equipe de vendas.' : null,
        });
      });
    }
    await at(ctx, when(story, -6, 10), async (past) => {
      const row = await caseOf(past, offending.row.id);
      return writeDecision(moderator(past), { caseId: row.id, outcome: 'remove', reason: 'Desrespeito a colegas, contrário às regras de convivência.' });
    });
    await at(ctx, when(story, -5, 18), async (past) => {
      const row = await caseOf(past, offending.row.id);
      return writeAppeal(actors.as(past, author, ['huvela.intranet.view']), { caseId: row.id, text: 'Era uma brincadeira entre colegas que se conhecem; ninguém se ofendeu.' });
    });

    // A post reported as spam, kept.
    const sale = await at(ctx, when(story, -10, 12), async (past) => {
      await confirmGuidelines(actors.as(past, { cast: 'finance-assistant' }), { version: 1 });
      return writePost(actors.as(past, { cast: 'finance-assistant' }), {
        newId: story.id('intranet:post:bolo'),
        bodyHtml: p('Estou vendendo bolos caseiros para ajudar na formatura da minha filha. Quem quiser, me chama!'),
        locale: 'pt-br',
      });
    });
    await at(ctx, when(story, -10, 13), async past => writeReport(actors.as(past, reporters[1]!, ['huvela.intranet.view']), actors.personOf(reporters[1]!), {
      target: { kind: 'publication', id: sale.row.id },
      reason: 'spam',
    }));
    await at(ctx, when(story, -9, 9), async (past) => {
      const row = await caseOf(past, sale.row.id);
      return writeDecision(moderator(past), { caseId: row.id, outcome: 'dismiss' });
    });

    // A comment held by the word list.
    await at(ctx, when(story, -1, 15), async (past) => {
      await confirmGuidelines(actors.as(past, { cast: 'operator-7' }), { version: 1 });
      return writeComment(actors.as(past, { cast: 'operator-7' }), { publicationId: sale.row.id, bodyHtml: p('Isso aqui é palavra proibida exemplo, viu?') });
    });

    // The announcement stays readable with its other illustration while this report is reviewed.
    await at(ctx, when(story, -1, 16), async (past) => {
      const announcement = await findPublication(past, story.id('intranet:announcement:semestre'));
      const [file] = await attachmentsOfVersion(past, announcement.publishedVersionId);
      if (!file) return;
      const who = reporters[0]!;
      await writeReport(actors.as(past, who, ['huvela.intranet.view']), actors.personOf(who), {
        target: { kind: 'attachment', id: file.documentId },
        reason: 'private_matter',
        note: 'A primeira ilustração inclui um detalhe particular que não deveria aparecer no comunicado.',
      });
    });

    // A Publishing Restriction in the Mural, ended early after a conversation.
    const restriction = await at(ctx, when(story, -15, 11), async past => writeRestriction(moderator(past), {
      personId: actors.personOf({ cast: 'operator-7' }),
      spaceId: offending.row.spaceId,
      days: 7,
      reason: 'repeated_offence',
      note: 'Várias postagens fora das regras na mesma semana.',
    }));
    await at(ctx, when(story, -12, 16), async past => writeRestrictionEnd(moderator(past), restriction.id, 'Conversamos e combinamos as regras.'));
  },
};
