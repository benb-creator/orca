import { useCallback, useState, type RefObject } from 'react'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { dictatedDraftScope } from '@/store/slices/dictation/dictation-composer-registry'
import { getDefaultVoiceSettings } from '#shared/orca-profiles/constants'
import { dispatchDictationControl } from '../../../dictation/dictation-control-events'

/** A chat's lasting voice input: it listens in the chat the user is in and is paused elsewhere. */
export type NativeChatVoiceInput = 'off' | 'on' | 'paused'

export function useNativeChatDictation(
  textareaRef: RefObject<{ focus: () => void } | null>,
  disabled: boolean,
  /** A chat's draft: its microphone switches hands-free on and off. */
  chatScopeKey?: string
): {
  voiceInput?: NativeChatVoiceInput
  dictationDisabled: boolean
  isDictating: boolean
  isDictationHoldMode: boolean
  toggleDictation: () => void
  startHoldDictation: () => void
  stopHoldDictation: () => void
} {
  const [dictationPressed, setDictationPressed] = useState(false)
  const dictationState = useAppStoreKey('dictationState')
  const voiceSettings = useAppStoreKey('settings', (settings) => settings?.voice)
  const isDictating =
    dictationPressed ||
    dictationState === 'starting' ||
    dictationState === 'listening' ||
    dictationState === 'stopping'
  const dictationDisabled =
    !isDictating && (disabled || (isPairedWebClientWindow() && !voiceSettings?.enabled))
  const focusForDictation = useCallback(() => textareaRef.current?.focus(), [textareaRef])
  const handsFree = voiceSettings?.handsFree === true
  const isHoldMode = voiceSettings?.dictationMode === 'hold' && !(chatScopeKey && handsFree)
  // A dictation started by the shortcut keeps the plain Stop.
  const switchesHandsFree = chatScopeKey !== undefined && !isHoldMode && (handsFree || !isDictating)
  const toggleDictation = useCallback(() => {
    if (switchesHandsFree) {
      focusForDictation()
      const needsModel = !handsFree && !(voiceSettings?.enabled && voiceSettings.sttModel)
      void appStoreActions
        .updateSettings({
          voice: { ...(voiceSettings ?? getDefaultVoiceSettings()), handsFree: !handsFree }
        })
        .then(() => {
          // Offers the speech model's download; listening starts once it is there.
          if (needsModel) {
            dispatchDictationControl('toggle')
          }
        })
      return
    }
    if (isDictating) {
      dispatchDictationControl('stop')
    } else if (!dictationDisabled) {
      focusForDictation()
      dispatchDictationControl('toggle')
    }
  }, [
    dictationDisabled,
    focusForDictation,
    isDictating,
    switchesHandsFree,
    handsFree,
    voiceSettings
  ])
  const startHoldDictation = useCallback(() => {
    if (disabled || dictationDisabled || isDictating) {
      return
    }
    setDictationPressed(true)
    focusForDictation()
    dispatchDictationControl('start')
  }, [disabled, dictationDisabled, focusForDictation, isDictating])
  const stopHoldDictation = useCallback(() => {
    setDictationPressed(false)
    dispatchDictationControl('stop')
  }, [])
  const listensHere = isDictating && dictatedDraftScope() === chatScopeKey
  return {
    voiceInput: switchesHandsFree
      ? !handsFree
        ? 'off'
        : listensHere
          ? 'on'
          : 'paused'
      : undefined,
    dictationDisabled: dictationDisabled && !(switchesHandsFree && handsFree),
    isDictating,
    isDictationHoldMode: isHoldMode,
    toggleDictation,
    startHoldDictation,
    stopHoldDictation
  }
}

export function nativeChatDictationFieldProps(
  dictation: ReturnType<typeof useNativeChatDictation>
) {
  return {
    voiceInput: dictation.voiceInput,
    dictationDisabled: dictation.dictationDisabled,
    isDictating: dictation.isDictating,
    isDictationHoldMode: dictation.isDictationHoldMode,
    onDictationToggle: dictation.toggleDictation,
    onDictationHoldStart: dictation.startHoldDictation,
    onDictationHoldEnd: dictation.stopHoldDictation
  }
}
