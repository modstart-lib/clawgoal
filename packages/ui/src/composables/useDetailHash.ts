/**
 * Detail hash routing composable.
 *
 * Manages `#detail-<id>` hash fragment on the list page so detail modals
 * are bookmarkable and survive browser refresh.
 *
 * Usage:
 *   const { detailId, showDetail, openDetail, closeDetail } = useDetailHash()
 *   openDetail(id)   → sets hash #detail-<id> and shows modal
 *   closeDetail()    → clears hash and hides modal
 *   onMounted(checkHash)  → auto-opens modal if URL contains #detail-<id>
 */
import { ref, onMounted, onUnmounted } from 'vue'

const DETAIL_PREFIX = '#detail-'

export function useDetailHash() {
  const detailId = ref(0)
  const showDetail = ref(false)

  function openDetail(id: number) {
    detailId.value = id
    showDetail.value = true
    window.location.hash = `${DETAIL_PREFIX}${id}`
  }

  function closeDetail() {
    showDetail.value = false
    detailId.value = 0
    window.location.hash = ''
  }

  /** Call onMounted to auto-open from initial hash */
  function checkHash() {
    const hash = window.location.hash
    if (hash.startsWith(DETAIL_PREFIX)) {
      const id = parseInt(hash.slice(DETAIL_PREFIX.length), 10)
      if (!isNaN(id) && id > 0) {
        openDetail(id)
      }
    }
  }

  /** Listen to hashchange so browser back/forward still works */
  let lastHash = window.location.hash
  function onHashChange() {
    const newHash = window.location.hash
    if (newHash === lastHash) return
    lastHash = newHash
    if (newHash.startsWith(DETAIL_PREFIX)) {
      const id = parseInt(newHash.slice(DETAIL_PREFIX.length), 10)
      if (!isNaN(id) && id > 0 && id !== detailId.value) {
        openDetail(id)
      }
    } else if (!newHash && showDetail.value) {
      showDetail.value = false
    }
  }

  onMounted(() => {
    window.addEventListener('hashchange', onHashChange)
  })
  onUnmounted(() => {
    window.removeEventListener('hashchange', onHashChange)
  })

  return { detailId, showDetail, openDetail, closeDetail, checkHash }
}
