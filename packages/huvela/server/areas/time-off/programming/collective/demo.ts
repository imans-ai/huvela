/**
 * The Collective Absence and Blackout Period share of the `time-off` area's demo, through the
 * part's own commands. Text a customer would have typed is in Brazilian Portuguese; ids come from
 * story keys.
 *
 * - `seedSalesBlackout` (the `programming` group's part): a Blackout Period for the Sales unit over
 *   the last two weeks of the quarter the anchor is in, `warn`, for vacation, so a request across
 *   it is warned and routed with the fact, never refused.
 * - `seedManausShutdown` (the Brazil part, after the vacation opening states): the Manaus plant's
 *   collective vacation, ten days from A+45, approved and applied. The plant's people are its
 *   members; Cleide Arruda and Hélio Monteverde, away on sick leave, are excluded by the pack's
 *   review; recent hires take proportional days, with the days beyond under paid leave; the
 *   communications to the labour authority and the unions and the posting are Formalities due at
 *   A+30. The demo loader decides no case, so it goes through the part's demo seam.
 */
import type { DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';
import { saveBlackoutPeriod } from '../blackouts/blackouts';
import { seedCollectiveAbsence } from './collective';

const INDUSTRIA = 'legal-entity:taruvel-industria';

/** The last day of the quarter a date is in. */
function quarterEnd(date: LocalDate): LocalDate {
  const { year, month } = LocalDate.parts(date);
  return LocalDate.endOfMonth(LocalDate.of(year, Math.ceil(month / 3) * 3, 1));
}

export async function seedSalesBlackout(ctx: CommandContext, story: DemoStory): Promise<void> {
  const end = quarterEnd(story.anchor);
  await saveBlackoutPeriod(ctx, {
    legalEntityId: story.legalEntity(INDUSTRIA).id,
    scopeKind: 'unit',
    scopeId: story.unit('unit:sales').id,
    name: 'Fechamento comercial do trimestre',
    startsOn: LocalDate.addDays(end, -13),
    endsOn: end,
    effect: 'warn',
    categories: ['vacation'],
  });
  await saveBlackoutPeriod(ctx, {
    legalEntityId: story.legalEntity(INDUSTRIA).id,
    scopeKind: 'establishment',
    scopeId: story.establishment('establishment:manaus').id,
    name: 'Inventário de peças da unidade Manaus',
    startsOn: story.date({ days: 18 }),
    endsOn: story.date({ days: 20 }),
    effect: 'warn',
    categories: ['vacation'],
  });
}

export async function seedManausShutdown(ctx: CommandContext, story: DemoStory): Promise<void> {
  const startsOn = story.date({ days: 45 });
  await seedCollectiveAbsence(ctx, {
    legalEntityId: story.legalEntity(INDUSTRIA).id,
    scopeKind: 'establishments',
    scopeIds: [story.establishment('establishment:manaus').id],
    name: 'Férias coletivas da Fábrica Manaus',
    typeCode: 'br.vacation',
    periods: [{ startsOn, endsOn: LocalDate.addDays(startsOn, 9) }],
    note: 'Parada anual para manutenção das linhas de produção.',
  });
}
