import { accessInputs, demoPersonaPermissions, personaChoices } from '../kernel/access';
import { defineHuvelaRoute, defineQuery } from '../kernel/http';

const personaSession = defineQuery('demo.personaSession', async (ctx, input: Record<string, never>) => {
  const { permissions } = await demoPersonaPermissions(ctx, input);
  const choices = await personaChoices(ctx, input);
  const current = choices.find(choice => choice.current);
  const personas = choices.map(({ key, name, current }) => ({ key, name, current }));
  return { permissions, personas, persona: current ? { key: current.key, name: current.personName ?? current.name } : null };
});

/** The Shell's permission view for a demo persona, scoped to the signed-in user and Organization. */
export default defineHuvelaRoute({
  permission: 'huvela.demo.switch',
  demoOnly: true,
  input: accessInputs.none,
  noStore: true,
  operation: personaSession,
});
