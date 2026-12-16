import { describe, expect, it } from 'vitest'
import { buildSerialReadView } from '../src/harness/serial-read.js'
import { collapseCarriageReturns, normalizeTerminalText, stripAnsiSequences } from '../src/serial/terminal-text.js'
import type { SerialEvent, SerialSnapshot } from '../src/protocol.js'

type Fragment = { seq: number; type: 'rx' | 'tx'; text?: string; actor?: 'model' | 'user' }

function snapshotOf(fragments: Fragment[], overrides: Partial<SerialSnapshot> = {}): SerialSnapshot {
  return {
    sessionId: 'serial-session-test',
    status: 'connected',
    earliestSeq: fragments[0]?.seq ?? 1,
    nextSeq: (fragments.at(-1)?.seq ?? 0) + 1,
    truncated: false,
    events: fragments.map(event => ({
      seq: event.seq,
      type: event.type,
      ...(event.actor === undefined ? {} : { actor: event.actor }),
      ...(event.text === undefined ? {} : { text: event.text }),
      dataBase64: '',
    }) as SerialEvent),
    ...overrides,
  } as SerialSnapshot
}

describe('terminal text normalization', () => {
  it('strips CSI, OSC, and two-byte escape sequences', () => {
    expect(stripAnsiSequences('\x1b[31merror\x1b[0m:\x1b[1;32mok\x1b[m'))
      .toBe('error:ok')
    expect(stripAnsiSequences('\x1b]0;window title\x07after'))
      .toBe('after')
    expect(stripAnsiSequences('\x1b]8;;https://example.com\x1b\\link'))
      .toBe('link')
    expect(stripAnsiSequences('\x1b=normal'))
      .toBe('normal')
  })

  it('keeps the final overwrite state of carriage-return progress lines', () => {
    expect(collapseCarriageReturns('25%\r50%\r75%\n')).toBe('75%\n')
    expect(collapseCarriageReturns('keep\rthis')).toBe('this')
    expect(collapseCarriageReturns('multi\nline\rtext\n')).toBe('multi\ntext\n')
  })

  it('never changes the number of newline characters', () => {
    const raw = 'a\x1b[31m\nb\x1b[0m\r\rc\n'
    expect(normalizeTerminalText(raw, { stripAnsi: true, collapseCarriageReturns: true }).split('\n'))
      .toHaveLength(raw.split('\n').length)
  })
})

describe('buildSerialReadView', () => {
  it('hides TX echo by default and includes it on request', () => {
    const snapshot = snapshotOf([
      { seq: 2, type: 'tx', text: 'reboot\r\n', actor: 'model' },
      { seq: 3, type: 'rx', text: 'rebooting...' },
    ])
    expect(buildSerialReadView(snapshot).text).toBe('rebooting...')
    expect(buildSerialReadView(snapshot, { includeTx: true }).text).toBe('reboot\nrebooting...')
  })

  it('normalizes ANSI escapes and CR overwrites before assembly', () => {
    const snapshot = snapshotOf([
      { seq: 1, type: 'rx', text: '\x1b[32m[    0.000000\x1b[0m] booting\n' },
      { seq: 2, type: 'rx', text: '10%\r50%\r100%\n' },
    ])
    const view = buildSerialReadView(snapshot)
    expect(view.text).toBe('[    0.000000] booting\n100%')
    expect(view.textTruncated).toBe(false)
  })

  it('returns the raw projection when normalization is disabled', () => {
    const snapshot = snapshotOf([{ seq: 1, type: 'rx', text: '\x1b[31mplain\r\n' }])
    const view = buildSerialReadView(snapshot, { stripAnsi: false, collapseCarriageReturns: false })
    expect(view.text).toBe('\x1b[31mplain\r')
  })

  it('keeps only pattern-matching lines and reports the filter', () => {
    const snapshot = snapshotOf([
      { seq: 1, type: 'rx', text: 'U-Boot 2023.10\n' },
      { seq: 2, type: 'rx', text: 'CPU: ARM Cortex-A53\n' },
      { seq: 3, type: 'rx', text: 'ERROR: sensor timeout\n' },
    ])
    const view = buildSerialReadView(snapshot, { pattern: 'ERROR' })
    expect(view.text).toBe('ERROR: sensor timeout')
    expect(view.patternFiltered).toBe(true)
    expect(view.textTruncated).toBe(false)
    expect(view.startSeq).toBe(3)
    expect(view.endSeq).toBe(3)
  })

  it('advances startSeq when whole lines are truncated from the front', () => {
    const snapshot = snapshotOf([
      { seq: 1, type: 'rx', text: 'line-a\n' },
      { seq: 2, type: 'rx', text: 'line-b\n' },
      { seq: 3, type: 'rx', text: 'line-c\n' },
    ])
    const view = buildSerialReadView(snapshot, { maxLines: 2 })
    expect(view.text).toBe('line-b\nline-c')
    expect(view.startSeq).toBe(2)
    expect(view.endSeq).toBe(3)
    expect(view.textTruncated).toBe(true)
  })

  it('drops front lines to satisfy the byte cap and tail-slices one oversized line', () => {
    const snapshot = snapshotOf([
      { seq: 1, type: 'rx', text: 'long-line-aaaaaaaaaa\n' },
      { seq: 2, type: 'rx', text: 'short\n' },
    ])
    const view = buildSerialReadView(snapshot, { maxBytes: 8 })
    expect(view.text).toBe('short')
    expect(view.startSeq).toBe(2)
    expect(view.textTruncated).toBe(true)

    const oversized = snapshotOf([{ seq: 5, type: 'rx', text: 'x'.repeat(64) }])
    const sliced = buildSerialReadView(oversized, { maxBytes: 16 })
    expect(sliced.text.length).toBeLessThanOrEqual(16)
    expect(sliced.text.endsWith('x')).toBe(true)
    expect(sliced.startSeq).toBe(5)
    expect(sliced.textTruncated).toBe(true)
  })

  it('caps the returned text by characters from the tail', () => {
    const snapshot = snapshotOf([
      { seq: 1, type: 'rx', text: 'aaa\n' },
      { seq: 2, type: 'rx', text: 'bbbbbb\n' },
      { seq: 3, type: 'rx', text: 'cc' },
    ])
    const view = buildSerialReadView(snapshot, { maxChars: 9 })
    expect(view.text).toBe('bbbbbb\ncc')
    expect(view.startSeq).toBe(2)
    expect(view.textTruncated).toBe(true)
  })

  it('joins a line that spans fragments and keeps the origin fragment seq', () => {
    const snapshot = snapshotOf([
      { seq: 4, type: 'rx', text: 'log' },
      { seq: 5, type: 'rx', text: 'in: ' },
      { seq: 6, type: 'rx', text: 'root\n' },
    ])
    const view = buildSerialReadView(snapshot)
    expect(view.text).toBe('login: root')
    expect(view.startSeq).toBe(4)
    expect(view.endSeq).toBe(6)
  })

  it('does not create phantom empty lines when a fragment ends with a newline', () => {
    const snapshot = snapshotOf([
      { seq: 1, type: 'rx', text: 'first\n' },
      { seq: 2, type: 'rx', text: 'second' },
    ])
    const view = buildSerialReadView(snapshot)
    expect(view.text.split('\n')).toEqual(['first', 'second'])
    expect(view.text).toBe('first\nsecond')
  })

  it('handles double newlines and empty final lines correctly', () => {
    const snapshot = snapshotOf([
      { seq: 1, type: 'rx', text: 'a\n\nb\n' },
      { seq: 2, type: 'rx', text: 'prompt> ' },
    ])
    expect(buildSerialReadView(snapshot).text.split('\n')).toEqual(['a', '', 'b', 'prompt> '])
  })

  it('returns an empty window when no text fragments exist', () => {
    const view = buildSerialReadView(snapshotOf([] as Fragment[], { nextSeq: 12, earliestSeq: 1 }))
    expect(view.text).toBe('')
    expect(view.startSeq).toBe(12)
    expect(view.endSeq).toBe(1)
    expect(view.textTruncated).toBe(false)
    expect(view.patternFiltered).toBe(false)
  })

  it('reports the ring truncation flag unchanged from the snapshot', () => {
    const snapshot = snapshotOf([{ seq: 9, type: 'rx', text: 'tail' }], { truncated: true })
    expect(buildSerialReadView(snapshot).truncated).toBe(true)
  })
})
