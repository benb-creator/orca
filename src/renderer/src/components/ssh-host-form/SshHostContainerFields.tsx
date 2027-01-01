import { useTranslate } from '@/i18n/use-translate'
import { SshAdvancedTextField } from './SshAdvancedTextField'
import type { EditingTarget } from './ssh-target-draft'

/** Where Orca works on the machine: in which container, and in which folder. */
export function SshHostContainerFields({
  form,
  disabled,
  onFormChange
}: {
  form: EditingTarget
  disabled: boolean
  onFormChange: (updater: (prev: EditingTarget) => EditingTarget) => void
}): React.JSX.Element {
  const t = useTranslate()
  const container = form.container.trim()
  return (
    <div className="col-span-full space-y-4">
      <SshAdvancedTextField
        id="ssh-host-container"
        label={t('hosts.container.name', 'Container')}
        placeholder={t('hosts.container.nameExample', 'claude')}
        help={t(
          'hosts.container.nameHelp',
          'The name of the Docker container with your Claude Code sessions, for Orca to work in it. If empty, Orca asks when it finds one, and otherwise makes its own container.'
        )}
        value={form.container}
        disabled={disabled}
        onChange={(container) => onFormChange((f) => ({ ...f, container }))}
      />
      <SshAdvancedTextField
        id="ssh-host-folder"
        label={
          container
            ? t('hosts.container.folderInside', 'Folder in the container {{container}}', {
                container
              })
            : t('hosts.container.folder', 'Folder on the machine')
        }
        placeholder={
          container
            ? t('hosts.container.folderInsideExample', '/workspace')
            : t('hosts.container.folderExample', '/srv/orca')
        }
        help={
          container
            ? t(
                'hosts.container.folderInsideHelp',
                'Your projects and worktrees go here. The path is the one that programs in the container see. If empty, Orca asks when it connects.'
              )
            : t(
                'hosts.container.folderHelp',
                'Your projects and worktrees on this machine go here. If empty, Orca asks when it connects.'
              )
        }
        value={form.folder}
        disabled={disabled}
        onChange={(folder) => onFormChange((f) => ({ ...f, folder }))}
      />
    </div>
  )
}
