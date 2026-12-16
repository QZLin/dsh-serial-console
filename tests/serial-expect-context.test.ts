import { describe, expect, it } from 'vitest'
import { SerialSessionManager } from '../src/serial/session-manager.js'
import { FakeSerialTransportFactory } from './fake-transport.js'

function manager(factory: FakeSerialTransportFactory, ringCapacity = 20) {
  let wall = 1_700_000_000_000
  let monotonic = 10
  return new SerialSessionManager(factory, {
    ringCapacity,
    snapshotLimit: ringCapacity,
    createSessionId: () => 'serial-session-test',
    now: () => wall++,
    monotonicNow: () => monotonic++,
  })
}

describe('serial expect context', () => {
  it('returns surrounding RX text before and after the match on request', async () => {
    const factory = new FakeSerialTransportFactory()
    const serial = manager(factory)
    await serial.connect({ path: 'COM_TEST', baudRate: 115_200 })
    const waiting = serial.waitForText({ pattern: 'version', contextChars: 8, timeoutMs: 1_000 })

    factory.transports[0]?.emitData(new TextEncoder().encode('boot ok\nversion 1.2.3 ready\n'))

    await expect(waiting).resolves.toMatchObject({
      match: 'version',
      before: 'boot ok\n',
      after: ' 1.2.3 r',
    })
  })

  it('omits context fields when contextChars is not requested', async () => {
    const factory = new FakeSerialTransportFactory()
    const serial = manager(factory)
    await serial.connect({ path: 'COM_TEST', baudRate: 115_200 })
    const waiting = serial.waitForText({ pattern: 'ready', timeoutMs: 1_000 })

    factory.transports[0]?.emitData(new TextEncoder().encode('ready'))

    const result = await waiting
    expect(result.before).toBeUndefined()
    expect(result.after).toBeUndefined()
  })

  it('clamps oversized context requests to the hard cap', async () => {
    const factory = new FakeSerialTransportFactory()
    const serial = manager(factory)
    await serial.connect({ path: 'COM_TEST', baudRate: 115_200 })
    const waiting = serial.waitForText({ pattern: 'mid', contextChars: 1_000_000, timeoutMs: 1_000 })

    factory.transports[0]?.emitData(new TextEncoder().encode('left-mid-right'.repeat(100)))

    const result = await waiting
    expect(result.before!.length).toBeLessThanOrEqual(8_192)
    expect(result.after!.length).toBeLessThanOrEqual(8_192)
  })

  it('rejects invalid contextChars values', () => {
    const factory = new FakeSerialTransportFactory()
    const serial = manager(factory)
    expect(() => serial.waitForText({ pattern: 'x', contextChars: -1 }))
      .toThrow('contextChars must be a non-negative safe integer')
    expect(() => serial.waitForText({ pattern: 'x', contextChars: Number.NaN }))
      .toThrow('contextChars must be a non-negative safe integer')
  })
})
