import { readFileSync } from 'node:fs'
import { evaluatePluginCompatibility } from '@deepseek-ai/dsh-app-boot'
import { validateTypertManifest } from '@deepseek-ai/dsh-typert-loader'
import { describe, expect, it } from 'vitest'
import { TYPERT } from '../src/harness/typert.js'

describe('DSH published runtime compatibility', () => {
  it('passes the official install preflight and rejects the old runtime', () => {
    const manifest = readManifest()
    expect(evaluatePluginCompatibility(manifest, {}, '0.2.0-rc.2')).toBeUndefined()
    expect(evaluatePluginCompatibility(manifest, {}, '0.2.1-rc.3')).toBeUndefined()
    expect(evaluatePluginCompatibility(manifest, {}, '0.2.2-rc.5')).toBeUndefined()
    expect(evaluatePluginCompatibility(manifest, {}, '0.3.0-rc.1')).toBeUndefined()
    expect(evaluatePluginCompatibility(manifest, {}, '0.3.0-rc.2')).toBeUndefined()
    expect(evaluatePluginCompatibility(manifest, {}, '0.3.0-rc.4')).toBeUndefined()
    expect(evaluatePluginCompatibility(manifest, {}, '0.1.0-rc.7')).toBeDefined()
    expect(evaluatePluginCompatibility(manifest, {}, '0.4.0-rc.1')).toBeUndefined()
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
  readonly peerDependencies: Readonly<Record<string, string>>
}

function readManifest(): RuntimeManifest {
  return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as RuntimeManifest
}
