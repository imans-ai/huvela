import { sendStream, setResponseHeader } from 'h3';
import { directoryInputs, profilePhoto } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.directory.view',
  input: directoryInputs.cardQuery,
  operation: profilePhoto,
  noStore: true,
  responseHeaders: { 'x-content-type-options': 'nosniff' },
  respond(event, image) {
    setResponseHeader(event, 'content-type', image.mediaType);
    return sendStream(event, image.stream);
  },
});
