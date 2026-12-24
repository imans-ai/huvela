import { attachmentLinks, publicationsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/attachments/links?ids=…&rendition=… — short-lived links to attachments the reader may see (a download, a picture opened large). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: publicationsInputs.attachmentLinksQuery,
  operation: attachmentLinks,
});
