import { submitMyTransportDeclaration, transportDeclarationInput } from '../../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.benefits.self', input: transportDeclarationInput, operation: submitMyTransportDeclaration });
