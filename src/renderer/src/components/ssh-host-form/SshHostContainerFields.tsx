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
        label={t('hosts.container.folder', 'Folder on the machine')}
        placeholder={t('hosts.container.folderExample', '/srv/orca')}
        help={t(
          'hosts.container.folderHelp',
          'Your projects and worktrees on this machine go here. In your own container, this is a folder inside it. If empty, Orca asks when it connects.'
        )}
        value={form.folder}
        disabled={disabled}
        onChange={(folder) => onFormChange((f) => ({ ...f, folder }))}
      />
    </div>
  )
}
