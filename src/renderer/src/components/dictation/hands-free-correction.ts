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
import { nativeChatComposerScopeDestination } from '@/store/native-chat/mounted-composers/native-chat-composer-destination'
import type { DictationComposerTarget } from '@/store/slices/dictation/dictation-composer-registry'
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
import { SpokenDraftText } from './spoken-draft-text'

// Gathers the phrases of a few breaths into one request.
const GATHER_MS = 1500
const REPLY_TIMEOUT_MS = 30_000
// Words wait for a pause in the user's typing, so they don't land inside a word.
const TYPING_PAUSE_MS = 700
const CHAT_MESSAGES = 4
const CHAT_CHARS = 3000

type Listening = { target: DictationComposerTarget; context: DictationContext }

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

/** Asks the chat's own agent, which gets the message anyway; null when it can't correct. */
async function askChatAgent(listening: Listening, message: string): Promise<string | null> {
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
  if (!resolved.ok) {
    return null
  }
  const { context, target } = listening
  const { text } = await callRuntimeRpc<RpcResultByMethod['speech.dictation.correct']>(
    server,
    'speech.dictation.correct',
    {
      prompt: buildDictationCorrectionPrompt({
        message,
        chat: latestChatMessages(target.root),
        terms: dictationVocabulary(
          dictationTermsFor(settings.voice, {
            dictationTerms: context.repoTerms,
            displayName: context.repoName
          })
        ),
        correctionWord: dictationCorrectionWord(settings.voice)
      }),
      sourceControlAiResolvedParams: resolved.value.params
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

function createDraftCorrector(listening: Listening) {
  const spoken = new SpokenDraftText()
  const scopeKey = (): string => listening.target.scopeKey ?? ''
  const readDraft = (): string => readNativeChatComposerDraft(scopeKey()).text
  let landing = false
  let asking = false
  let typedAt = Number.NEGATIVE_INFINITY
  let timer: number | undefined

  const correct = async (): Promise<void> => {
    timer = undefined
    spoken.typed(readDraft())
    const request = spoken.request()
    if (!request) {
      return
    }
    asking = true
    const reply = await askChatAgent(listening, request.message).catch((error: unknown) => {
      // The reason can quote the dictated words.
      console.warn('[dictation] correction failed:', error instanceof Error ? error.name : '')
      return null
    })
    asking = false
    spoken.typed(readDraft())
    for (const fix of spoken.fixes(request, reply ?? '')) {
      const box = nativeChatComposerScopeDestination(scopeKey())
      const { start, end } = fix.part
      landing = true
      if (box?.correctText?.(spoken.text, start, end, fix.text)) {
        spoken.fixed(fix)
      }
      landing = false
    }
    correctSoon()
  }
  const correctSoon = (): void => {
    if (timer === undefined && !asking && spoken.hasNewWords) {
      timer = window.setTimeout(() => void correct(), GATHER_MS)
    }
  }
  return {
    insert: async (text: string): Promise<boolean> => {
      waitingToLand++
      try {
        while (performance.now() - typedAt < TYPING_PAUSE_MS) {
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
    watch: () =>
      subscribeToNativeChatComposerDraft(scopeKey(), () => {
        if (!landing) {
          spoken.typed(readDraft())
          typedAt = performance.now()
        }
      })
  }
}

let current: {
  listening: Listening
  corrector: ReturnType<typeof createDraftCorrector>
  unwatch: () => void
} | null = null

/** Inserts dictated words into a chat's draft and has them corrected by meaning while the user talks on. */
export function correctedInsertion(
  target: DictationComposerTarget,
  context: DictationContext
): (text: string) => Promise<boolean> {
  if (!current || current.listening.target.scopeKey !== target.scopeKey) {
    current?.unwatch()
    const listening = { target, context }
    const corrector = createDraftCorrector(listening)
    current = { listening, corrector, unwatch: corrector.watch() }
  }
  // The same draft can come back in a new element.
  Object.assign(current.listening, { target, context })
  return current.corrector.insert
}
