/** Import first in each desktop window: work runs on machines' containers, never on this computer. */
import { withdrawLocalHost } from '#shared/containers/local-host-offer'
import { isWebClientLocation } from './web-client-location'

if (!isWebClientLocation()) {
  withdrawLocalHost()
}
