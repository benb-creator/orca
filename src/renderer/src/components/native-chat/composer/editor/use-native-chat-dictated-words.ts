import { useEffect } from 'react'
import type { Editor } from '@tiptap/react'
import { useAppStore } from '@/store'
import { dictatedDraftScope } from '@/store/slices/dictation/dictation-composer-registry'
import { mountedEditorView } from './native-chat-mounted-editor-view'
import { showDictatedWords } from './native-chat-dictated-words'

/** Hands-free has no pill in a chat, so the message box itself shows the words while they are spoken. */
export function useNativeChatDictatedWords(editor: Editor, scopeKey: string | undefined): void {
  useEffect(() => {
    const show = (): void => {
      const view = mountedEditorView(editor)
      // A redraw at the caret would break an input method's composition.
      if (!view || view.composing) {
        return
      }
      const { liveText, settings } = useAppStore.getState()
      const here =
        scopeKey !== undefined && settings?.voice?.handsFree && dictatedDraftScope() === scopeKey
      showDictatedWords(view, here ? liveText.tentative.trim() : '')
    }
    show()
    return useAppStore.subscribe((state, previous) => {
      if (state.liveText !== previous.liveText) {
        show()
      }
    })
  }, [editor, scopeKey])
}
