import type { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { apply } from '../src/harness/client.js'
import type { SerialConsoleStore } from '../src/client/serial-console-store.js'
import type {
  SerialConsoleRemote,
  SerialSnapshot,
  SerialSnapshotRequest,
} from '../src/protocol.js'

type RemoteResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
    readonly ok: false
    readonly error: { readonly code: string; readonly message: string; readonly details: object }
  }

type SnapshotInvocation = (
  request: SerialSnapshotRequest,
  signal?: AbortSignal,
) => Promise<RemoteResult<SerialSnapshot>>

describe('Harness client adapter', () => {
  it('registers the serial console as a right-sidebar page, not a conversation view', async () => {
    const mounted = await mountClient(async () => ({ ok: true, value: immediateSnapshot() }))

    expect(mounted.slotNames).toContain('sidebar.right.pane.tab')
    expect(mounted.slotNames).not.toContain('conversation.view')
    expect(mounted.slotDefinitions).toContainEqual({
      name: 'sidebar.right.pane.tab',
      key: '@infinitepersistence/dsh-serial-console',
    })
    expect(mounted.pageDefinition).toMatchObject({
      id: '@infinitepersistence/dsh-serial-console',
      kind: 'serial-console',
      guide: [{ id: 'serial-console', order: 100 }],
    })

    mounted.store.stop()
  })

  it('turns a direct Typert Promise rejection into a persistent synchronization fault', async () => {
    const { store } = await mountClient(async () => {
      throw new Error('client assembly rejected the call')
    })

    await store.refresh()

    expect(store.getSnapshot().syncFault).toContain('client-invocation-failed')
    expect(store.getSnapshot().syncFault).toContain('client assembly rejected the call')
    store.stop()
  })

  it('keeps a returned opaque internal error on the transient retry path', async () => {
    const { store } = await mountClient(async () => ({
      ok: false,
      error: { code: 'internal', message: 'carrier unavailable', details: {} },
    }))

    await store.refresh()

    expect(store.getSnapshot().syncFault).toBeUndefined()
    expect(store.getSnapshot().syncError).toBe('carrier unavailable')
    store.stop()
  })

  it('preserves caller cancellation instead of reporting an assembly failure', async () => {
    const { store } = await mountClient(async (_request, signal) => await new Promise((_resolve, reject) => {
      const rejectAbort = () => { reject(new Error('carrier observed cancellation')) }
      if (signal?.aborted === true) rejectAbort()
      else signal?.addEventListener('abort', rejectAbort, { once: true })
    }))
    const remote = (store as unknown as { readonly remote: SerialConsoleRemote }).remote
    const controller = new AbortController()
    const invocation = remote.snapshot({}, controller.signal)

    controller.abort(new Error('cancelled by caller'))

    await expect(invocation).rejects.toThrow('cancelled by caller')
    store.stop()
  })
})

async function mountClient(snapshotInvocation: SnapshotInvocation): Promise<{
  readonly store: SerialConsoleStore
  readonly slotNames: readonly string[]
  readonly slotDefinitions: readonly unknown[]
  readonly pageDefinition: unknown
}> {
  const empty = immediateSnapshot()
  const api = {
    listPorts: async () => ({ ok: true, value: [] } as const),
    connect: async () => ({ ok: true, value: empty } as const),
    disconnect: async () => ({ ok: true, value: empty } as const),
    snapshot: snapshotInvocation,
    waitSnapshot: snapshotInvocation,
    send: async () => ({
      ok: true,
      value: { sessionId: 'session-1', seq: 1, byteLength: 1 },
    } as const),
    mark: async () => ({
      ok: true,
      value: {
        type: 'marker',
        sessionId: 'session-1',
        seq: 1,
        timestamp: 1,
        monotonicMs: 1,
        actor: 'user',
        label: 'test',
      },
    } as const),
  }
  const slotNames: string[] = []
  const slotDefinitions: unknown[] = []
  let pageDefinition: unknown
  let body: (() => { readonly props: { readonly store: SerialConsoleStore } }) | undefined
  const ctx = {
    get: (name: string) => {
      if (name === 'remote.serialConsole') return api
      return undefined
    },
    remote: {
      $mount: async () => async () => undefined,
    },
    effect: (setup: () => void | (() => void)) => { setup() },
    sidebarRightTabs: {
      register: (definition: unknown) => {
        pageDefinition = definition
        return () => undefined
      },
    },
    slots: {
      inject: (name: string, register: () => unknown) => {
        slotNames.push(name)
        register()
      },
      register: (definition: unknown, component: () => { readonly props: { readonly store: SerialConsoleStore } }) => {
        slotDefinitions.push(definition)
        body = component
        return undefined
      },
    },
  }

  await apply(ctx as unknown as Context)
  if (body === undefined) throw new Error('serial right-sidebar page was not registered')
  if (typeof pageDefinition !== 'object' || pageDefinition === null) {
    throw new Error('serial right-sidebar page type was not registered')
  }
  return { store: body().props.store, slotNames, slotDefinitions, pageDefinition }
}

function immediateSnapshot(): SerialSnapshot {
  return {
    status: 'disconnected',
    earliestSeq: 1,
    nextSeq: 1,
    truncated: false,
    events: [],
  }
}
