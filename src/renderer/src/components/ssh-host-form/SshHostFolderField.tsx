import { useTranslate } from '@/i18n/use-translate'
import { SshAdvancedTextField } from './SshAdvancedTextField'
import type { EditingTarget } from './ssh-target-draft'

export function SshHostFolderField({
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
    <div className="col-span-full">
      <SshAdvancedTextField
        id="ssh-host-folder"
        label={t('hosts.container.folder', 'Folder on the machine')}
        placeholder={t('hosts.container.folderExample', '/srv/orca')}
        help={t(
          'hosts.container.folderHelp',
          'Your projects and worktrees on this machine go here. If empty, Orca asks when it connects.'
        )}
        value={form.folder}
        disabled={disabled}
        onChange={(folder) => onFormChange((f) => ({ ...f, folder }))}
      />
    </div>
  )
}
