import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { dictationSeparators } from '#shared/speech/dictation/dictation-transcript-spacing'
import { afterWord } from './use-native-chat-typed-insertion'

const key = new PluginKey<string>('nativeChatDictatedWords')

function wordsAtCaret(state: EditorState): DecorationSet | null {
  const words = key.getState(state)
  const { $to } = state.selection
  if (!words || !$to.parent.isTextblock) {
    return null
  }
  const { parent, parentOffset } = $to
  const text = parent.textBetween(0, parent.content.size, undefined, '\ufffc')
  // Where the finished words will land.
  const at = afterWord(text, parentOffset)
  const { leading, trailing } = dictationSeparators(text.slice(0, at), words, text.slice(at))
  const shown = `${leading}${words}${trailing}`
  return DecorationSet.create(state.doc, [
    Decoration.widget(
      $to.start() + at,
      (view) => {
        const span = view.dom.ownerDocument.createElement('span')
        span.dataset.dictatedWords = ''
        span.className = 'text-muted-foreground'
        span.textContent = shown
        return span
      },
      { side: 1, key: shown, ignoreSelection: true }
    )
  ])
}

/** Shows words still being spoken at the caret. They are not part of the draft until dictation inserts them. */
export const NativeChatDictatedWords = Extension.create({
  name: 'nativeChatDictatedWords',
  addProseMirrorPlugins() {
    return [
      new Plugin<string>({
        key,
        state: {
          init: () => '',
          apply: (tr, words) => tr.getMeta(key) ?? words
        },
        props: { decorations: wordsAtCaret }
      })
    ]
  }
})

export function showDictatedWords(view: EditorView, words: string): void {
  if (key.getState(view.state) === words) {
    return
  }
  view.dispatch(view.state.tr.setMeta(key, words).setMeta('preventUpdate', true))
  const end = view.dom.querySelector('[data-dictated-words]')?.getBoundingClientRect().bottom
  if (end !== undefined) {
    view.dom.scrollTop += Math.max(0, end - view.dom.getBoundingClientRect().bottom)
  }
}
