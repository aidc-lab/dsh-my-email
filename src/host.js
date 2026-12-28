import { useEffect, useState } from 'react'

// DSH's layout frame marks its root with `data-sidebar-collapsed` whenever the
// host sidebar is hidden (desktop collapse, narrow auto-collapse, or drawer
// closed). The attribute is absent while the host sidebar is visible.
const COLLAPSED_SELECTOR = '[data-sidebar-collapsed]'

export function readHostSidebarCollapsed() {
  if (typeof document === 'undefined') return false
  return Boolean(document.querySelector(COLLAPSED_SELECTOR))
}

export function useHostSidebarCollapsed() {
  const [collapsed, setCollapsed] = useState(readHostSidebarCollapsed)

  useEffect(() => {
    const sync = () => {
      const next = readHostSidebarCollapsed()
      setCollapsed(previous => (previous === next ? previous : next))
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-sidebar-collapsed'],
      subtree: true,
    })
    return () => observer.disconnect()
  }, [])

  return collapsed
}
