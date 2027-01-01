import type {
  SshConnectionState,
  SshContainerQuestion,
  SshContainerSetupPhase
} from '../../../shared/remote-runtime/ssh/ssh-types'
import type { UserAskpassRequest } from '../system-transport/user-askpass-helper'

export type SshCredentialKind =
  | 'passphrase'
  | 'password'
  | 'keyboard-interactive'
  | 'folder'
  | 'container'

export type SshConnectionCallbacks = {
  onStateChange: (targetId: string, state: SshConnectionState) => void
  /** Before the connection: the machine gets Docker, then its container. Both can take minutes. */
  onContainerSetup?: (targetId: string, phase: SshContainerSetupPhase) => void
  // Preserve RFC4256 echo flags so the UI hides secret challenge responses.
  onCredentialRequest?: (
    targetId: string,
    kind: SshCredentialKind,
    detail: string,
    echo?: boolean,
    /** Identifies the connect attempt; aborts when it is torn down. */
    signal?: AbortSignal,
    /** Aborts when only this request's ssh has gone; the prompt then resolves undefined, which is no decline. */
    abandoned?: AbortSignal,
    /** The user's own SSH_ASKPASS helper answers instead of Orca's dialog. */
    userAskpass?: UserAskpassRequest,
    /** Answers to pick from. For a container, the last one is Orca's own. */
    choices?: readonly string[],
    question?: SshContainerQuestion
  ) => Promise<string | null | undefined>
}
