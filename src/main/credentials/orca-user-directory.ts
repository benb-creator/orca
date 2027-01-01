import { mkdir, stat } from 'node:fs/promises'
import { orcaUserDir } from '../containers/orca-folder'

export { orcaUserDir }

export async function ensureOrcaUserDir(): Promise<void> {
  const dir = orcaUserDir()
  try {
    await stat(dir)
  } catch {
    await mkdir(dir, { recursive: true })
  }
}
