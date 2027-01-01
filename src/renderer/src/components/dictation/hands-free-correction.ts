import { useCallback, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  runtimeRpcTargetForAuthorityKey,
  runtimeTargetForOwnerEnvironment
} from '@/runtime/rpc/targets/runtime-client-target'
import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft
} from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { replaceNativeChatComposerDraftText } from '@/store/native-chat/drafts/native-chat-composer-draft-insertion'
import { nativeChatComposerScopeDestination } from '@/store/native-chat/mounted-composers/native-chat-composer-destination'
import {
  getDictationComposerElement,
  type DictationComposerTarget
} from '@/store/slices/dictation/dictation-composer-registry'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { isTuiAgent } from '#shared/agent-launch/catalog/tui-agent-config'
import { setSourceControlActionDefault } from '#shared/source-control/ai/recipes/source-control-ai-actions'
import { normalizeSourceControlAiSettings } from '#shared/source-control/ai/settings/source-control-ai-settings'
import { resolveSourceControlAiForOperation } from '#shared/source-control/ai/source-control-ai-operation-resolution'
import { dictationCorrectionWord } from '#shared/speech/dictation/dictation-cleanup'
import { buildDictationCorrectionPrompt } from '#shared/speech/dictation/dictation-correction'
import {
  dictationTermsFor,
  dictationVocabulary
} from '#shared/speech/dictation/dictation-dictionary'
import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'
import type { DictationContext } from '#shared/speech/speech-types'
import { insertText } from './dictation-insertion-target'
import { SpokenDraftText, type SpokenFix } from './spoken-draft-text'

// Gathers the phrases of a few breaths into one request.
const GATHER_MS = 1500
const REPLY_TIMEOUT_MS = 30_000
// Send waits this long for the correction; then the message goes out as heard.
const SEND_WAIT_MS = 20_000
// Words wait for a pause in the user's typing, so they don't land inside a word.
const TYPING_PAUSE_MS = 700
const CHAT_MESSAGES = 4
const CHAT_CHARS = 3000

type Listening = {
  target: DictationComposerTarget
  context: DictationContext
  /** The chat's latest messages, kept for a correction that runs after the user left the chat. */
  chat?: string
}

/** The server the chat runs on. Null for a chat of this computer, where no agent may be started. */
function chatServer({ target, context }: Listening): RuntimeClientTarget | null {
  const server = target.chat?.environmentId
    ? runtimeTargetForOwnerEnvironment(target.chat.environmentId)
    : runtimeRpcTargetForAuthorityKey(
        getExecutionHostIdForWorktree(useAppStore.getState(), context.worktreeId)
      )
  return server?.kind === 'environment' ? server : null
}

function latestChatMessages(root: HTMLElement): string {
  const rows = root
    .closest('[data-native-chat-root]')
    ?.querySelectorAll('[data-native-chat-message-id], [data-native-chat-message-author]')
  return [...(rows ?? [])]
    .slice(-CHAT_MESSAGES)
    .map((row) => row.textContent?.trim() ?? '')
    .filter(Boolean)
    .join('\n\n')
    .slice(-CHAT_CHARS)
}

/** The chat's own agent, which gets the message anyway; null when it can't or shall not correct. */
function correctingAgent(listening: Listening) {
  const { settings } = useAppStore.getState()
  const agentId = listening.target.chat?.agent
  const server = chatServer(listening)
  if (
    !settings ||
    settings.voice?.handsFreeCorrection === false ||
    !server ||
    !isTuiAgent(agentId)
  ) {
    return null
  }
  const config = normalizeSourceControlAiSettings(
    settings.sourceControlAi,
    settings.commitMessageAi
  )
  const resolved = resolveSourceControlAiForOperation({
    settings: {
      ...settings,
      sourceControlAi: {
        ...config,
        actions: setSourceControlActionDefault(config.actions, 'dictationCleanup', { agentId })
      }
    },
    operation: 'dictationCleanup'
  })
  return resolved.ok ? { voice: settings.voice, server, params: resolved.value.params } : null
}

async function askChatAgent(listening: Listening, message: string): Promise<string | null> {
  const agent = correctingAgent(listening)
  if (!agent) {
    return null
  }
  const { context, target } = listening
  const shown = getDictationComposerElement(target.scopeKey ?? '')
  if (shown) {
    listening.chat = latestChatMessages(shown)
  }
  const { text } = await callRuntimeRpc<RpcResultByMethod['speech.dictation.correct']>(
    agent.server,
    'speech.dictation.correct',
    {
      prompt: buildDictationCorrectionPrompt({
        message,
        chat: listening.chat ?? '',
        terms: dictationVocabulary(
          dictationTermsFor(agent.voice, {
            dictationTerms: context.repoTerms,
            displayName: context.repoName
          })
        ),
        correctionWord: dictationCorrectionWord(agent.voice)
      }),
      sourceControlAiResolvedParams: agent.params
    },
    { timeoutMs: REPLY_TIMEOUT_MS }
  )
  return text
}

let waitingToLand = 0

/** Words were heard that are not in the draft yet. */
export function hasWordsToLand(): boolean {
  return waitingToLand > 0
}

const sendListeners = new Set<() => void>()

function createDraftCorrector(listening: Listening) {
  const spoken = new SpokenDraftText()
  const scopeKey = (): string => listening.target.scopeKey ?? ''
  const readDraft = (): string => readNativeChatComposerDraft(scopeKey()).text
  let landing = false
  let running: Promise<void> | null = null
  /** The last request brought no correction. */
  let missed = false
  /** Set while Send waits for the correction; ends the wait. */
  let sendNow: (() => void) | null = null
  let typedAt = Number.NEGATIVE_INFINITY
  let timer: number | undefined

  const apply = ({ part: { start, end }, text }: SpokenFix): boolean => {
    const box = nativeChatComposerScopeDestination(scopeKey())
    if (box?.correctText) {
      return box.correctText(spoken.text, start, end, text)
    }
    replaceNativeChatComposerDraftText(scopeKey(), start, end, text)
    return true
  }
  const correct = async (): Promise<void> => {
    spoken.typed(readDraft())
    const request = spoken.request(missed)
    if (!request) {
      return
    }
    const reply = await askChatAgent(listening, request.message).catch((error: unknown) => {
      // The reason can quote the dictated words.
      console.warn('[dictation] correction failed:', error instanceof Error ? error.name : '')
      return null
    })
    missed = !reply?.includes('<spoken')
    spoken.typed(readDraft())
    for (const fix of spoken.fixes(request, reply ?? '')) {
      landing = true
      if (apply(fix)) {
        spoken.fixed(fix)
      } else {
        missed = true
      }
      landing = false
    }
  }
  const run = (): Promise<void> => {
    window.clearTimeout(timer)
    timer = undefined
    running = correct().finally(() => {
      running = null
      correctSoon()
    })
    return running
  }
  const correctSoon = (): void => {
    if (timer === undefined && !running && !sendNow && spoken.hasNewWords) {
      timer = window.setTimeout(() => void run(), GATHER_MS)
    }
  }
  const correctRest = async (): Promise<void> => {
    await running
    if (spoken.hasNewWords || missed) {
      await run()
    }
  }
  /** Dictated words in the draft still lack a correction that the chat's agent can give. */
  const isUncorrected = (): boolean =>
    spoken.hasWords &&
    (running !== null || missed || spoken.hasNewWords) &&
    correctingAgent(listening) !== null
  return {
    listening,
    isUncorrected,
    insert: async (text: string): Promise<boolean> => {
      waitingToLand++
      try {
        // Words said after Send belong to the next message.
        while (sendNow || performance.now() - typedAt < TYPING_PAUSE_MS) {
          await new Promise((resolve) => window.setTimeout(resolve, 100))
        }
        spoken.typed(readDraft())
        landing = true
        const landed = insertText(text, listening.target)
        landing = false
        spoken.landed(readDraft())
        correctSoon()
        return await landed
      } finally {
        waitingToLand--
      }
    },
    /** Each edit by hand is seen on its own, so only the words it touches count as typed. */
    unwatch: subscribeToNativeChatComposerDraft(scopeKey(), () => {
      if (!landing) {
        spoken.typed(readDraft())
        typedAt = performance.now()
      }
    }),
    finishForSend: (): Promise<void> | null => {
      spoken.typed(readDraft())
      if (!isUncorrected()) {
        return null
      }
      window.clearTimeout(timer)
      timer = undefined
      const wait = Promise.withResolvers<void>()
      const limit = window.setTimeout(wait.resolve, SEND_WAIT_MS)
      sendNow = wait.resolve
      sendListeners.forEach((listener) => listener())
      void correctRest().then(wait.resolve, wait.resolve)
      return wait.promise.then(() => {
        window.clearTimeout(limit)
        sendNow = null
        // The next words wait until this message has left the draft.
        typedAt = performance.now()
        sendListeners.forEach((listener) => listener())
      })
    },
    isHoldingSend: () => sendNow !== null,
    sendNow: () => sendNow?.()
  }
}

const correctors = new Set<ReturnType<typeof createDraftCorrector>>()

const correctorOf = (scopeKey: string | undefined) =>
  [...correctors].find(({ listening }) => listening.target.scopeKey === scopeKey)

/** Inserts dictated words into a chat's draft and has them corrected by meaning while the user talks on. */
export function correctedInsertion(
  target: DictationComposerTarget,
  context: DictationContext
): (text: string) => Promise<boolean> {
  let corrector = correctorOf(target.scopeKey)
  for (const other of correctors) {
    if (other !== corrector && !other.isUncorrected()) {
      other.unwatch()
      correctors.delete(other)
    }
  }
  if (corrector) {
    // The same draft can come back in a new element.
    Object.assign(corrector.listening, { target, context })
  } else {
    corrector = createDraftCorrector({ target, context })
    correctors.add(corrector)
  }
  return corrector.insert
}

/** Before a draft is sent: corrects its dictated words that have no correction yet. Null when there is nothing to wait for. */
export function correctBeforeSend(scopeKey: string | undefined): Promise<void> | null {
  return correctorOf(scopeKey)?.finishForSend() ?? null
}

/** A second Send while the first waits for the correction: it goes out as it is. False when none waits. */
export function sendWithoutCorrection(scopeKey: string | undefined): boolean {
  const corrector = correctorOf(scopeKey)
  const waits = corrector?.isHoldingSend() === true
  corrector?.sendNow()
  return waits
}

/** This draft is on its way out and only waits for its correction. */
export function useIsCorrectingBeforeSend(scopeKey: string): boolean {
  return useSyncExternalStore(
    useCallback((listener: () => void) => {
      sendListeners.add(listener)
      return () => sendListeners.delete(listener)
    }, []),
    () => correctorOf(scopeKey)?.isHoldingSend() === true
  )
}
