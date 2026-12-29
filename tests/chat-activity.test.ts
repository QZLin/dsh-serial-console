import type { ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import { describe, expect, it } from 'vitest'
import { serialChatActivity } from '../src/harness/chat-activity.js'

describe('Chat activity version adapter', () => {
  it('preserves the 0.3 legacy snapshot', () => {
    const legacy = { nodes: [], partial: null, runningCalls: [] }
    expect(serialChatActivity({ legacy } as unknown as ChatSnapshot)).toBe(legacy)
  })

  it('reads streaming assistants and active tools from 0.4 keyed nodes', () => {
    const blocks = [{ kind: 'text', text: 'hello' }]
    const call = { callId: 'one', name: 'serial_read', turn: 1, step: 2, phase: 'start' }
    const snapshot = { nodes: { values: () => [
      { kind: 'tool', anchorSeq: 2, data: { root: call } },
      { kind: 'assistant', anchorSeq: 1, data: { status: 'running', turn: 1, step: 2, blocks } },
    ] } } as unknown as ChatSnapshot
    expect(serialChatActivity(snapshot)).toEqual({
      nodes: [], partial: { turn: 1, step: 2, blocks }, runningCalls: [call],
    })
  })

  it('retains settled messages, tool results and turn errors', () => {
    const finalNode = { kind: 'assistant', seq: 1, turn: 1, step: 2, blocks: [] }
    const root = { kind: 'tool-result', seq: 2, callId: 'one', call: null, isError: false }
    const error = { kind: 'turn-error', seq: 3, turn: 1, message: 'failed' }
    const snapshot = { nodes: { values: () => [
      { kind: 'turn-error', anchorSeq: 3, data: error },
      { kind: 'assistant', anchorSeq: 1, data: { status: 'settled', finalNode } },
      { kind: 'tool', anchorSeq: 2, data: { root } },
    ] } } as unknown as ChatSnapshot
    expect(serialChatActivity(snapshot)).toEqual({ nodes: [finalNode, root, error], partial: null, runningCalls: [] })
  })
})
