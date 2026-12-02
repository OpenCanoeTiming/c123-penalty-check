// This tablet's unresolved writes across a reload (CONTRACTS §2.9, §7.3): their ids are kept in local
// storage and read again with `GET /api/writes/{writeId}` after every handshake. An id leaves once its
// write is confirmed or not found; a mismatched or superseded one stays until the judge dismisses it (#187).
import type { WriteRequest } from '@opencanoetiming/c123-contract'
import type { Api } from '../transport/api'

export const TRACKED_WRITES_KEY = 'c123-penalty-check.unresolved-writes'

export type WriteTrackerOptions = {
  api: Api
  storage: Pick<Storage, 'getItem' | 'setItem'>
  /** A WriteRequest read again: into the store. */
  onWrite(write: WriteRequest): void
}

export type WriteTracker = {
  /** A WriteRequest of this tablet's own: kept while it is pending. */
  remember(write: WriteRequest): void
  /** After every handshake: reads each kept write again; drops it once `confirmed` or `write-not-found`. */
  refresh(): Promise<void>
  /** A write the judge dismissed: no longer kept, so no later handshake reads it again. */
  forget(writeId: string): void
  ids(): string[]
}

export function createWriteTracker(o: WriteTrackerOptions): WriteTracker {
  const read = (): string[] => {
    try {
      const ids: unknown = JSON.parse(o.storage.getItem(TRACKED_WRITES_KEY) ?? '[]')
      return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
    } catch {
      return []
    }
  }
  const write = (ids: string[]) => o.storage.setItem(TRACKED_WRITES_KEY, JSON.stringify(ids))
  const drop = (id: string) => write(read().filter((held) => held !== id))

  return {
    remember(w) {
      if (w.status !== 'pending') return
      const ids = read()
      if (!ids.includes(w.writeId)) write([...ids, w.writeId])
    },
    async refresh() {
      await Promise.all(
        read().map(async (id) => {
          const r = await o.api.request<WriteRequest>('GET', `/api/writes/${encodeURIComponent(id)}`)
          if (r.ok) {
            o.onWrite(r.body)
            if (r.body.status === 'confirmed') drop(id)
          } else if (r.error.code === 'write-not-found') {
            drop(id)
          }
        })
      )
    },
    forget: drop,
    ids: read,
  }
}
