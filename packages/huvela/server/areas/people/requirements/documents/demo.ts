/**
 * Operation group `requirements/documents`'s part of the `people` area's demo, through the group's
 * own write paths (the loader holds no Grant), with the story's ids:
 *
 * - Policies: proof of address tracks its expiry (90 days of validity are the Organization's rule,
 *   renewed 15 days ahead) and evidences the address; the education certificate is about the
 *   relationship's Person and read by HR only.
 * - Requirements: the `generic` pack's set (identity document, proof of address, work permit for a
 *   foreign national, the contract of each kind) is in force for everyone; the Organization adds an
 *   education certificate for software developers that blocks the confirmation, and marks the
 *   pack's employment contract "held outside Huvela" (signed paper contracts stay in HR's archive).
 * - The payroll analyst persona has no proof of address: its request is open, with their Task and
 *   the alert to HR.
 * - The employee persona's open request for an education certificate (the `documents` kernel's
 *   demo) has an upload waiting for HR's review.
 * - The story's pre-hire (a software developer starting in three weeks) fails completeness for
 *   confirmation: no education certificate yet; its requests and Tasks are open.
 *
 * The starter document types are reference defaults: a load that ensured none (a test of the seeds
 * alone) leaves this part empty. Read by the area's `demo.ts`; never in the production bundle.
 */
import type { DemoStory } from '../../../../demo';
import { catalogItems } from '../../../../kernel/catalog';
import { documentType, requestFacts, submitForReview } from '../../../../kernel/documents';
import type { CommandContext } from '../../../../kernel/http';
import { storePolicy } from './policies';
import { raiseRequest, raiseRequests } from './raise';
import { storeRequirement } from './requirements';

/** A one-page PDF whose only content is a line of fictional text. */
function placeholderPdf(text: string): Uint8Array {
  const line = text.replace(/[()\\]/g, '');
  const stream = `BT /F1 14 Tf 72 720 Td (${line}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    // The starter types come with the reference defaults; a load without them seeds nothing here.
    const types = new Set((await catalogItems(ctx, { kind: documentType.key })).items.map(item => item.code));
    if (!['proof_of_address', 'education_certificate', 'employment_contract'].every(type => types.has(type))) return;
    await storePolicy(ctx, {
      type: 'proof_of_address',
      subject: 'person',
      dataClass: 'personal_identity',
      retentionRule: 'labour.records',
      tracksExpiry: true,
      expiryLeadDays: 15,
      acceptanceLevel: null,
      uploadedBy: ['self', 'hr'],
      readBy: ['self', 'hr'],
      evidences: 'address',
    });
    await storePolicy(ctx, {
      type: 'education_certificate',
      subject: 'person',
      dataClass: 'personal_identity',
      retentionRule: 'labour.records',
      tracksExpiry: false,
      expiryLeadDays: null,
      acceptanceLevel: null,
      uploadedBy: ['self', 'hr'],
      readBy: ['self', 'hr'],
      evidences: 'education',
    });
    await storeRequirement(ctx, {
      source: 'organization',
      type: 'education_certificate',
      predicates: [{ kind: 'job', values: [story.job('job:software-developer').id] }],
      trigger: { kind: 'before_start', days: 5 },
      severity: 'block',
      dueDays: 10,
      justification: null,
    });
    await storeRequirement(ctx, {
      source: 'pack',
      packKey: 'employment_contract',
      heldOutsideReason: 'Contratos assinados em papel ficam no arquivo físico do RH até a digitalização.',
    });

    const payroll = story.persona('payroll_analyst');
    await raiseRequest(ctx, { relationshipId: payroll.relationshipId, type: 'proof_of_address' });

    const employee = story.persona('employee');
    const [open] = (await requestFacts(ctx, { personIds: [employee.personId] }))
      .filter(request => request.type === 'education_certificate' && request.state === 'open');
    if (open) {
      await submitForReview(ctx, {
        requestId: open.id,
        file: { name: 'certificado-de-conclusao.pdf', bytes: placeholderPdf('Certificado de conclusao - documento ficticio de demonstracao') },
      });
    }

    await raiseRequests(ctx, { relationshipId: story.relationship(story.cases.preHire).id, triggers: null });
  },
};
