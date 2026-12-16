/**
 * Lossless-at-source normalization applied only to the model-facing projection.
 * The ring buffer and the JSONL audit log always keep the original bytes.
 */

/**
 * Remove ANSI escape sequences commonly emitted by embedded consoles:
 * CSI, OSC (BEL- and ST-terminated, body may contain spaces), charset
 * designators, DEC line attributes, and remaining two-byte ESC codes.
 */
const ANSI_PATTERNS = [
  /\x1b\[[0-?]*[ -/]*[@-~]/g,           // CSI: ESC [ params intermediates final
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, // OSC: ESC ] ... BEL or ESC backslash
  /\x1b[()][0-9A-Za-z]/g,               // charset designators: ESC ( B and friends
  /\x1b#[0-9]/g,                        // DEC line attributes: ESC # 8 and friends
  /\x1b[0-~]/g,                         // remaining two-byte ESC codes (ESC =, ESC >, ...)
] as const

export function stripAnsiSequences(text: string): string {
  let result = text
  for (const pattern of ANSI_PATTERNS) result = result.replace(pattern, '')
  return result
}

/**
 * Collapse carriage-return overwrites inside each line segment (progress bars,
 * countdowns). A `\r` immediately before `\n` is a redundant CRLF and is kept
 * as a plain newline; a lone `\r` resets the segment, so the content after the
 * last one is what a terminal user would read as the final state. The number
 * of `\n` characters never changes, so line accounting stays valid.
 */
export function collapseCarriageReturns(text: string): string {
  const withoutRedundantCRLF = text.replace(/\r\n/g, '\n')
  return withoutRedundantCRLF.split('\n').map(segment => {
    const position = segment.lastIndexOf('\r')
    return position === -1 ? segment : segment.slice(position + 1)
  }).join('\n')
}

export interface TerminalTextOptions {
  readonly stripAnsi?: boolean
  readonly collapseCarriageReturns?: boolean
}

/** Apply the enabled normalizations; both default to off when called directly. */
export function normalizeTerminalText(text: string, options: TerminalTextOptions): string {
  let result = text
  if (options.stripAnsi === true) result = stripAnsiSequences(result)
  if (options.collapseCarriageReturns === true) result = collapseCarriageReturns(result)
  return result
}
