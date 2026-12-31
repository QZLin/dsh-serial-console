import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SerialConsole } from '../src/client/SerialConsole.js'
import { SerialConsoleStore } from '../src/client/serial-console-store.js'
import type { SerialConsoleRemote } from '../src/protocol.js'

describe('Serial console UI', () => {
  it('offers common baud rates while retaining a free-form baud input', () => {
    const store = new SerialConsoleStore(remote())
    const html = renderToStaticMarkup(createElement(SerialConsole, { store }))
    const baudInput = html.match(/<input[^>]*aria-label="Baud rate"[^>]*>/)?.[0]
    const listId = baudInput?.match(/\blist="([^"]+)"/)?.[1]

    expect(listId).toBeDefined()
    expect(html).toContain(`<datalist id="${listId}">`)
    expect(html).toContain('<option value="9600"></option>')
    expect(html).toContain('<option value="115200"></option>')
    expect(baudInput).not.toContain('readonly')
    expect(html).not.toContain('AI 浏览窗')
    store.stop()
  })
})

function remote(): SerialConsoleRemote {
  const snapshot = {
    status: 'disconnected' as const,
    earliestSeq: 1,
    nextSeq: 1,
    truncated: false,
    events: [],
  }
  return {
    listPorts: async () => [],
    connect: async () => snapshot,
    disconnect: async () => snapshot,
    snapshot: async () => snapshot,
    waitSnapshot: async () => snapshot,
    send: async () => ({ sessionId: 'serial-session', seq: 1, byteLength: 0 }),
    mark: async () => ({
      type: 'marker',
      sessionId: 'serial-session',
      seq: 1,
      timestamp: 1,
      monotonicMs: 1,
      actor: 'user',
      label: 'test',
    }),
  }
}
