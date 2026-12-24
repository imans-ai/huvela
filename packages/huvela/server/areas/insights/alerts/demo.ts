/**
 * Operation group `alerts`'s part of the `insights` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, createProfile, grantAccess } from '../../../kernel/access';
import { officialFigures } from '../../../kernel/analytics';
import type { CommandContext } from '../../../kernel/http';
import { ALERT_MANAGE, scheduleQuotaAlert } from './index';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory) {
    const recipient = `${PERSONA_USER_PREFIX}payroll_analyst`;
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.access.manage'] }, async (admin) => {
      const profile = await createProfile(admin, { name: 'Cotas legais', capabilities: ['huvela.obligations.view'], dataClasses: ['protected'] });
      await grantAccess(admin, { userId: recipient, profileId: profile.id, legalEntityIds: [story.legalEntity('legal-entity:taruvel-industria').id], unitIds: null,
        reason: 'Acompanhar as cotas da empresa industrial' });
    });
    await asPersona(ctx, { story, persona: 'payroll_analyst', permissions: [ALERT_MANAGE, 'huvela.obligations.view'] }, async (owner) => {
      const figures = await officialFigures(owner, { date: story.anchor });
      const quota = figures.find(figure => figure.code === 'obligations.apprentice_quota' && /manaus/i.test(figure.name));
      if (quota) await scheduleQuotaAlert(owner, { figure: { code: quota.code, scope: quota.scope }, cadence: 'month', recipientUserIds: [recipient] });
    });
  },
};
