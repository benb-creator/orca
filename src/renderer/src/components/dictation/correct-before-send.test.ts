// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { insertNativeChatComposerDraftText } from '@/store/native-chat/drafts/native-chat-composer-draft-insertion'
import { clearDraftMemoryForTests } from '@/store/native-chat/drafts/native-chat-composer-draft-memory'
import {
  readNativeChatComposerDraft,
  updateNativeChatComposerDraft
} from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { registerDictationComposerTarget } from '@/store/slices/dictation/dictation-composer-registry'
import { createDictationKeptRecording } from './dictation-kept-recording'
import type { DictationSession } from './dictation-session-machine'
import { createDictationTranscriptDelivery } from './dictation-transcript-delivery'
import { correctedInsertion } from './hands-free-correction'
import { useDictationQueuedSend, useSendAfterDictation } from './use-dictation-queued-send'

const agent = vi.hoisted(() => ({ correct: vi.fn() }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: agent.correct }))
// The whole app store takes a minute to load; only the settings matter here.
vi.mock('@/store', () => ({ useAppStore: { getState: () => ({ settings: {} }) } }))

let chats = 0
let scope = ''
let sent: string[] = []
const root = { current: document.createElement('div') }
const draft = (): string => readNativeChatComposerDraft(scope).text

/** Takes the draft as a send does. */
function takeDraft(): void {
  sent.push(draft())
  updateNativeChatComposerDraft(scope, { text: '' }, 'immediate')
}

function openChat() {
  const say = correctedInsertion(
    {
      kind: 'composer',
      root: root.current,
      scopeKey: scope,
      chat: { agent: 'codex', environmentId: 'env-1' },
      insert: (text) => {
        insertNativeChatComposerDraftText(scope, text, { dictated: true })
        return true
      }
    },
    {}
  )
  const composer = renderHook(
    ({ shown }) =>
      useSendAfterDictation(
        root,
        () => takeDraft(),
        shown,
        shown === scope
          ? async () => {
              takeDraft()
              return true
            }
          : undefined
      ),
    { initialProps: { shown: scope } }
  )
  return { say, composer, pressEnter: () => act(() => composer.result.current()) }
}

/** The agent's pending answer. */
function agentAnswersLater(): (text: string | null) => Promise<void> {
  const answer = Promise.withResolvers<{ text: string }>()
  agent.correct.mockReturnValueOnce(answer.promise)
  return (text) =>
    act(async () => {
      if (text === null) {
        answer.reject(new Error('offline'))
      } else {
        answer.resolve({ text: `<spoken id="1">${text}</spoken>` })
      }
      await answer.promise.catch(() => undefined)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
}

beforeEach(() => {
  scope = structuredAgentSessionDraftScopeKey(`chat-${++chats}`)
  sent = []
})

afterEach(() => {
  cleanup()
  agent.correct.mockReset()
  clearDraftMemoryForTests()
})

it('Enter right after speaking sends the corrected words, and later words stay for the next message', async () => {
  const { say, pressEnter } = openChat()
  const answer = agentAnswersLater()
  await say('the brows are opens')
  pressEnter()
  const next = say('and then')
  expect(sent).toEqual([])
  await answer('The browser opens.')
  expect(sent).toEqual(['The browser opens.'])
  await next
  expect(draft()).toBe('and then')
})

it('Enter before the last words are recognized waits for them and for their correction', async () => {
  const { say, pressEnter } = openChat()
  const unregister = registerDictationComposerTarget(root.current, () => true, scope)
  const sessionRef: { current: DictationSession } = {
    current: { phase: 'listening', run: 1, sessionId: 'speech', heardFinalText: true }
  }
  const deliver = createDictationTranscriptDelivery(false, say)
  const keptRef = { current: createDictationKeptRecording(null, deliver, {}) }
  const dictation = renderHook(() => useDictationQueuedSend(sessionRef, keptRef))
  const answer = agentAnswersLater()
  pressEnter()
  deliver('the brows are opens', keptRef.current.target)
  await act(() => dictation.result.current.release(1, true))
  expect(sent).toEqual([])
  await answer('The browser opens.')
  expect(sent).toEqual(['The browser opens.'])
  unregister()
})

it('corrects and sends the message of a chat the user left right after Enter', async () => {
  const { say, composer, pressEnter } = openChat()
  const answer = agentAnswersLater()
  await say('the brows are opens')
  pressEnter()
  composer.rerender({ shown: 'another chat' })
  composer.unmount()
  await answer('The browser opens.')
  expect(sent).toEqual(['The browser opens.'])
})

it('asks once more after a failure, and a second Enter sends at once', async () => {
  const { say, pressEnter } = openChat()
  const fails = agentAnswersLater()
  const answer = agentAnswersLater()
  await say('the brows are opens')
  await vi.waitFor(() => expect(agent.correct).toHaveBeenCalledTimes(1), 3000)
  await fails(null)
  pressEnter()
  await vi.waitFor(() => expect(agent.correct).toHaveBeenCalledTimes(2))
  expect(sent).toEqual([])
  pressEnter()
  await act(async () => undefined)
  expect(sent).toEqual(['the brows are opens'])
  await answer('The browser opens.')
  expect(sent).toHaveLength(1)
  expect(draft()).toBe('')
})
