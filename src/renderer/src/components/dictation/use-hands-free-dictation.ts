import { useEffect, useEffectEvent, useRef, type RefObject } from 'react'
import { INPUT_PROXY_SELECTOR, isEditableTarget } from '@/lib/text-input/focus/editable-target'
import type { DictationState } from '#shared/speech/speech-types'
import {
  shownDictationChat,
  subscribeDictationComposerTargets,
  type DictationComposerTarget
} from '@/store/slices/dictation/dictation-composer-registry'
import { focusedDictationComposer } from './dictation-insertion-target'
import { isDictationUnderway } from './dictation-session-machine'

// One click moves focus several times; only where it ends up counts.
const SETTLE_MS = 50

/** What hands-free does now: it listens in the chat the user is in, and nowhere else. */
export function handsFreeAction(now: {
  phase: DictationState
  /** The chat the user is in; null outside chats and while the window is not in front. */
  chat: string | null
  /** The chat the running dictation writes into; null for a dictation started elsewhere. */
  dictated: string | null
  /** A start failed: wait for the user's next move instead of retrying in a loop. */
  held: boolean
}): 'start' | 'stop' | null {
  if (isDictationUnderway(now.phase)) {
    return now.dictated !== null && now.dictated !== now.chat ? 'stop' : null
  }
  return now.chat !== null && !now.held && now.phase === 'idle' ? 'start' : null
}

function chatUserIsIn(last: string | undefined): DictationComposerTarget | null {
  if (!document.hasFocus() || document.visibilityState !== 'visible') {
    return null
  }
  const focused = focusedDictationComposer()
  if (focused) {
    return focused.chat ? focused : null
  }
  const active = document.activeElement
  // Typing in a terminal, page or other field is leaving the chat.
  return isEditableTarget(active) || active?.matches(`webview, ${INPUT_PROXY_SELECTOR}`)
    ? null
    : shownDictationChat(last)
}

export function useHandsFreeDictation(args: {
  on: boolean
  phase: DictationState
  /** The speech model's download is being offered or running. */
  settingUp: boolean
  /** Set when a dictation fails; the user's next move clears it. */
  held: RefObject<boolean>
  dictatedChat: () => string | null
  start: (chat: DictationComposerTarget) => void
  stop: () => void
}): void {
  const { on, phase, settingUp, held } = args
  const lastScope = useRef<string | undefined>(undefined)

  const follow = useEffectEvent(() => {
    if (!on || settingUp) {
      return
    }
    const chat = chatUserIsIn(lastScope.current)
    const action = handsFreeAction({
      phase,
      chat: chat?.scopeKey ?? null,
      dictated: args.dictatedChat(),
      held: held.current
    })
    if (action === 'stop') {
      args.stop()
    } else if (action === 'start' && chat) {
      lastScope.current = chat.scopeKey
      held.current = true
      args.start(chat)
    }
  })
  useEffect(() => {
    if (phase === 'listening' || phase === 'stopping') {
      held.current = false
    }
    follow()
  }, [phase, held])

  const stopOwn = useEffectEvent(() => {
    if (args.dictatedChat() !== null) {
      args.stop()
    }
  })
  useEffect(() => {
    if (!on || settingUp) {
      return
    }
    let timer: number | undefined
    const followSoon = (): void => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => follow(), SETTLE_MS)
    }
    const userMoved = (): void => {
      held.current = false
      followSoon()
    }
    userMoved()
    const unsubscribe = subscribeDictationComposerTargets(followSoon)
    document.addEventListener('focusin', userMoved)
    document.addEventListener('focusout', followSoon)
    document.addEventListener('visibilitychange', followSoon)
    window.addEventListener('focus', userMoved)
    window.addEventListener('blur', followSoon)
    return () => {
      window.clearTimeout(timer)
      unsubscribe()
      document.removeEventListener('focusin', userMoved)
      document.removeEventListener('focusout', followSoon)
      document.removeEventListener('visibilitychange', followSoon)
      window.removeEventListener('focus', userMoved)
      window.removeEventListener('blur', followSoon)
      stopOwn()
    }
  }, [on, settingUp, held])
}
