import { readFileSync } from 'node:fs'
import { evaluatePluginCompatibility } from '@deepseek-ai/dsh-app-boot'
import { validateTypertManifest } from '@deepseek-ai/dsh-typert-loader'
import { describe, expect, it } from 'vitest'
import { TYPERT } from '../src/harness/typert.js'

describe('DSH 0.2 runtime compatibility range', () => {
  it('keeps host and peer ranges aligned', () => {
    const manifest = readManifest()
    const range = '>=0.2.1-rc.2 <0.3.0-0'
    expect(manifest.engines.dsh).toBe(range)
    for (const dependency of [
      '@deepseek-ai/dsh-system-prompt',
      '@deepseek-ai/dsh-tools',
      '@deepseek-ai/dsh-typert-protocol',
      '@deepseek-ai/dsh-client-ui-primitives',
    ]) {
      expect(manifest.peerDependencies[dependency], dependency).toBe(range)
    }
  })

  it('accepts the supported 0.2 line and rejects both compatibility boundaries', () => {
    const manifest = readManifest()
    for (const version of ['0.2.1-rc.2', '0.2.1-rc.3', '0.2.1', '0.2.2-rc.1', '0.2.99']) {
      expect(evaluatePluginCompatibility(manifest, {}, version), version).toBeUndefined()
    }
    for (const version of ['0.2.1-rc.1', '0.2.0-rc.2', '0.1.0-rc.7', '0.3.0-0', '0.3.0-rc.1', '0.3.0']) {
      expect(evaluatePluginCompatibility(manifest, {}, version), version).toBeDefined()
    }
  })

  it('passes the official Typert manifest validator', () => {
    expect(validateTypertManifest(TYPERT.package, TYPERT)).toBe(TYPERT)
    for (const descriptor of TYPERT.invocations) {
      expect(descriptor.result.mode).toBe('strict')
      if (descriptor.result.mode === 'strict') expect(descriptor.result.create().parse).toBeTypeOf('function')
    }
  })
})

type RuntimeManifest = {
  readonly name: string
  readonly version: string
  readonly engines: { readonly dsh: string }
  readonly peerDependencies: Readonly<Record<string, string>>
}

function readManifest(): RuntimeManifest {
  return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as RuntimeManifest
}
