import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import { readClaudeSessionName } from '../../../claude/running-sessions/claude-session-name'
import { createStructuredChatProviderNamer } from '../../../native-chat/conversation-naming/structured-chat-provider-name'
import { setAgentSessionRecordConversationName } from '../records/agent-session-record-conversation-name'
import { adoptClaudeSessionName } from './claude-session-name-adoption'

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'claude-session-name-'))
  await mkdir(join(home, 'sessions'))
})
afterEach(() => rm(home, { recursive: true, force: true }))

function chat(saved: Partial<AgentSessionRecord>) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: naming reads only these fields.
  let record = {
    sessionId: 'chat-1',
    provider: 'claude',
    location: { workspaceId: 'w', executionHostId: 'local', wslDistro: null },
    createdAt: 0,
    updatedAt: 0,
    ...saved
  } as AgentSessionRecord
  const store = {
    readOnly: false,
    getRecord: () => record,
    compareAndSetConversationName: async (_id: string, name: string | null) => {
      record = setAgentSessionRecordConversationName(record, name, 1)
      return record
    },
    setUserConversationName: async () => ({ record, applied: false, changed: false }),
    updateRecord: async (_id: string, { title }: { title: { title: string } }) => {
      record = {
        ...record,
        providerConversationTitle: { providerSessionId: 'claude-1', title: title.title }
      }
      return record
    }
  }
  const conversationNaming = createStructuredChatProviderNamer(
    {
      getStore: () => store,
      getSettings: () => ({ nativeChatAutoName: true }),
      workerTaskTitle: () => null,
      readJournalFirstPrompt: async () => ''
    },
    () => {},
    () => {}
  )
  return {
    name: () => record.conversationName,
    nameInOrca: (name: string) => store.compareAndSetConversationName('chat-1', name),
    /** One listing of the running sessions while Claude Code has this file for the process. */
    list: async (file: { sessionId?: string; name: string; nameSource?: string }) => {
      await writeFile(
        join(home, 'sessions', '7.json'),
        JSON.stringify({ pid: 7, sessionId: 'claude-1', nameSource: 'auto', ...file })
      )
      const name = await readClaudeSessionName(7, 'claude-1', home)
      if (name) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only these store methods are called.
        const deps = { store, conversationNaming } as never
        await adoptClaudeSessionName(deps, 'chat-1', 'claude-1', name)
      }
      return name
    }
  }
}

it('names an old chat as Claude Code names its session, and again when that name changes', async () => {
  const named = chat({ conversationName: 'please look at this login bug' })
  await named.list({ name: 'Login redirect loop' })
  expect(named.name()).toBe('Login redirect loop')

  await named.list({ name: 'Login and logout' })
  expect(named.name()).toBe('Login and logout')

  await named.nameInOrca('Generated again in Orca')
  await named.list({ name: 'Login and logout' })
  expect(named.name()).toBe('Generated again in Orca')
})

it('keeps the name the user gave in Orca', async () => {
  const named = chat({ conversationName: 'Mine', conversationNameSource: 'user' })
  await named.list({ name: 'Login redirect loop' })
  expect(named.name()).toBe('Mine')
})

it('takes no name made from the folder, nor the name of an ended process with the same id', async () => {
  const named = chat({ conversationName: 'please look at this login bug' })
  expect(await named.list({ name: 'repo-12', nameSource: 'derived' })).toBeNull()
  expect(await named.list({ name: 'Another session', sessionId: 'claude-2' })).toBeNull()
  expect(named.name()).toBe('please look at this login bug')
})
