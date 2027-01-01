// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { expect, it } from 'vitest'
import { NativeChatDictatedWords, showDictatedWords } from './native-chat-dictated-words'

it('shows spoken words after the word at the caret and keeps them out of the draft', () => {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = new Editor({
    element,
    extensions: [StarterKit, NativeChatDictatedWords],
    content: '<p>Hello world</p>'
  })
  editor.commands.setTextSelection(3)
  showDictatedWords(editor.view, 'dear')
  expect(editor.view.dom.textContent).toBe('Hello dear world')
  expect(editor.getText()).toBe('Hello world')
  showDictatedWords(editor.view, 'dear old')
  expect(editor.view.dom.textContent).toBe('Hello dear old world')
  showDictatedWords(editor.view, '')
  expect(editor.view.dom.textContent).toBe('Hello world')
  editor.destroy()
})
