import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { SttRecognizerPost } from './stt-recognizer'
import { createTranscribeCppRecognizer } from './stt-transcribe-cpp-recognizer'

// Samples above zero are speech; a decode answers with its length in tenths of a second.
const ENGINE = `
const FRAME = 512
export class Aborted extends Error {}
export class OutputTruncated extends Error {}
export const initialize = async () => {}
export class TranscribeModel {
  static load = async () => new TranscribeModel()
  capabilities = { languages: [], nativeSampleRate: 16000, supportsStreaming: false }
  vadInfo = { sampleRate: 16000, frameSamples: FRAME }
  supports() { return false }
  createSession() {
    return { run: async (audio) => ({ text: 'words' + Math.round(audio.length / 1600) }) }
  }
  createVadSession() {
    let rest = []
    return {
      dispose() {},
      streamFlush: async () => ({ probs: [] }),
      streamFeed: async (samples) => {
        rest = [...rest, ...samples]
        const probs = []
        while (rest.length >= FRAME) probs.push(rest.splice(0, FRAME)[0] > 0 ? 1 : 0)
        return { probs }
      }
    }
  }
}`

it('shows words while they are spoken and hands them over at a pause, without a stop', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'stt-'))
  try {
    mkdirSync(join(dir, 'transcribe-cpp', 'dist'), { recursive: true })
    writeFileSync(join(dir, 'transcribe-cpp', 'package.json'), '{"type":"module"}')
    writeFileSync(join(dir, 'transcribe-cpp', 'dist', 'index.js'), ENGINE)
    const events: Parameters<SttRecognizerPost>[0][] = []
    const init = {
      speechModulesDir: dir,
      modelDir: dir,
      files: ['model.gguf'],
      vadModelPath: join(dir, 'vad.gguf'),
      sampleRate: 16000
    }
    const recognizer = await createTranscribeCppRecognizer(init, (event) => events.push(event))
    const say = async (seconds: number, level: number): Promise<void> => {
      for (let i = 0; i < seconds * 10; i++) {
        await recognizer.feed('a', new Float32Array(1600).fill(level), 16000)
      }
    }
    await say(2, 0.5)
    expect(events.some((event) => event.type === 'partial' && event.text)).toBe(true)
    expect(events.some((event) => event.type === 'chunk')).toBe(false)
    await say(2, 0)
    expect(events.filter((event) => event.type === 'chunk' && event.text)).toHaveLength(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
