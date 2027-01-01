import { describe, expect, it } from 'vitest'
import { SpokenDraftText } from './spoken-draft-text'

function dictated(...drafts: string[]): SpokenDraftText {
  const spoken = new SpokenDraftText()
  drafts.forEach((draft) => spoken.landed(draft))
  return spoken
}

/** Applies a reply as the corrector does and returns the draft. */
function correct(
  spoken: SpokenDraftText,
  request: ReturnType<SpokenDraftText['request']>,
  reply: string
): string {
  for (const fix of spoken.fixes(request!, reply)) {
    spoken.fixed(fix)
  }
  return spoken.text
}

describe('SpokenDraftText', () => {
  it('keeps words that were said and typed while a correction was under way', () => {
    const spoken = dictated('the brows are', 'the brows are opens')
    const request = spoken.request()
    expect(request?.message).toBe('<spoken id="1">the brows are opens</spoken>')
    spoken.landed('the brows are opens and then it closes')
    spoken.typed('the brows are opens and then it closes now')
    spoken.typed('Please: the brows are opens and then it closes now')
    expect(correct(spoken, request, '<spoken id="1">The browser opens</spoken>')).toBe(
      'Please: The browser opens and then it closes now'
    )
  })

  it('drops a late correction of words the user has changed, sent or deleted', () => {
    for (const draft of ['the browser are opens', '', 'something else']) {
      const spoken = dictated('the brows are opens')
      const request = spoken.request()
      spoken.typed(draft)
      expect(correct(spoken, request, '<spoken id="1">The browser opens</spoken>')).toBe(draft)
    }
  })

  it('never offers words the user typed or changed by hand', () => {
    const spoken = dictated('call the metod twice')
    spoken.typed('call the method twice, ok')
    spoken.landed('call the method twice, ok and then stop')
    expect(spoken.request()?.message).toBe(
      '<spoken id="1">call the</spoken> method twice, ok <spoken id="2">and then stop</spoken>'
    )
  })

  it('takes several corrections of one reply, and no answer in their place', () => {
    const spoken = dictated('won')
    spoken.typed('won (typed)')
    spoken.landed('won (typed) too')
    const request = spoken.request()
    expect(
      correct(spoken, request, '<spoken id="1">one</spoken>\n<spoken id="2">two times</spoken>')
    ).toBe('one (typed) two times')
    spoken.landed('one (typed) two times why')
    const again = spoken.request()
    expect(
      correct(spoken, again, `<spoken id="2">${'Because it is so. '.repeat(20)}</spoken>`)
    ).toBe('one (typed) two times why')
  })
})
