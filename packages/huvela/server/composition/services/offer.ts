/**
 * Composition registration of operation group `offer` of the `services` area: the group's own
 * registrations (the capability `huvela.services.for_me`, the search source `services.catalog`) and
 * the Linked Services of the areas built so far ("Demo data": personal data change, my documents,
 * Movements for managers, time off, equipment…). Run at boot by `server/composition/services.ts`,
 * in the group order.
 *
 * A Linked Service belongs to the area that owns its process (ADR 0090): it names that area's page
 * and Permission, and its key starts with that area's folder. The ones below are registered here
 * so that the catalogue is not empty; an owner may move
 * its definition to its own composition file (one `registerService` call) and copy, and must keep
 * the key, which HR's overlays refer to. An area may also register a Service from its own
 * composition files.
 */
import { registerTeamSummarySource } from '../../areas/people';
import { type LinkedServiceDefinition, purgeSearchMiss, registerOffer, registerService, searchMissKind, searchMissPurge, servicesTeamSource } from '../../areas/services';
import { subjectKinds } from '../../kernel/ids';
import { registerWorkHandler } from '../../kernel/scheduler';
import { register as registerKiosk } from './devices';

const KEY = 'huvela.services.offer.linked';

/** The Linked Services of the built areas, in the order the catalogue lists them inside a category. */
export const builtAreaServices: readonly LinkedServiceDefinition[] = [
  {
    key: 'learning.requests', owner: 'learning', fulfilment: 'launch', category: 'learning',
    labelKey: `${KEY}.learning_requests.label`, summaryKey: `${KEY}.learning_requests.summary`,
    route: '/huvela/me/learning', permission: 'huvela.learning.my_records', openers: ['self'],
    searchTerms: { 'pt-br': ['treinamento', 'curso'], 'en': ['training', 'course'], 'es': ['formación', 'curso'] },
  },
  {
    key: 'benefits.enrolment', owner: 'benefits', fulfilment: 'launch', category: 'other',
    labelKey: `${KEY}.benefit_enrolment.label`, summaryKey: `${KEY}.benefit_enrolment.summary`,
    route: '/huvela/me/benefits', permission: 'huvela.benefits.self', openers: ['self'],
    searchTerms: { 'pt-br': ['benefícios', 'adesão'], 'en': ['benefits', 'enrolment'], 'es': ['beneficios', 'inscripción'] },
  },
  {
    key: 'journeys.my_journey', owner: 'journeys', fulfilment: 'launch', category: 'other',
    labelKey: `${KEY}.my_journey.label`, summaryKey: `${KEY}.my_journey.summary`,
    route: '/huvela/me/journey', permission: 'huvela.self.use', openers: ['self'],
    searchTerms: { 'pt-br': ['jornada', 'integração'], 'en': ['journey', 'onboarding'], 'es': ['recorrido', 'incorporación'] },
  },
  {
    key: 'people.personal_data_change',
    owner: 'people',
    fulfilment: 'launch',
    labelKey: `${KEY}.personal_data_change.label`,
    summaryKey: `${KEY}.personal_data_change.summary`,
    category: 'my_data',
    route: '/huvela/me/record',
    openers: ['self'],
    permission: 'huvela.self.use',
    searchTerms: {
      'pt-br': ['Atualizar meus dados pessoais', 'endereço', 'telefone', 'estado civil', 'nome social', 'cadastro'],
      'en': ['Update my personal data', 'address', 'phone', 'marital status', 'name'],
      'es': ['Actualizar mis datos personales', 'dirección', 'teléfono', 'estado civil', 'nombre'],
    },
  },
  {
    key: 'people.directory_privacy',
    owner: 'people',
    fulfilment: 'launch',
    labelKey: `${KEY}.directory_privacy.label`,
    summaryKey: `${KEY}.directory_privacy.summary`,
    category: 'my_data',
    route: '/huvela/me/privacy',
    openers: ['self'],
    permission: 'huvela.self.use',
    searchTerms: {
      'pt-br': ['Escolher o que colegas veem', 'privacidade', 'diretório', 'aniversário'],
      'en': ['Choose what colleagues see', 'privacy', 'directory', 'birthday'],
      'es': ['Elegir lo que ven los compañeros', 'privacidad', 'directorio', 'cumpleaños'],
    },
  },
  {
    key: 'time-off.request',
    owner: 'time-off',
    fulfilment: 'launch',
    labelKey: `${KEY}.time_off_request.label`,
    summaryKey: `${KEY}.time_off_request.summary`,
    category: 'time_off',
    route: '/huvela/me/time-off',
    openers: ['self'],
    permission: 'huvela.time_off.request',
    searchTerms: {
      'pt-br': ['Pedir férias ou folga', 'férias', 'folga', 'ausência', 'licença', 'saldo'],
      'en': ['Request time off', 'vacation', 'leave', 'absence', 'holiday', 'balance'],
      'es': ['Pedir vacaciones o un día libre', 'vacaciones', 'ausencia', 'permiso', 'saldo'],
    },
  },
  {
    key: 'pay.my_pay',
    owner: 'pay',
    fulfilment: 'instant',
    labelKey: `${KEY}.my_pay.label`,
    summaryKey: `${KEY}.my_pay.summary`,
    category: 'pay',
    route: '/huvela/me/pay',
    openers: ['self'],
    permission: 'huvela.self.use',
    searchTerms: {
      'pt-br': ['Ver meu salário', 'salário', 'remuneração', 'reajuste'],
      'en': ['See my pay', 'salary', 'pay', 'raise'],
      'es': ['Ver mi salario', 'salario', 'sueldo', 'aumento'],
    },
  },
  {
    key: 'documents.my_documents',
    owner: 'documents',
    fulfilment: 'instant',
    labelKey: `${KEY}.my_documents.label`,
    summaryKey: `${KEY}.my_documents.summary`,
    category: 'documents',
    route: '/huvela/me/documents',
    openers: ['self'],
    permission: 'huvela.self.use',
    stages: ['worker', 'former'],
    searchTerms: {
      'pt-br': ['Meus documentos', 'documento', 'comprovante', 'enviar documento', 'atestado'],
      'en': ['My documents', 'document', 'proof', 'send a document', 'certificate'],
      'es': ['Mis documentos', 'documento', 'comprobante', 'enviar un documento', 'certificado'],
    },
  },
  {
    key: 'documents.policies',
    owner: 'documents',
    fulfilment: 'launch',
    labelKey: `${KEY}.policies.label`,
    summaryKey: `${KEY}.policies.summary`,
    category: 'documents',
    route: '/huvela/me/policies',
    openers: ['self'],
    permission: 'huvela.self.use',
    searchTerms: {
      'pt-br': ['Políticas e termos para aceitar', 'política', 'termo', 'aceite', 'código de conduta'],
      'en': ['Policies and agreements to accept', 'policy', 'agreement', 'acceptance', 'code of conduct'],
      'es': ['Políticas y acuerdos para aceptar', 'política', 'acuerdo', 'aceptación', 'código de conducta'],
    },
  },
  {
    key: 'assets.equipment_request',
    owner: 'assets',
    fulfilment: 'launch',
    labelKey: `${KEY}.equipment_request.label`,
    summaryKey: `${KEY}.equipment_request.summary`,
    category: 'equipment',
    route: '/huvela/me/equipment',
    openers: ['self'],
    permission: 'huvela.assets.request',
    searchTerms: {
      'pt-br': ['Pedir equipamento', 'notebook', 'celular', 'uniforme', 'devolução', 'equipamento'],
      'en': ['Request equipment', 'laptop', 'phone', 'uniform', 'return', 'equipment'],
      'es': ['Pedir equipo', 'portátil', 'teléfono', 'uniforme', 'devolución', 'equipo'],
    },
  },
  {
    key: 'people.movement_request',
    owner: 'people',
    fulfilment: 'launch',
    labelKey: `${KEY}.movement_request.label`,
    summaryKey: `${KEY}.movement_request.summary`,
    category: 'team',
    route: '/huvela/team/requests',
    openers: ['manager'],
    permission: 'huvela.movements.request',
    searchTerms: {
      'pt-br': ['Pedir uma mudança para minha equipe', 'promoção', 'transferência', 'mudança de cargo', 'movimentação'],
      'en': ['Request a change for my team', 'promotion', 'transfer', 'job change', 'movement'],
      'es': ['Pedir un cambio para mi equipo', 'promoción', 'traslado', 'cambio de puesto', 'movimiento'],
    },
  },
];

export function register(): void {
  registerOffer();
  registerKiosk();
  subjectKinds.register(searchMissKind, 'services');
  registerWorkHandler(searchMissPurge, (ctx, { payload }) => purgeSearchMiss(ctx, payload));
  registerTeamSummarySource(servicesTeamSource);
  for (const service of builtAreaServices) registerService(service);
}
