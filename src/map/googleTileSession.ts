const endpoint = new URL('https://tile.googleapis.com/v1/3dtiles/root.json')
export const googleTileRoot = endpoint.href

type TileNode = { content?: { uri?: string; url?: string }; children?: TileNode[] }
type TilesetJson = { root: TileNode; asset: { version: string } }

/** Only the actual Google HTTPS fetch receives the key. The tile library sees
 * key-free paths, including when it logs parse errors for malformed content. */
export class GoogleTileSession {
  private session = ''
  constructor(private readonly key: string, private readonly lifetime: AbortSignal) {}

  async read(path: string, requestSignal?: AbortSignal | null): Promise<TilesetJson | ArrayBuffer> {
    const url = new URL(path)
    if (url.origin !== endpoint.origin || url.username || url.password) throw new Error('Unexpected 3D tile origin')
    url.searchParams.delete('key')
    if (this.session && !url.searchParams.has('session')) url.searchParams.set('session', this.session)
    const controller = new AbortController()
    const cancel = () => controller.abort()
    for (const signal of [this.lifetime, requestSignal]) {
      if (signal?.aborted) cancel()
      else signal?.addEventListener('abort', cancel, { once: true })
    }
    const timeout = setTimeout(cancel, 10_000)
    try {
      // The Google API also accepts its HTTP key header. Even native browser
      // console diagnostics for a 403 therefore contain a credential-free URL.
      const reply = await fetch(url, { headers: { 'X-Goog-Api-Key': this.key },
        signal: controller.signal, redirect: 'error', credentials: 'omit', cache: 'no-store' })
      if (!reply.ok) throw new Error('Tile request rejected')
      if (!url.pathname.endsWith('.json') && !reply.headers.get('Content-Type')?.includes('json')) return await reply.arrayBuffer()
      const tree: TilesetJson = await reply.json()
      if (!tree?.root || !tree.asset?.version) throw new Error('Invalid tileset')
      const pending = [tree.root]
      while (pending.length) {
        const node = pending.pop()!
        const uri = node.content?.uri ?? node.content?.url
        if (node.content && uri) {
          const child = new URL(uri, url)
          if (!this.session && child.origin === endpoint.origin) this.session = child.searchParams.get('session') ?? ''
          child.searchParams.delete('key')
          node.content.uri = child.href
          delete node.content.url
        }
        if (node.children) for (const child of node.children) pending.push(child)
      }
      return tree
    } catch {
      // A browser / network exception may contain the complete request URL.
      throw new Error('3D tile request unavailable')
    } finally {
      clearTimeout(timeout)
      this.lifetime.removeEventListener('abort', cancel)
      requestSignal?.removeEventListener('abort', cancel)
    }
  }
}
