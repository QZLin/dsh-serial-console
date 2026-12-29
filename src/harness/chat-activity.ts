import type { AssistantChatData, ChatSnapshot, ToolChatData } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { SerialConversationSnapshot } from '../client/ai-activity.js'

type Activity = Pick<SerialConversationSnapshot, 'nodes' | 'partial' | 'runningCalls'>

/** Read 0.4's keyed Chat payloads, while retaining the 0.3 legacy surface. */
export function serialChatActivity(snapshot: ChatSnapshot): Activity {
  const legacy = (snapshot as ChatSnapshot & { readonly legacy?: Activity }).legacy
  if (legacy) return legacy
  const nodes: SerialConversationSnapshot['nodes'][number][] = []
  const runningCalls: SerialConversationSnapshot['runningCalls'][number][] = []
  let partial: Activity['partial'] = null
  for (const node of [...snapshot.nodes.values()].sort((a, b) => a.anchorSeq - b.anchorSeq)) {
    if (node.kind === 'assistant') {
      const data = node.data as AssistantChatData
      if (data.finalNode) nodes.push(data.finalNode)
      if (data.status === 'running') partial = { turn: data.turn, step: data.step, blocks: data.blocks }
    } else if (node.kind === 'tool') {
      const { root } = node.data as ToolChatData
      if ('kind' in root && root.kind === 'tool-result') nodes.push(root)
      else if ('phase' in root) runningCalls.push(root)
    } else if (node.kind === 'turn-error') {
      nodes.push(node.data as SerialConversationSnapshot['nodes'][number])
    }
  }
  return { nodes, partial, runningCalls }
}
