/**
 * Builds the model-facing text window for serial_read.
 *
 * Token-focused behavior compared with the naive join-then-slice approach:
 * - TX fragments (echo of commands the model or user already know) are excluded by default.
 * - ANSI escapes and CR overwrites are normalized before the text is assembled.
 * - Pattern filtering drops non-matching lines entirely.
 * - Line-, byte-, and char-level truncation drops whole lines from the front,
 *   and startSeq is advanced to the first fragment still represented in the
 *   text, so the model can resume with after_seq without gaps or re-reads.
 */
import type { SerialSnapshot } from '../protocol.js'
import { normalizeTerminalText } from '../serial/terminal-text.js'

export interface SerialReadOptions {
  /** Include TX (echo of sent commands) fragments. Default false. */
  readonly includeTx?: boolean
  /** Strip ANSI escape sequences. Default true. */
  readonly stripAnsi?: boolean
  /** Collapse CR overwrites such as progress bars. Default true. */
  readonly collapseCarriageReturns?: boolean
  /** Only keep assembled lines matching this regular expression (flags: 'm'). */
  readonly pattern?: string
  /** Configured hard cap on returned line count. Default 200. */
  readonly maxLines?: number
  /** Configured hard cap on returned UTF-8 byte length. Default 16384. */
  readonly maxBytes?: number
  /** Per-call cap on returned character count (whole lines are dropped to fit). */
  readonly maxChars?: number
}

export interface SerialReadView {
  readonly text: string
  readonly startSeq: number
  readonly endSeq: number
  /** True when ring-buffer retention dropped older events before this window. */
  readonly truncated: boolean
  /** True when line/byte/char caps or the pattern filter dropped content. */
  readonly textTruncated: boolean
  /** True when the pattern filter removed at least one line. */
  readonly patternFiltered: boolean
}

interface ReadLine {
  text: string
  /** Sequence of the fragment in which this line started. */
  startSeq: number
}

const utf8 = new TextEncoder()

function byteLength(text: string): number {
  return utf8.encode(text).byteLength
}

/** Assemble normalized fragment texts into lines, tracking each line's origin seq. */
function assembleLines(
  fragments: readonly { seq: number; text: string }[],
  options: { stripAnsi: boolean; collapseCr: boolean },
): ReadLine[] {
  const lines: ReadLine[] = []
  // The line still accepting continuation from the next fragment, if the
  // previous fragment did not end with a newline.
  let openLine: ReadLine | undefined
  for (const fragment of fragments) {
    const normalized = normalizeTerminalText(fragment.text, {
      ...(options.stripAnsi ? { stripAnsi: true } : {}),
      ...(options.collapseCr ? { collapseCarriageReturns: true } : {}),
    })
    const endsWithNewline = normalized.endsWith('\n')
    // A trailing '' after the final \n is the start of the next line, not a
    // complete empty line; drop it so line accounting matches join-then-split.
    const parts = endsWithNewline ? normalized.slice(0, -1).split('\n') : normalized.split('\n')
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index] as string
      if (index === 0 && openLine !== undefined) {
        openLine.text += part
        continue
      }
      const line: ReadLine = { text: part, startSeq: fragment.seq }
      lines.push(line)
      openLine = line
    }
    openLine = endsWithNewline ? undefined : lines.at(-1)
  }
  return lines
}

/** Build the windowed, normalized read view from a serial snapshot. */
export function buildSerialReadView(
  snapshot: Pick<SerialSnapshot, 'events' | 'sessionId' | 'status' | 'earliestSeq' | 'nextSeq' | 'truncated'>,
  options: SerialReadOptions = {},
): SerialReadView {
  const includeTx = options.includeTx === true
  const maxLines = options.maxLines ?? 200
  const maxBytes = options.maxBytes ?? 16_384

  const fragments: { seq: number; text: string }[] = []
  for (const event of snapshot.events) {
    if ((event.type === 'rx' || (includeTx && event.type === 'tx')) && event.text !== undefined) {
      fragments.push({ seq: event.seq, text: event.text })
    }
  }

  if (fragments.length === 0) {
    return {
      text: '',
      startSeq: snapshot.nextSeq,
      endSeq: snapshot.earliestSeq,
      truncated: snapshot.truncated,
      textTruncated: false,
      patternFiltered: false,
    }
  }

  let lines = assembleLines(fragments, {
    stripAnsi: options.stripAnsi !== false,
    collapseCr: options.collapseCarriageReturns !== false,
  })
  let textTruncated = false
  let patternFiltered = false

  if (options.pattern !== undefined) {
    const pattern = new RegExp(options.pattern, 'm')
    lines = lines.filter(line => {
      const keep = pattern.test(line.text)
      if (!keep) patternFiltered = true
      return keep
    })
  }

  if (lines.length > maxLines) {
    lines = lines.slice(-maxLines)
    textTruncated = true
  }

  while (lines.length > 1 && byteLength(lines.map(line => line.text).join('\n')) > maxBytes) {
    lines.shift()
    textTruncated = true
  }
  let text = lines.map(line => line.text).join('\n')
  if (byteLength(text) > maxBytes) {
    // Single oversized line: keep the tail that fits.
    while (text.length > 0 && byteLength(text) > maxBytes) {
      text = text.slice(Math.max(1, Math.floor(text.length / 2)))
    }
    textTruncated = true
  }

  const maxChars = options.maxChars
  if (maxChars !== undefined && maxChars >= 1 && maxChars < text.length) {
    const keptLines: ReadLine[] = []
    let used = 0
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index]!
      const cost = line.text.length + (keptLines.length > 0 ? 1 : 0)
      if (used + cost > maxChars) break
      keptLines.unshift(line)
      used += cost
    }
    if (keptLines.length > 0) {
      lines = keptLines
      text = lines.map(line => line.text).join('\n')
    } else {
      text = text.slice(text.length - maxChars)
    }
    textTruncated = true
  }

  const firstKept = lines[0]
  return {
    text,
    // The first kept line may be a continuation of its origin fragment; that
    // fragment's seq is the safe resume point for after_seq.
    startSeq: firstKept === undefined ? fragments.at(-1)!.seq : firstKept.startSeq,
    endSeq: fragments.at(-1)!.seq,
    truncated: snapshot.truncated,
    textTruncated,
    patternFiltered,
  }
}
