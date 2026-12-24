import { expect, it, vi } from 'vitest';
import { ref, shallowRef, useId } from 'vue';
import { component, mount, primitive, useI18n } from './component-renderer';

it('marks each refused enrolment field, and clears the refusal when the form reopens', async () => {
  const fields = ['relationshipId', 'planId', 'option', 'date'];
  const command = { fields: [], message: undefined, run: vi.fn(async () => undefined) };
  const subject = component('areas/benefits/BenefitOperations.vue', { '../../kernel/screens': { useHuvelaCommand: () => command } }, {
    ref, shallowRef, useId, useI18n: () => ({ ...useI18n(), t: (key: string, params?: { field: string }) => params ? `${useI18n().t(key)}: ${params.field}` : useI18n().t(key) }),
    useImansSession: () => ({ can: () => true }),
  });
  const { root, unmount } = mount(subject, { group: 'enrolments' }, {
    UAlert: primitive('alert'), UButton: primitive('button'), UForm: primitive('form'), UFormField: primitive('field'), UInput: primitive('input'), USelect: primitive('select'),
    ImansFormSlideover: primitive('slideover'), ImansFormError: primitive('form-error'),
  });
  const action = root.find('button', node => node.props.label === 'enrol')!;
  await action.fire('onClick');
  Object.assign(command, { fields, message: 'Invalid input' });
  await root.find('form')!.fire('onSubmit');
  expect(command.run).toHaveBeenCalledWith({ action: 'enrol' }, { idempotencyKey: expect.any(String) });
  const errors = () => fields.map(name => root.find('field', node => node.props.name === name)?.props.error);
  expect(errors()).toEqual(fields.map(name => `required_field: ${name}`));
  await action.fire('onClick');
  expect(errors()).toEqual(fields.map(() => undefined));
  expect(root.find('form-error')?.props.message).toBeUndefined();
  unmount();
});
