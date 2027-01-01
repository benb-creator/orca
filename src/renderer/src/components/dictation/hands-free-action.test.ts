import { describe, expect, it } from 'vitest'
import { handsFreeAction } from './use-hands-free-dictation'

const inChat = { chat: 'chat-a', dictated: null, held: false }

describe('handsFreeAction', () => {
  it('listens again after a send ended the dictation', () => {
    expect(handsFreeAction({ ...inChat, phase: 'stopping', dictated: 'chat-a' })).toBeNull()
    expect(handsFreeAction({ ...inChat, phase: 'idle' })).toBe('start')
  })

  it('ends in the old chat before it starts in the new one', () => {
    expect(handsFreeAction({ ...inChat, phase: 'listening', dictated: 'chat-b' })).toBe('stop')
    expect(handsFreeAction({ ...inChat, phase: 'listening', dictated: 'chat-a' })).toBeNull()
  })

  it('pauses outside a chat, and leaves dictation started elsewhere alone', () => {
    expect(
      handsFreeAction({ phase: 'listening', chat: null, dictated: 'chat-a', held: false })
    ).toBe('stop')
    expect(handsFreeAction({ phase: 'idle', chat: null, dictated: null, held: false })).toBeNull()
    expect(handsFreeAction({ ...inChat, phase: 'listening' })).toBeNull()
  })

  it('does not retry a failed start by itself', () => {
    expect(handsFreeAction({ ...inChat, phase: 'idle', held: true })).toBeNull()
    expect(handsFreeAction({ ...inChat, phase: 'error' })).toBeNull()
  })
})
