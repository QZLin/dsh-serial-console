import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { SerialEvent } from '../protocol.js'
import type { SerialConsoleStore, SerialInputMode, SerialLineEnding } from './serial-console-store.js'
import { XtermSerialTerminal } from './XtermSerialTerminal.js'
import type { XtermTerminalCheckpointPayload } from './XtermSerialTerminal.js'
import { createTerminalCheckpointCache } from './terminal-checkpoint.js'
import type { TerminalCheckpointCache } from './terminal-checkpoint.js'
import { canNavigateTextHistory, TextInputHistory, textInputRows } from './text-input-history.js'
import './serial-console.css'

/** Props for the standalone serial-console surface. */
export interface SerialConsoleProps {
  readonly store: SerialConsoleStore
}

const COMMON_BAUD_RATES = [
  300, 600, 1_200, 2_400, 4_800, 9_600, 14_400, 19_200, 38_400, 57_600,
  74_880, 115_200, 230_400, 460_800, 500_000, 921_600, 1_000_000, 1_500_000, 2_000_000,
] as const

interface SerialConsoleUiMemory {
  hiddenBeforeSeq: number
  readonly checkpointCache: TerminalCheckpointCache<XtermTerminalCheckpointPayload>
  readonly textHistory: TextInputHistory
}

const UI_MEMORY = new WeakMap<SerialConsoleStore, SerialConsoleUiMemory>()

/** Standalone serial console combining xterm with Host connection controls. */
export function SerialConsole({ store }: SerialConsoleProps) {
  const uiMemory = useMemo(() => memoryFor(store), [store])
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [mode, setMode] = useState<'text' | 'hex'>('text')
  const [follow, setFollow] = useState(true)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [hiddenBeforeSeq, setHiddenBeforeSeq] = useState(uiMemory.hiddenBeforeSeq)
  const baudRateListId = useId()
  const textInputRef = useRef<HTMLTextAreaElement>(null)
  const sendInFlightRef = useRef(false)

  useEffect(() => {
    const stop = store.start()
    void store.loadPorts()
    return stop
  }, [store])

  useEffect(() => {
    if (state.inputMode !== 'text') return
    // Views mount on tab selection. Wait until the host finishes its focus effects.
    const frame = requestAnimationFrame(() => {
      textInputRef.current?.focus({ preventScroll: true })
    })
    return () => { cancelAnimationFrame(frame) }
  }, [state.inputMode])

  const visibleEvents = useMemo(
    () => state.events.filter(event => event.seq > hiddenBeforeSeq).slice(-2_000),
    [hiddenBeforeSeq, state.events],
  )
  const connected = state.remote.status === 'connected'
  const busy = state.remote.status === 'opening' || state.remote.status === 'closing'
  const synchronizationStopped = state.syncFault !== undefined
  const disconnectAvailable = connected
    || (synchronizationStopped && state.remote.status !== 'disconnected')
  const terminalInputEnabled = connected && !synchronizationStopped
  const synchronizationError = state.syncFault ?? state.syncError
  const checkpointKey = `${state.remote.sessionId ?? 'disconnected'}:${hiddenBeforeSeq}`

  const sendDraft = async () => {
    if (!terminalInputEnabled || sendInFlightRef.current || draft.length === 0) return
    const text = draft
    sendInFlightRef.current = true
    setSending(true)
    try {
      await store.sendBufferedText(text)
      uiMemory.textHistory.record(text)
      setDraft(current => current === text ? '' : current)
    } catch {
      // The store displays the error; retain the draft for retry.
    } finally {
      sendInFlightRef.current = false
      setSending(false)
      textInputRef.current?.focus({ preventScroll: true })
    }
  }

  const toggleConnection = async () => {
    if (disconnectAvailable) {
      await store.disconnect()
      return
    }
    const parsedBaud = Number(state.baudRate)
    if (state.selectedPath === '' || !Number.isSafeInteger(parsedBaud) || parsedBaud < 1) return
    await store.connect({ path: state.selectedPath, baudRate: parsedBaud })
  }

  const setTerminalFindOpen = (open: boolean) => {
    if (open) {
      setMode('text')
      setFollow(false)
    }
    setFindOpen(open)
  }

  const terminal = mode === 'text' ? (
    <XtermSerialTerminal
      key={checkpointKey}
      events={visibleEvents}
      connected={terminalInputEnabled && state.inputMode === 'terminal'}
      follow={follow}
      lineEnding={state.lineEnding}
      checkpointKey={checkpointKey}
      checkpointBaseSeq={hiddenBeforeSeq}
      checkpointAllowed={!state.gapDetected}
      checkpointCache={uiMemory.checkpointCache}
      findOpen={findOpen}
      onFindOpenChange={setTerminalFindOpen}
      emptyLabel={synchronizationStopped
        ? 'Serial synchronization stopped. Disconnect or reload the Remote plugin to recover.'
        : connected
          ? state.inputMode === 'terminal'
            ? 'Connected: Tab, arrows, paste, and terminal controls are sent directly to the board.'
            : 'Connected: edit text below, then send the complete message.'
          : 'Select a serial port and baud rate, then connect.'}
      onTextInput={text => state.inputMode === 'terminal' ? store.sendTerminalText(text) : Promise.resolve()}
      onBinaryInput={dataBase64 => state.inputMode === 'terminal' ? store.sendTerminalBinary(dataBase64) : Promise.resolve()}
    />
  ) : (
    <div className="dsh-serial-hex-log" role="log" aria-label="Raw serial byte events">
      {visibleEvents.map(event => <HexRow key={`${event.sessionId}:${event.seq}`} event={event} />)}
    </div>
  )

  return (
    <section className="dsh-serial-console" aria-label="Serial Console">
      <header className="dsh-serial-toolbar">
        <span className={`dsh-serial-status is-${state.remote.status}`} aria-label={state.remote.status} />
        <select
          aria-label="Serial port"
          value={state.selectedPath}
          disabled={connected || busy}
          onChange={event => { store.setSelectedPath(event.target.value) }}
        >
          {state.ports.length === 0 && <option value="">No serial ports</option>}
          {state.ports.map(port => (
            <option key={`${port.path}:${port.serialNumber ?? ''}`} value={port.path}>
              {port.friendlyName === undefined ? port.path : `${port.path} — ${port.friendlyName}`}
            </option>
          ))}
        </select>
        <input
          aria-label="Baud rate"
          className="dsh-serial-baud"
          value={state.baudRate}
          disabled={connected || busy}
          inputMode="numeric"
          list={baudRateListId}
          onChange={event => { store.setBaudRate(event.target.value) }}
        />
        <datalist id={baudRateListId}>
          {COMMON_BAUD_RATES.map(rate => <option key={rate} value={rate} />)}
        </datalist>
        <button
          type="button"
          disabled={disconnectAvailable
            ? busy && !synchronizationStopped
            : busy || state.selectedPath === '' || synchronizationStopped}
          onClick={() => { void toggleConnection() }}
        >
          {disconnectAvailable ? 'Disconnect' : busy ? state.remote.status : 'Connect'}
        </button>
        <select
          aria-label="Line ending"
          value={state.lineEnding}
          disabled={!terminalInputEnabled}
          title="Line ending appended when sending text or pressing Enter in terminal mode"
          onChange={event => { store.setLineEnding(event.target.value as SerialLineEnding) }}
        >
          <option value="cr">CR</option>
          <option value="crlf">CRLF</option>
          <option value="lf">LF</option>
          <option value="none">None</option>
        </select>
        <select
          aria-label="Input mode"
          value={state.inputMode}
          onChange={event => { store.setInputMode(event.target.value as SerialInputMode) }}
        >
          <option value="text">Text mode</option>
          <option value="terminal">Terminal mode (live)</option>
        </select>
        <button
          type="button"
          onClick={() => {
            const next = !follow
            if (next) setFindOpen(false)
            setFollow(next)
          }}
          aria-pressed={follow}
        >
          Follow {follow ? '✓' : '–'}
        </button>
        <button
          type="button"
          onClick={() => {
            const next = mode === 'text' ? 'hex' : 'text'
            if (next === 'hex') setFindOpen(false)
            setMode(next)
          }}
        >
          {mode.toUpperCase()}
        </button>
        <button
          type="button"
          onClick={() => { setTerminalFindOpen(!findOpen) }}
          aria-pressed={findOpen}
          title="Find in terminal (Ctrl+F)"
        >
          Find {findOpen ? '✓' : '–'}
        </button>
        <button
          type="button"
          onClick={() => {
            setFindOpen(false)
            const next = state.events.at(-1)?.seq ?? hiddenBeforeSeq
            uiMemory.hiddenBeforeSeq = next
            uiMemory.checkpointCache.current = undefined
            setHiddenBeforeSeq(next)
          }}
          title="Only clears this terminal; Host audit logs are retained"
        >
          Clear view
        </button>
        <button type="button" onClick={() => { downloadEvents(state.events) }}>Export</button>
      </header>

      {state.gapDetected && (
        <div className="dsh-serial-warning">Some in-memory events expired. Export the Host audit log for complete evidence.</div>
      )}
      {synchronizationError !== undefined && <div className="dsh-serial-error">{synchronizationError}</div>}
      {state.lastError !== undefined && <div className="dsh-serial-error">{state.lastError}</div>}

      <div className="dsh-serial-workbench">
        <div className="dsh-serial-terminal-pane">{terminal}</div>
      </div>
      {state.inputMode === 'text' && (
        <form className="dsh-serial-text-input" onSubmit={event => { event.preventDefault(); void sendDraft() }}>
          <textarea
            ref={textInputRef}
            aria-label="Serial text input"
            placeholder="Enter: send · Shift+Enter: new line · ↑/↓: history"
            rows={textInputRows(draft)}
            wrap="off"
            value={draft}
            readOnly={sending}
            onChange={event => {
              uiMemory.textHistory.reset()
              setDraft(event.target.value)
            }}
            onKeyDown={event => {
              if (sending || event.nativeEvent.isComposing) return
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void sendDraft()
                return
              }
              if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
              const input = event.currentTarget
              if (canNavigateTextHistory(event.key, draft, input.selectionStart, input.selectionEnd)) {
                const recalled = event.key === 'ArrowUp'
                  ? uiMemory.textHistory.previous(draft)
                  : uiMemory.textHistory.next()
                if (recalled === undefined) return
                event.preventDefault()
                setDraft(recalled)
              }
            }}
          />
          <button type="submit" disabled={!terminalInputEnabled || sending || draft.length === 0}>
            {sending ? 'Sending…' : 'Send'}
          </button>
        </form>
      )}
    </section>
  )
}

function memoryFor(store: SerialConsoleStore): SerialConsoleUiMemory {
  const existing = UI_MEMORY.get(store)
  if (existing !== undefined) return existing
  const created: SerialConsoleUiMemory = {
    hiddenBeforeSeq: 0,
    checkpointCache: createTerminalCheckpointCache<XtermTerminalCheckpointPayload>(),
    textHistory: new TextInputHistory(),
  }
  UI_MEMORY.set(store, created)
  return created
}

function HexRow({ event }: { event: SerialEvent }) {
  const time = new Date(event.timestamp).toLocaleTimeString(undefined, { hour12: false })
  if (event.type === 'rx') {
    return (
      <div className="dsh-serial-row is-rx">
        <time>{time}</time><Actor actor="board" /><span>{hexBytes(event.dataBase64)}</span>
      </div>
    )
  }
  if (event.type === 'tx') {
    return (
      <div className={`dsh-serial-row is-${event.actor}`} title={event.toolCallId}>
        <time>{time}</time><Actor actor={event.actor} /><span>{hexBytes(event.dataBase64)}</span>
      </div>
    )
  }
  if (event.type === 'marker') {
    return (
      <div className="dsh-serial-row is-system">
        <time>{time}</time><Actor actor={event.actor} /><span>── {event.label} ──</span>
      </div>
    )
  }
  if (event.type === 'error') {
    return (
      <div className="dsh-serial-row is-error">
        <time>{time}</time><Actor actor="system" /><span>{event.code}: {event.message}</span>
      </div>
    )
  }
  return (
    <div className="dsh-serial-row is-system">
      <time>{time}</time><Actor actor="system" />
      <span>{event.status}{event.message === undefined ? '' : ` — ${event.message}`}</span>
    </div>
  )
}

function Actor({ actor }: { actor: 'board' | 'model' | 'user' | 'system' }) {
  return <span className={`dsh-serial-actor is-${actor}`}>{actor.toUpperCase()}</span>
}

function hexBytes(dataBase64: string): string {
  return decodeBase64(dataBase64).map(byte => byte.toString(16).padStart(2, '0')).join(' ')
}

function decodeBase64(value: string): number[] {
  return [...globalThis.atob(value)].map(character => character.charCodeAt(0))
}

function downloadEvents(events: readonly SerialEvent[]): void {
  const body = events.map(event => JSON.stringify(event)).join('\n')
  const url = URL.createObjectURL(new Blob([body, body.length === 0 ? '' : '\n'], { type: 'application/x-ndjson' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `serial-console-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`
  anchor.click()
  URL.revokeObjectURL(url)
}
