type Part = { start: number; end: number }

export type SpokenRequest = {
  /** The draft with its dictated parts inside numbered <spoken> tags. */
  message: string
  parts: { part: Part; text: string }[]
}

export type SpokenFix = { part: Part; text: string }

// Older words of a very long message stay as they are, so a correction stays quick.
const REACH_CHARS = 3000

const isWord = (char: string | undefined): boolean => char !== undefined && /\S/.test(char)

/** Knows which words of a draft were dictated. Words the user typed or changed are never offered for correction. */
export class SpokenDraftText {
  private draft = ''
  private parts: Part[] = []
  /** Words landed since the last request. */
  private fresh = false

  get text(): string {
    return this.draft
  }

  get hasWords(): boolean {
    return this.parts.length > 0
  }

  get hasNewWords(): boolean {
    return this.fresh && this.hasWords
  }

  /** Whatever changed since the last look is the user's own. */
  typed(draft: string): void {
    this.replaced(draft, true)
  }

  /** Whatever changed since the last look was dictated. */
  landed(draft: string): void {
    const added = this.replaced(draft, false)
    if (added) {
      this.parts.push(added)
      this.parts.sort((a, b) => a.start - b.start)
      this.fresh = true
    }
  }

  /** `again` also asks for words that were asked for before. */
  request(again = false): SpokenRequest | null {
    if (!(again ? this.hasWords : this.hasNewWords)) {
      return null
    }
    this.fresh = false
    const joined: Part[] = []
    for (const part of this.parts) {
      const last = joined.at(-1)
      if (last && !this.draft.slice(last.end, part.start).trim()) {
        joined[joined.length - 1] = { start: last.start, end: part.end }
      } else if (part.end > this.draft.length - REACH_CHARS) {
        joined.push(part)
      }
    }
    this.parts = joined
    let message = ''
    let at = 0
    const parts = joined.map((part, index) => {
      const text = this.draft.slice(part.start, part.end)
      message += `${this.draft.slice(at, part.start)}<spoken id="${index + 1}">${text}</spoken>`
      at = part.end
      return { part, text }
    })
    return { message: message + this.draft.slice(at), parts }
  }

  /** The corrections that still fit, last first; call `typed` with the current draft before. */
  fixes(request: SpokenRequest, reply: string): SpokenFix[] {
    return request.parts
      .flatMap(({ part, text }, index) => {
        const fixed = new RegExp(`<spoken id="${index + 1}">([\\s\\S]*?)</spoken>`)
          .exec(reply)?.[1]
          ?.trim()
        // Far more text than was said is an answer, not a correction.
        return fixed &&
          fixed !== text &&
          fixed.length <= text.length * 2 + 40 &&
          this.parts.includes(part) &&
          this.draft.slice(part.start, part.end) === text
          ? [{ part, text: fixed }]
          : []
      })
      .toReversed()
  }

  fixed({ part, text }: SpokenFix): void {
    const grown = text.length - (part.end - part.start)
    this.draft = this.draft.slice(0, part.start) + text + this.draft.slice(part.end)
    for (const other of this.parts) {
      if (other.start >= part.end) {
        other.start += grown
        other.end += grown
      }
    }
    part.end += grown
  }

  /** Takes the changed stretch out of the dictated parts; returns it without the spaces around it. */
  private replaced(after: string, wholeWords: boolean): Part | null {
    const before = this.draft
    if (before === after) {
      return null
    }
    const shorter = Math.min(before.length, after.length)
    let start = 0
    while (start < shorter && before[start] === after[start]) {
      start++
    }
    let same = 0
    while (same < shorter - start && before.at(-1 - same) === after.at(-1 - same)) {
      same++
    }
    let end = after.length - same
    const grown = after.length - before.length
    if (wholeWords) {
      // A word the user touched is theirs as a whole.
      const joinsLeft = isWord(after[start])
      const joinsRight = isWord(after[end - 1])
      while (joinsLeft && isWord(after[start - 1])) {
        start--
      }
      while (joinsRight && isWord(after[end])) {
        end++
      }
    }
    this.draft = after
    const endBefore = end - grown
    this.parts = this.parts.flatMap((part) => {
      if (part.end <= start) {
        return part
      }
      if (part.start >= endBefore) {
        part.start += grown
        part.end += grown
        return part
      }
      return [
        this.trimmed(part.start, Math.min(part.end, start)),
        this.trimmed(Math.max(part.start, endBefore) + grown, part.end + grown)
      ].flatMap((piece) => piece ?? [])
    })
    return this.trimmed(start, end)
  }

  private trimmed(start: number, end: number): Part | null {
    const text = this.draft.slice(start, Math.max(start, end))
    const from = start + text.length - text.trimStart().length
    const to = start + text.trimEnd().length
    return to > from ? { start: from, end: to } : null
  }
}
