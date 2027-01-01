/** Import first in a process entry. The build also keeps other programs from starting on a real
 *  computer, see config/build-plugins/computer-program-guard-banner.ts. */
import { withdrawLocalHost } from '#shared/containers/local-host-offer'
import { runsInContainer } from './container-only'

if (!runsInContainer()) {
  withdrawLocalHost()
}
