/** A table's avatars mount together. Ask the shared avatar read model once per batch, not once per row. */
const waiting = new Map<string, ((url: string | undefined) => void)[]>();

export function lookupAvatar(personId: string): Promise<string | undefined> {
  if (waiting.size === 0) queueMicrotask(flush);
  return new Promise((resolve) => {
    const listeners = waiting.get(personId);
    if (listeners) listeners.push(resolve);
    else waiting.set(personId, [resolve]);
  });
}

function flush(): void {
  const entries = [...waiting];
  waiting.clear();
  for (let start = 0; start < entries.length; start += 100) {
    void resolveBatch(entries.slice(start, start + 100));
  }
}

async function resolveBatch(entries: [string, ((url: string | undefined) => void)[]][]): Promise<void> {
  let urls: Readonly<Record<string, string>> | undefined;
  try {
    const query = new URLSearchParams({ ids: entries.map(([id]) => id).join(',') });
    const response = await fetch(`/api/huvela/ui/people/avatars?${query}`);
    if (response.ok) {
      const data = await response.json() as { photoUrls: Readonly<Record<string, string>> };
      urls = data.photoUrls;
    }
  }
  catch {
    // The avatar is optional; a failed lookup also leaves the initials in place.
  }
  for (const [id, listeners] of entries) {
    for (const resolve of listeners) resolve(urls?.[id]);
  }
}
