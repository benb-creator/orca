import React from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { sshTargetConnectFailureText } from '@/ssh/ssh-host-server-status-copy'
import { settingUpLabel } from '@/ssh/ssh-host-server-setup-copy'
import { useAppStoreKey } from '@/store/use-app-store-keys'

/** What happens after the questions about the container, which can take minutes, and how it ended. */
export function SshContainerSetupDialog({
  targetId,
  onClose
}: {
  targetId: string
  onClose: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const state = useAppStoreKey('sshConnectionStates').get(targetId)
  const host = useAppStoreKey('sshTargetLabels').get(targetId) ?? targetId
  const status = state?.status
  if (status === 'disconnected') {
    return null
  }
  const isConnected = status === 'connected'
  const isFailed =
    status === 'error' || status === 'auth-failed' || status === 'reconnection-failed'
  const server = state?.managedServer
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="!z-[140]"
        className="!z-[150] max-w-[420px]"
      >
        <DialogHeader>
          <DialogTitle className="text-sm">
            {isConnected
              ? t('hosts.container.setup.connected', 'Connected to {{host}}', { host })
              : isFailed
                ? t('hosts.container.setup.failed', 'Could not connect to {{host}}', { host })
                : t('hosts.container.setup.connecting', 'Connecting to {{host}}', { host })}
          </DialogTitle>
          <DialogDescription asChild>
            {isConnected ? (
              <p className="text-xs">
                {t(
                  'hosts.container.setup.connectedHelp',
                  'The sidebar shows the Claude Code sessions that run there. For a new chat, choose this machine under “Run on”.'
                )}
              </p>
            ) : isFailed ? (
              <p
                role="alert"
                className="scrollbar-sleek max-h-60 overflow-y-auto text-xs whitespace-pre-wrap text-destructive select-text [overflow-wrap:anywhere]"
              >
                {sshTargetConnectFailureText(
                  targetId,
                  state?.error,
                  t('hosts.container.setup.noReason', 'Orca got no reason for it.')
                )}
              </p>
            ) : (
              <div className="flex items-center gap-2 text-xs" aria-live="polite">
                <Loader2 className="size-4 shrink-0 animate-spin" />
                <span>
                  {server?.kind === 'setting-up'
                    ? settingUpLabel(server.phase, host, t)
                    : t(
                        'hosts.container.setup.wait',
                        'The first time, this can take a few minutes.'
                      )}
                </span>
              </div>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-1">
          <Button size="sm" variant={isConnected ? 'default' : 'outline'} onClick={onClose}>
            {isConnected || isFailed
              ? t('hosts.container.setup.close', 'Close')
              : t('hosts.container.setup.background', 'Continue in the background')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
