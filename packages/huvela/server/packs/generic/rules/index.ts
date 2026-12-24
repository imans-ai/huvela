/**
 * The `generic` Country Pack's precedence for Rule Parameters. It knows no law: a parameter resolves
 * from customer-defined sources (a Company Policy), with no statutory value and no floor, so a
 * country without a pack still works with its own policies. The parameters' bindings live with the
 * modules that declare them (`../worktime/parameters.ts`).
 */
export { customerSourcesOnly } from './domain/precedence';
