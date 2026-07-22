import { getSharedDb } from '../../../backend/src/storage/sqlite.js'
import { SessionChannelBindingStore } from './sqlite/store/sessionChannelBinding.js'

let store: SessionChannelBindingStore | undefined

export function getSessionChannelBindingStore(): SessionChannelBindingStore {
  if (!store) {
    store = new SessionChannelBindingStore(getSharedDb())
  }
  return store
}
