import {
  insertNativeChatPastedText,
  writeNativeChatComposerText,
  type NativeChatComposerInput
} from './native-chat-composer-input'
import { useCallback, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { useAppStore } from '@/store'
import { withQuoteAppended } from '../../drafts/native-chat-selection-quote-draft'
import { dictationSeparators } from '../../../../../../shared/speech/dictation/dictation-transcript-spacing'

const LETTER_RE = /[\p{L}\p{N}_]/u

/** Hands-free words land while the user edits: after the word at the caret, never inside it. */
export function afterWord(value: string, caret: number): number {
  let at = caret
  while (at > 0 && LETTER_RE.test(value[at - 1]) && LETTER_RE.test(value[at] ?? '')) {
    at++
  }
  return at
}

/** Insert/focus through the composer input for paste and imperative callers. */
export function useNativeChatTypedInsertion(args: {
  textareaRef: RefObject<NativeChatComposerInput | null>
  isComposing: () => boolean
  setDraft: (value: string) => void
  setCaret: Dispatch<SetStateAction<number>>
  setActiveSuggestion: Dispatch<SetStateAction<number>>
}): {
  insertTypedText: (text: string, options?: { dictated?: boolean }) => boolean
  replaceText: (from: number, to: number, text: string) => void
  correctText: (shown: string, from: number, to: number, text: string) => boolean
  appendText: (text: string) => void
  acceptsText: () => boolean
  insertPastedText: (text: string) => boolean
  focus: (options?: { caretAtEnd?: boolean }) => boolean
  contains: (node: Node | null) => boolean
} {
  const { textareaRef, isComposing, setDraft, setCaret, setActiveSuggestion } = args

  const usableInput = useCallback((): NativeChatComposerInput | null => {
    const textarea = textareaRef.current
    return textarea && !textarea.disabled ? textarea : null
  }, [textareaRef])

  const showDraft = useCallback(
    (
      textarea: NativeChatComposerInput,
      next: string,
      nextCaret: number,
      revealCaret = false
    ): void => {
      // Mark the draft dirty before the suppressed transaction saves its chip document.
      setDraft(next)
      // An IME composition owns the field; the draft reaches it once the composition settles.
      if (!isComposing()) {
        writeNativeChatComposerText(textarea, next, nextCaret)
        if (revealCaret) {
          textarea.scrollCaretIntoView?.()
        }
      }
      setCaret(nextCaret)
      setActiveSuggestion(0)
    },
    [isComposing, setActiveSuggestion, setCaret, setDraft]
  )

  const insertTypedText = useCallback(
    (text: string, options?: { dictated?: boolean }): boolean => {
      const textarea = usableInput()
      if (!textarea) {
        return false
      }
      const { value } = textarea
      let selectionStart = textarea.selectionStart ?? value.length
      let selectionEnd = textarea.selectionEnd ?? selectionStart
      if (options?.dictated && useAppStore.getState().settings?.voice?.handsFree) {
        selectionEnd = afterWord(value, selectionEnd)
        selectionStart = selectionEnd
      }
      const before = value.slice(0, selectionStart)
      const after = value.slice(selectionEnd)
      const { leading, trailing } = options?.dictated
        ? dictationSeparators(before, text, after)
        : { leading: '', trailing: '' }
      showDraft(
        textarea,
        `${before}${leading}${text}${trailing}${after}`,
        before.length + leading.length + text.length
      )
      return true
    },
    [showDraft, usableInput]
  )

  const replaceText = useCallback(
    (from: number, to: number, text: string): void => {
      const textarea = usableInput()
      if (textarea) {
        const { value } = textarea
        showDraft(textarea, `${value.slice(0, from)}${text}${value.slice(to)}`, from + text.length)
      }
    },
    [showDraft, usableInput]
  )

  const correctText = useCallback(
    (shown: string, from: number, to: number, text: string): boolean => {
      const textarea = usableInput()
      if (!textarea || isComposing() || textarea.value !== shown) {
        return false
      }
      const kept = (offset: number): number =>
        offset >= to ? offset + text.length - (to - from) : Math.min(offset, from + text.length)
      const start = kept(textarea.selectionStart ?? shown.length)
      const end = kept(textarea.selectionEnd ?? shown.length)
      const next = `${shown.slice(0, from)}${text}${shown.slice(to)}`
      setDraft(next)
      textarea.value = next
      textarea.setSelectionRange(start, end)
      setCaret(end)
      return true
    },
    [isComposing, setCaret, setDraft, usableInput]
  )

  const appendText = useCallback(
    (text: string): void => {
      const textarea = usableInput()
      if (textarea) {
        // A quote the user adds lands after what they typed, as typing it would.
        const next = withQuoteAppended({ text: textarea.value }, text).text
        showDraft(textarea, next, next.length, true)
      }
    },
    [showDraft, usableInput]
  )

  const insertPastedText = useCallback(
    (text: string): boolean => insertNativeChatPastedText(textareaRef.current, text),
    [textareaRef]
  )

  const acceptsText = useCallback((): boolean => usableInput() !== null, [usableInput])

  const focus = useCallback(
    (options?: { caretAtEnd?: boolean }): boolean => {
      const textarea = usableInput()
      if (textarea && options?.caretAtEnd) {
        const end = textarea.value.length
        textarea.setSelectionRange(end, end)
        setCaret(end)
      }
      textarea?.focus()
      return textarea !== null
    },
    [setCaret, usableInput]
  )

  const contains = useCallback(
    (node: Node | null): boolean => textareaRef.current?.contains?.(node) === true,
    [textareaRef]
  )

  return {
    insertTypedText,
    replaceText,
    correctText,
    appendText,
    acceptsText,
    insertPastedText,
    focus,
    contains
  }
}
