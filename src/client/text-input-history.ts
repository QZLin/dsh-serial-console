/** Local, bounded history of successfully sent text (without the wire line ending). */
export class TextInputHistory {
  private readonly entries: string[] = []
  private cursor = 0
  private draft = ''

  record(text: string): void {
    if (text.length === 0) return
    if (this.entries.at(-1) !== text) this.entries.push(text)
    if (this.entries.length > 100) this.entries.shift()
    this.reset()
  }

  reset(): void {
    this.cursor = this.entries.length
    this.draft = ''
  }

  previous(current: string): string | undefined {
    if (this.entries.length === 0) return undefined
    if (this.cursor === this.entries.length) this.draft = current
    this.cursor = Math.max(0, this.cursor - 1)
    return this.entries[this.cursor]
  }

  next(): string | undefined {
    if (this.cursor === this.entries.length) return undefined
    this.cursor += 1
    return this.cursor === this.entries.length ? this.draft : this.entries[this.cursor]
  }
}

/** Let arrows edit multiline text until the caret reaches the first/last line. */
export function canNavigateTextHistory(
  key: string,
  text: string,
  selectionStart: number,
  selectionEnd: number,
): boolean {
  if (selectionStart !== selectionEnd) return false
  if (key === 'ArrowUp') return !text.slice(0, selectionStart).includes('\n')
  if (key === 'ArrowDown') return !text.slice(selectionEnd).includes('\n')
  return false
}

/** Grow only for explicit newlines, never for soft wrapping. */
export function textInputRows(text: string): number {
  return Math.min(8, text.split('\n').length)
}
