import { useSubmitAttempt, useFieldError } from '@/components/ui/field-error'
import React, { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { preventOutsideDismissWhenDirty } from '@/lib/overlay-interaction/outside-dismiss-guard'
import { SshContainerSetupDialog } from './SshContainerSetupDialog'

export function SshPassphraseDialog(): React.JSX.Element | null {
  const t = useTranslate()
  const request = useAppStoreKey(
    'sshCredentialQueue',
    (sshCredentialQueue) => sshCredentialQueue[0] ?? null
  )
  const targetLabels = useAppStoreKey('sshTargetLabels')
  const removeRequest = appStoreActions.removeSshCredentialRequest
  const [value, setValue] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [setupTargetId, setSetupTargetId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const focusFrameRef = useRef<number | null>(null)

  const open = request !== null

  const requestId = request?.requestId
  const [attempted, setAttempted] = useSubmitAttempt(open)

  // Reset before paint so new requests cannot flash the previous credential.
  const [prevRequestId, setPrevRequestId] = useState(requestId)
  if (requestId !== prevRequestId) {
    setPrevRequestId(requestId)
    setAttempted(false)
    if (requestId) {
      setValue(request?.choices?.[0] ?? '')
      setSubmitting(false)
    }
  }

  // Ref-owned focus frames avoid passive request effects and cancel on request/input replacement.
  const setInputRef = useCallback(
    (input: HTMLInputElement | null): void => {
      inputRef.current = input
      if (focusFrameRef.current !== null) {
        cancelAnimationFrame(focusFrameRef.current)
        focusFrameRef.current = null
      }
      if (!input || !requestId) {
        return
      }
      focusFrameRef.current = requestAnimationFrame(() => {
        focusFrameRef.current = null
        if (inputRef.current === input) {
          input.focus()
        }
      })
    },
    [requestId]
  )

  const handleSubmit = useCallback(async () => {
    // Keyboard-interactive prompts may accept empty Enter for MFA; passwords/passphrases cannot.
    setAttempted(true)
    if (submitting || !request || (!value && request.kind !== 'keyboard-interactive')) {
      return
    }
    setSubmitting(true)
    try {
      await window.api.ssh.submitCredential({ requestId: request.requestId, value })
      if (request.kind === 'folder' || request.kind === 'container') {
        setSetupTargetId(request.targetId)
      }
      removeRequest(request.requestId)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : translate(
              'auto.components.settings.SshPassphraseDialog.b8e88fd0de',
              'Failed to submit SSH credential'
            )
      )
      setSubmitting(false)
    }
  }, [request, value, removeRequest, submitting, setAttempted])

  const handleCancel = useCallback(async () => {
    if (request) {
      setSubmitting(true)
      try {
        await window.api.ssh.submitCredential({ requestId: request.requestId, value: null })
        setSetupTargetId(null)
        removeRequest(request.requestId)
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : translate(
                'auto.components.settings.SshPassphraseDialog.c55f105262',
                'Failed to cancel SSH credential request'
              )
        )
        setSubmitting(false)
      }
    }
  }, [request, removeRequest])

  const guardOutsideDismiss = preventOutsideDismissWhenDirty(() => value !== '' || submitting)

  const credentialError = useFieldError(
    attempted && !value && request?.kind !== 'keyboard-interactive'
  )
  if (!request) {
    return setupTargetId ? (
      <SshContainerSetupDialog targetId={setupTargetId} onClose={() => setSetupTargetId(null)} />
    ) : null
  }

  const label = targetLabels.get(request.targetId) ?? request.targetId
  const isPassword = request.kind === 'password'
  const isKeyboardInteractive = request.kind === 'keyboard-interactive'
  const isFolder = request.kind === 'folder'
  const isContainer = request.kind === 'container'

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && void handleCancel()}>
      {/* Credential prompts must cover existing menus/popovers, whose z-order exceeds the default dialog. */}
      <DialogContent
        showCloseButton={false}
        overlayClassName="!z-[140]"
        className="!z-[150] max-w-[360px]"
        onPointerDownOutside={guardOutsideDismiss}
        onInteractOutside={guardOutsideDismiss}
      >
        <DialogHeader>
          <DialogTitle className="text-sm">
            {isContainer
              ? t('hosts.container.question', 'Choose a container for Orca')
              : isFolder
                ? t('hosts.container.folderTitle', 'Choose a folder for Orca')
                : isKeyboardInteractive
                  ? t('auto.components.settings.SshPassphraseDialog.a21f9e74c0', 'SSH Verification')
                  : isPassword
                    ? t('auto.components.settings.SshPassphraseDialog.106bd57f4a', 'SSH Password')
                    : t(
                        'auto.components.settings.SshPassphraseDialog.1f3dde805d',
                        'SSH Key Passphrase'
                      )}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {isContainer ? (
              t(
                'hosts.container.questionHelp',
                'Claude Code is already in a container on {{machine}}. Orca can work in there and show its sessions. It does not change or restart the container.',
                { machine: request.detail }
              )
            ) : isFolder && request.container ? (
              t(
                'hosts.container.folderQuestionInside',
                'Your projects and worktrees go there. It is a folder in the container {{container}} on {{machine}}.',
                { container: request.container, machine: request.detail }
              )
            ) : isFolder ? (
              t(
                'hosts.container.folderQuestion',
                'Your projects and worktrees go there. It is a folder on {{machine}}.',
                { machine: request.detail }
              )
            ) : isKeyboardInteractive ? (
              <>
                {t(
                  'auto.components.settings.SshPassphraseDialog.981352fb42',
                  'Complete the verification challenge for'
                )}{' '}
                <span className="font-medium">{label}</span>
              </>
            ) : isPassword ? (
              <>
                {t(
                  'auto.components.settings.SshPassphraseDialog.dbf9b6f2d0',
                  'Enter the password for'
                )}{' '}
                <span className="font-medium">{label}</span>
              </>
            ) : (
              <>
                {t(
                  'auto.components.settings.SshPassphraseDialog.ce4fdf7914',
                  'Enter the passphrase for'
                )}{' '}
                <span className="font-medium">{label}</span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        {isContainer ? (
          <ContainerChoice
            names={request.choices ?? []}
            value={value}
            disabled={submitting}
            onChange={setValue}
          />
        ) : (
          <div>
            <label
              htmlFor="ssh-credential-input"
              className="text-[11px] font-medium text-muted-foreground mb-1 block whitespace-pre-wrap break-words"
            >
              {isFolder
                ? request.container
                  ? t('hosts.container.folderLabelInside', 'Full path in the container')
                  : t('hosts.container.folderLabel', 'Full path of the folder')
                : isKeyboardInteractive
                  ? request.detail
                  : isPassword
                    ? t(
                        'auto.components.settings.SshPassphraseDialog.cab3d5f5a5',
                        'Password for {{value0}}',
                        { value0: request.detail }
                      )
                    : t(
                        'auto.components.settings.SshPassphraseDialog.8a349e3fac',
                        'Passphrase for {{value0}}',
                        { value0: request.detail }
                      )}
            </label>
            <Input
              id="ssh-credential-input"
              ref={setInputRef}
              type={(isFolder || isKeyboardInteractive) && request.echo ? 'text' : 'password'}
              {...credentialError.props}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleSubmit()
                }
              }}
              placeholder={
                isFolder
                  ? request.container
                    ? t('hosts.container.folderInsideExample', '/workspace')
                    : t('hosts.container.folderExample', '/srv/orca')
                  : isKeyboardInteractive
                    ? t('auto.components.settings.SshPassphraseDialog.456516603b', 'Enter response')
                    : isPassword
                      ? t('auto.components.settings.SshPassphraseDialog.abaa0dc653', 'Enter password')
                      : t(
                          'auto.components.settings.SshPassphraseDialog.c3ce71aad6',
                          'Enter passphrase'
                        )
              }
              className="h-8 text-sm"
              disabled={submitting}
            />
            {credentialError.hint}
            {request.problem ? (
              <p
                role="alert"
                className="mt-1.5 text-xs text-destructive select-text [overflow-wrap:anywhere]"
              >
                {request.problem}
              </p>
            ) : null}
          </div>
        )}
        <DialogFooter className="mt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleCancel()}
            disabled={submitting}
          >
            {t('auto.components.settings.SshPassphraseDialog.d5a234456f', 'Cancel')}
          </Button>
          <Button size="sm" onClick={() => void handleSubmit()} disabled={submitting}>
            {isContainer || isFolder || isKeyboardInteractive
              ? t('auto.components.settings.SshPassphraseDialog.c624f64b86', 'Continue')
              : isPassword
                ? t('auto.components.settings.SshPassphraseDialog.bec2c1318f', 'Connect')
                : t('auto.components.settings.SshPassphraseDialog.405066423c', 'Unlock')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The last name is the container that Orca makes for itself. */
function ContainerChoice({
  names,
  value,
  disabled,
  onChange
}: {
  names: readonly string[]
  value: string
  disabled: boolean
  onChange: (name: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <RadioGroup value={value} disabled={disabled} onValueChange={onChange}>
      {names.map((name, index) => (
        <div key={name} className="flex min-w-0 items-center gap-2">
          <RadioGroupItem id={`ssh-container-${index}`} value={name} />
          <Label htmlFor={`ssh-container-${index}`} variant="control" className="min-w-0 break-all">
            {index === names.length - 1
              ? t('hosts.container.ownChoice', 'Orca’s own container')
              : t('hosts.container.existingChoice', '{{name}}, with its Claude Code sessions', {
                  name
                })}
          </Label>
        </div>
      ))}
    </RadioGroup>
  )
}
