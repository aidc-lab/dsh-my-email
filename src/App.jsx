import React, { useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api.js'
import Sidebar from './Sidebar.jsx'
import Topbar from './Topbar.jsx'
import ThreadList from './ThreadList.jsx'
import Reader from './Reader.jsx'
import ComposeModal from './ComposeModal.jsx'
import AccountModal from './AccountModal.jsx'
import SettingsModal from './SettingsModal.jsx'
import Onboarding from './Onboarding.jsx'
import { ConfirmDialog, HostSidebarToggle, Toast } from './ui.jsx'
import { Icon, MailLogo } from './icons.jsx'
import { useHostSidebarCollapsed } from './host.js'
import {
  cx,
  viewTitle,
  bucketMeta,
  emptyFilters,
  filtersToParams,
  clearFilter,
  warningList,
} from './utils.js'

const PAGE_SIZE = 30
const SEARCH_PAGE_SIZE = 60
const META_POLL_MS = 15000

const BUILTIN_VIEWS = new Set(['focus', 'inbox', 'needs_reply', 'starred', 'sent', 'drafts', 'archive', 'trash'])

const EMPTY_AI = {
  available: false,
  route: null,
  providers: [],
  pending: 0,
  usage: null,
}

const ACTION_DONE = {
  archive: '已归档',
  unarchive: '已移回收件箱',
  restore: '已恢复',
  trash: '已移入垃圾箱',
  star: '已加星标',
  unstar: '已取消星标',
  mark_read: '已标为已读',
  mark_unread: '已标为未读',
  focus_done: '已标记为完成',
  focus_undo: '已恢复为待办',
  label: '已添加标签',
  unlabel: '已移除标签',
}

function normalizeAi(next, settings) {
  const value = next && typeof next === 'object' ? next : {}
  return {
    ...EMPTY_AI,
    ...value,
    available: Boolean(value.available),
    providers: Array.isArray(value.providers) ? value.providers : [],
    pending: Number.isFinite(Number(value.pending)) ? Number(value.pending) : 0,
    autoAnalyze: Boolean(settings?.aiAutoAnalyze),
  }
}

function mergeLabels(current, incoming) {
  const map = new Map((Array.isArray(current) ? current : []).map(label => [label.id, label]))
  for (const label of Array.isArray(incoming) ? incoming : []) {
    if (label?.id) map.set(label.id, label)
  }
  return Array.from(map.values())
}

function normalizeFilters(filters = {}) {
  return {
    ...emptyFilters(),
    ...(filters || {}),
    q: String(filters?.q || ''),
    from: String(filters?.from || ''),
    since: Number.isFinite(Number(filters?.since)) && filters?.since !== null ? Number(filters.since) : null,
    until: Number.isFinite(Number(filters?.until)) && filters?.until !== null ? Number(filters.until) : null,
    folderScope: filters?.folderScope || 'all',
    unread: Boolean(filters?.unread),
    hasAttachment: Boolean(filters?.hasAttachment),
    starred: Boolean(filters?.starred),
  }
}

function hasActiveFilters(filters) {
  if (!filters) return false
  return Boolean(
    filters.q
    || filters.from
    || Number.isFinite(filters.since)
    || Number.isFinite(filters.until)
    || (filters.folderScope && filters.folderScope !== 'all')
    || filters.unread
    || filters.hasAttachment
    || filters.starred,
  )
}

function doneText(action, label, count = 1) {
  let text = ACTION_DONE[action] || '操作已完成'
  if (label && (action === 'label' || action === 'unlabel')) text += `「${label}」`
  if (count > 1) text += `（${count} 封）`
  return text
}

function bulkConfirmCopy(action, label, count) {
  switch (action) {
    case 'archive':
      return {
        title: `归档 ${count} 封邮件？`,
        description: '归档后邮件会离开收件箱，仍可在「已归档」中找回；操作可在「最近操作」中撤销。',
        confirmText: '归档',
        icon: 'archive',
      }
    case 'unarchive':
      return {
        title: `把 ${count} 封邮件移回收件箱？`,
        description: '邮件会重新出现在收件箱，并可在「最近操作」中撤销。',
        confirmText: '移回收件箱',
        icon: 'inbox',
      }
    case 'trash':
      return {
        title: `将 ${count} 封邮件移入垃圾箱？`,
        description: '它们会离开当前文件夹，并可在「已删除」中恢复；不会立即永久删除。',
        confirmText: '移入垃圾箱',
        tone: 'danger',
        icon: 'trash',
      }
    case 'mark_read':
      return {
        title: `把 ${count} 封邮件标为已读？`,
        description: '这会更新这些邮件的已读状态，并同步到已连接的邮箱服务器；可在「最近操作」中撤销。',
        confirmText: '标为已读',
        icon: 'mailOpen',
      }
    case 'mark_unread':
      return {
        title: `把 ${count} 封邮件标为未读？`,
        description: '它们会重新显示为未读，并同步到已连接的邮箱服务器；可在「最近操作」中撤销。',
        confirmText: '标为未读',
        icon: 'mail',
      }
    case 'star':
      return {
        title: `为 ${count} 封邮件加星标？`,
        description: '加星标后邮件会出现在「已加星标」中；可在「最近操作」中撤销。',
        confirmText: '加星标',
        icon: 'star',
      }
    case 'unstar':
      return {
        title: `取消 ${count} 封邮件的星标？`,
        description: '它们会从「已加星标」中移除；可在「最近操作」中撤销。',
        confirmText: '取消星标',
        icon: 'star',
      }
    case 'label':
      return {
        title: `为 ${count} 封邮件添加标签？`,
        description: `这些邮件会加上标签「${label}」，方便以后按标签查找；可在「最近操作」中撤销。`,
        confirmText: '添加标签',
        icon: 'tag',
      }
    default:
      return {
        title: `对 ${count} 封邮件执行批量操作？`,
        description: '操作会先征得你的确认，并可在「最近操作」中撤销。',
        confirmText: '继续',
        icon: 'alert',
      }
  }
}

export default function App({ onToggleHostSidebar }) {
  const hostSidebarCollapsed = useHostSidebarCollapsed()
  const [phase, setPhase] = useState('loading')
  const [bootError, setBootError] = useState('')

  const [accounts, setAccounts] = useState([])
  const [selectedAccountId, setSelectedAccountId] = useState(null)
  const [settings, setSettings] = useState(null)
  const [ai, setAi] = useState(EMPTY_AI)
  const [labels, setLabels] = useState([])
  const [counts, setCounts] = useState({})
  const [activity, setActivity] = useState([])

  const [view, setView] = useState('inbox')
  const [threads, setThreads] = useState([])
  const [drafts, setDrafts] = useState([])
  const [total, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [listError, setListError] = useState(null)

  const [query, setQuery] = useState('')
  const [searchState, setSearchState] = useState(null)
  const [searchLoading, setSearchLoading] = useState(false)

  const [selectedThreadId, setSelectedThreadId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState(null)
  const [selectedIds, setSelectedIds] = useState([])
  const [analyzingId, setAnalyzingId] = useState(null)
  const [pendingBusy, setPendingBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [undoBusy, setUndoBusy] = useState(false)

  const [compose, setCompose] = useState(null)
  const [accountModal, setAccountModal] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(() => (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 820px)').matches
  ))
  const [toast, setToast] = useState(null)
  const [demoBusy, setDemoBusy] = useState(false)

  const accountsRef = useRef([])
  const accountIdRef = useRef(null)
  const settingsRef = useRef(null)
  const aiRef = useRef(EMPTY_AI)
  const labelsRef = useRef([])
  const countsRef = useRef({})
  const activityRef = useRef([])
  const viewRef = useRef('inbox')
  const threadsRef = useRef([])
  const hasMoreRef = useRef(false)
  const loadingRef = useRef(true)
  const loadingMoreRef = useRef(false)
  const queryRef = useRef('')
  const searchStateRef = useRef(null)
  const selectedThreadIdRef = useRef(null)
  const selectedIdsRef = useRef([])
  const composeRef = useRef(null)
  const accountModalRef = useRef(null)
  const settingsOpenRef = useRef(false)
  const confirmRef = useRef(null)
  const toastTimerRef = useRef(null)
  const pollBusyRef = useRef(false)
  const switchingRef = useRef(false)
  const syncingRef = useRef(false)
  const undoBusyRef = useRef(false)
  const pendingBusyRef = useRef(false)
  const autoPendingRunRef = useRef(false)
  const autoPendingWarnedRef = useRef(null)
  const preSearchViewRef = useRef('inbox')
  const searchSeqRef = useRef(0)
  const listSeqRef = useRef(0)
  const detailSeqRef = useRef(0)
  const accountSeqRef = useRef(0)
  const composeKeyRef = useRef(0)
  const searchInputRef = useRef(null)

  useEffect(() => { accountsRef.current = accounts }, [accounts])
  useEffect(() => { accountIdRef.current = selectedAccountId }, [selectedAccountId])
  useEffect(() => { settingsRef.current = settings }, [settings])
  useEffect(() => { aiRef.current = ai }, [ai])
  useEffect(() => { labelsRef.current = labels }, [labels])
  useEffect(() => { countsRef.current = counts }, [counts])
  useEffect(() => { activityRef.current = activity }, [activity])
  useEffect(() => {
    viewRef.current = view
    threadsRef.current = threads
    hasMoreRef.current = hasMore
    loadingRef.current = loading
    queryRef.current = query
    searchStateRef.current = searchState
    selectedThreadIdRef.current = selectedThreadId
    selectedIdsRef.current = selectedIds
    composeRef.current = compose
    accountModalRef.current = accountModal
    settingsOpenRef.current = settingsOpen
    confirmRef.current = confirm
  }, [view, threads, hasMore, loading, query, searchState, selectedThreadId, selectedIds, compose, accountModal, settingsOpen, confirm])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia('(max-width: 820px)')
    const onChange = event => {
      setIsMobile(event.matches)
      if (!event.matches) setMobileNavOpen(false)
    }
    media.addEventListener?.('change', onChange)
    return () => media.removeEventListener?.('change', onChange)
  }, [])

  useEffect(() => {
    if (!isMobile) setMobileNavOpen(false)
  }, [isMobile])

  useEffect(() => () => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
  }, [])

  // ---------------------------------------------------------------- toast

  function showToast(message, tone = 'ok', action = null) {
    if (!message) return
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    setToast({ message, tone, action: action || null })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, action ? 15000 : tone === 'error' ? 6000 : 4000)
  }

  function dismissToast() {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = null
    setToast(null)
  }

  // ---------------------------------------------------------------- local state helpers

  function setViewSafe(next) {
    viewRef.current = next
    setView(next)
  }

  function setThreadsSafe(next) {
    threadsRef.current = next
    setThreads(next)
  }

  function setHasMoreSafe(next) {
    hasMoreRef.current = Boolean(next)
    setHasMore(Boolean(next))
  }

  function setLoadingSafe(next) {
    loadingRef.current = Boolean(next)
    setLoading(Boolean(next))
  }

  function setQuerySafe(next) {
    queryRef.current = next
    setQuery(next)
  }

  function setSearchStateSafe(next) {
    searchStateRef.current = next
    setSearchState(next)
  }

  function setSelectedIdsSafe(next) {
    selectedIdsRef.current = next
    setSelectedIds(next)
  }

  function setComposeSafe(next) {
    composeRef.current = next
    setCompose(next)
  }

  function setAccountModalSafe(next) {
    accountModalRef.current = next
    setAccountModal(next)
  }

  function setSettingsOpenSafe(next) {
    settingsOpenRef.current = next
    setSettingsOpen(next)
  }

  function setConfirmSafe(next) {
    confirmRef.current = next
    setConfirm(next)
  }

  function closeReader() {
    detailSeqRef.current += 1
    selectedThreadIdRef.current = null
    setSelectedThreadId(null)
    setDetail(null)
    setDetailLoading(false)
    setDetailError(null)
  }

  function applyMeta(data, { select = true } = {}) {
    const nextAccounts = Array.isArray(data?.accounts) ? data.accounts : []
    accountsRef.current = nextAccounts
    setAccounts(nextAccounts)
    if (select) {
      const nextId = data?.selectedAccountId || null
      accountIdRef.current = nextId
      setSelectedAccountId(nextId)
    }
    const nextSettings = data?.settings || null
    settingsRef.current = nextSettings
    setSettings(nextSettings)
    const nextAi = normalizeAi(data?.ai, nextSettings)
    aiRef.current = nextAi
    setAi(nextAi)
    if (nextAccounts.length) {
      if (data?.labels !== undefined) {
        const nextLabels = Array.isArray(data.labels) ? data.labels : []
        labelsRef.current = nextLabels
        setLabels(nextLabels)
      }
      if (data?.counts !== undefined) {
        const nextCounts = data.counts || {}
        countsRef.current = nextCounts
        setCounts(nextCounts)
      }
      if (data?.activity !== undefined) {
        const nextActivity = Array.isArray(data.activity) ? data.activity : []
        activityRef.current = nextActivity
        setActivity(nextActivity)
      }
    } else {
      labelsRef.current = []
      setLabels([])
      countsRef.current = {}
      setCounts({})
      activityRef.current = []
      setActivity([])
    }
  }

  function applyBootList(data) {
    const nextThreads = Array.isArray(data?.threads) ? data.threads : []
    const nextDrafts = Array.isArray(data?.drafts) ? data.drafts : []
    setThreadsSafe(nextThreads)
    setDrafts(nextDrafts)
    setTotal(Number(data?.total) || 0)
    setHasMoreSafe(Boolean(data?.hasMore))
    loadingMoreRef.current = false
    setLoadingMore(false)
    setLoadingSafe(false)
    setListError(null)
    setSearchLoading(false)
    setSearchStateSafe(null)
    setSelectedIdsSafe([])
    if (data?.counts !== undefined) {
      const nextCounts = data.counts || {}
      countsRef.current = nextCounts
      setCounts(nextCounts)
    }
  }

  function resetForNoAccounts() {
    switchingRef.current = false
    ++listSeqRef.current
    ++searchSeqRef.current
    closeReader()
    setViewSafe('inbox')
    setQuerySafe('')
    setSearchStateSafe(null)
    setSearchLoading(false)
    setThreadsSafe([])
    setDrafts([])
    setTotal(0)
    setHasMoreSafe(false)
    loadingMoreRef.current = false
    setLoadingMore(false)
    setLoadingSafe(false)
    setListError(null)
    setSelectedIdsSafe([])
    setAnalyzingId(null)
    setSyncing(false)
    syncingRef.current = false
    setPendingBusy(false)
    pendingBusyRef.current = false
    autoPendingWarnedRef.current = null
    setUndoBusy(false)
    undoBusyRef.current = false
    setAccountModalSafe(null)
    setSettingsOpenSafe(false)
    setComposeSafe(null)
    setConfirmSafe(null)
    setConfirmBusy(false)
    setMobileNavOpen(false)
    setPhase('ready')
  }

  // ---------------------------------------------------------------- bootstrap

  async function initialize() {
    setPhase('loading')
    setBootError('')
    switchingRef.current = true
    const seq = ++accountSeqRef.current
    ++listSeqRef.current
    ++searchSeqRef.current
    closeReader()
    try {
      const data = await api.bootstrap()
      if (seq !== accountSeqRef.current) return
      applyMeta(data, { select: true })
      setQuerySafe('')
      setSearchStateSafe(null)
      setSearchLoading(false)
      setSelectedIdsSafe([])
      setViewSafe(data.initialView || (data.settings?.aiAutoAnalyze ? 'focus' : 'inbox'))
      if (!data.accounts?.length) {
        resetForNoAccounts()
        return
      }
      applyBootList(data)
      setPhase('ready')
    } catch (error) {
      if (seq !== accountSeqRef.current) return
      setBootError(error?.message || '无法连接邮件服务，请确认 DSH 正在运行后重试。')
      setPhase('error')
    } finally {
      if (seq === accountSeqRef.current) switchingRef.current = false
    }
  }

  useEffect(() => {
    void initialize()
    return () => {
      ++accountSeqRef.current
      ++listSeqRef.current
      ++searchSeqRef.current
      ++detailSeqRef.current
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function refreshMeta() {
    const accountId = accountIdRef.current
    if (!accountId) return null
    try {
      const data = await api.bootstrap(accountId)
      if (!data) return null
      if (data.selectedAccountId !== accountIdRef.current) {
        if (data.selectedAccountId) {
          if (!switchingRef.current) void selectAccount(data.selectedAccountId)
        } else if (!switchingRef.current) {
          applyMeta(data, { select: true })
          resetForNoAccounts()
        }
        return null
      }
      applyMeta(data)
      return data
    } catch {
      // Background refresh must never interrupt the current reading flow.
      return null
    }
  }

  // ---------------------------------------------------------------- list / search

  async function loadView(target, { silent = false } = {}) {
    if (!target || target === 'search') return null
    const accountId = accountIdRef.current
    if (!accountId) return null
    const seq = ++listSeqRef.current
    ++searchSeqRef.current
    if (!silent) {
      viewRef.current = target
      setView(target)
      closeReader()
      setQuerySafe('')
      setSearchStateSafe(null)
      setSearchLoading(false)
      setSelectedIdsSafe([])
      setLoadingSafe(true)
      loadingMoreRef.current = false
      setLoadingMore(false)
      setListError(null)
      setThreadsSafe([])
      setDrafts([])
      setTotal(0)
      setHasMoreSafe(false)
    } else {
      viewRef.current = target
      setView(target)
    }
    try {
      const data = await api.threads({ accountId, view: target, limit: PAGE_SIZE, offset: 0 })
      if (seq !== listSeqRef.current || accountId !== accountIdRef.current || viewRef.current !== target) return null
      const nextThreads = Array.isArray(data?.threads) ? data.threads : []
      const nextDrafts = Array.isArray(data?.drafts) ? data.drafts : []
      setThreadsSafe(nextThreads)
      setDrafts(nextDrafts)
      setTotal(Number(data?.total) || 0)
      setHasMoreSafe(Boolean(data?.hasMore))
      if (data?.counts !== undefined) {
        const nextCounts = data.counts || {}
        countsRef.current = nextCounts
        setCounts(nextCounts)
      }
      setSelectedIdsSafe(selectedIdsRef.current.filter(id => nextThreads.some(thread => thread.id === id)))
      setLoadingSafe(false)
      loadingMoreRef.current = false
      setLoadingMore(false)
      setListError(null)
      return data
    } catch (error) {
      if (seq !== listSeqRef.current) return null
      if (silent) {
        showToast(`刷新邮件列表失败：${error?.message || '请稍后重试。'}`, 'error')
      } else {
        setLoadingSafe(false)
        setListError(error?.message || '加载邮件失败，请稍后重试。')
      }
      return null
    }
  }

  async function handleSearchSubmit(rawQuery) {
    const accountId = accountIdRef.current
    if (!accountId) return
    const text = String(rawQuery ?? queryRef.current ?? '').trim()
    if (!text) {
      handleClearSearch()
      return
    }
    const seq = ++searchSeqRef.current
    const listSeq = ++listSeqRef.current
    if (viewRef.current !== 'search') preSearchViewRef.current = viewRef.current
    closeReader()
    setViewSafe('search')
    setSelectedIdsSafe([])
    setQuerySafe(text)
    setSearchStateSafe(null)
    setSearchLoading(true)
    setListError(null)
    setLoadingSafe(true)
    loadingMoreRef.current = false
    setLoadingMore(false)
    setThreadsSafe([])
    setDrafts([])
    setTotal(0)
    setHasMoreSafe(false)
    try {
      const data = await api.search(accountId, text)
      if (seq !== searchSeqRef.current || listSeq !== listSeqRef.current || accountId !== accountIdRef.current) return
      const filters = normalizeFilters(data?.filters)
      const nextSearch = {
        filters,
        usedAi: Boolean(data?.usedAi),
        explanation: data?.explanation || '',
        warning: data?.warning || null,
        adjusted: Boolean(data?.adjusted),
        provider: data?.provider || null,
        model: data?.model || null,
      }
      setSearchStateSafe(nextSearch)
      setThreadsSafe(Array.isArray(data?.threads) ? data.threads : [])
      setDrafts([])
      setTotal(Number(data?.total) || 0)
      setHasMoreSafe(Boolean(data?.hasMore))
      if (data?.counts !== undefined) {
        const nextCounts = data.counts || {}
        countsRef.current = nextCounts
        setCounts(nextCounts)
      }
      setSearchLoading(false)
      setLoadingSafe(false)
      if (!data?.usedAi && data?.warning && !data?.adjusted) showToast(data.warning, 'warn')
    } catch (error) {
      if (seq !== searchSeqRef.current) return
      setSearchLoading(false)
      setLoadingSafe(false)
      setListError(error?.message || '搜索失败，请稍后重试。')
    }
  }

  async function runFilteredSearch(filters, meta = null, { silent = false } = {}) {
    const accountId = accountIdRef.current
    if (!accountId) return null
    const clean = normalizeFilters(filters)
    const seq = ++searchSeqRef.current
    const listSeq = ++listSeqRef.current
    if (!silent) {
      if (viewRef.current !== 'search') preSearchViewRef.current = viewRef.current
      closeReader()
      setViewSafe('search')
      setSelectedIdsSafe([])
      setThreadsSafe([])
      setDrafts([])
      setTotal(0)
      setHasMoreSafe(false)
      setListError(null)
      setLoadingSafe(true)
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
    setSearchLoading(true)
    setQuerySafe(clean.q || '')
    const initialMeta = {
      filters: clean,
      usedAi: Boolean(meta?.usedAi),
      explanation: meta?.explanation || '按筛选条件查找邮件。',
      warning: meta?.warning || null,
      adjusted: Boolean(meta?.adjusted),
      provider: meta?.provider || null,
      model: meta?.model || null,
    }
    const previous = searchStateRef.current
    if (!silent || previous) {
      setSearchStateSafe({
        ...(silent && previous ? previous : {}),
        ...initialMeta,
        filters: clean,
      })
    }
    try {
      const params = {
        accountId,
        ...filtersToParams(clean),
        limit: SEARCH_PAGE_SIZE,
        offset: 0,
      }
      const data = await api.threads(params)
      if (seq !== searchSeqRef.current || listSeq !== listSeqRef.current || accountId !== accountIdRef.current) return null
      const current = searchStateRef.current || {}
      setSearchStateSafe({
        ...current,
        ...(meta || {}),
        filters: clean,
        usedAi: meta?.usedAi ?? current.usedAi ?? false,
        explanation: meta?.explanation ?? current.explanation ?? '已按筛选条件查找邮件。',
        warning: meta?.warning ?? current.warning ?? null,
        adjusted: meta?.adjusted ?? current.adjusted ?? false,
        provider: meta?.provider ?? current.provider ?? null,
        model: meta?.model ?? current.model ?? null,
      })
      setThreadsSafe(Array.isArray(data?.threads) ? data.threads : [])
      setDrafts([])
      setTotal(Number(data?.total) || 0)
      setHasMoreSafe(Boolean(data?.hasMore))
      if (data?.counts !== undefined) {
        const nextCounts = data.counts || {}
        countsRef.current = nextCounts
        setCounts(nextCounts)
      }
      setSearchLoading(false)
      setLoadingSafe(false)
      return data
    } catch (error) {
      if (seq !== searchSeqRef.current) return null
      setSearchLoading(false)
      setLoadingSafe(false)
      if (!silent) {
        setListError(error?.message || '搜索失败，请稍后重试。')
      } else {
        showToast(`刷新搜索结果失败：${error?.message || '请稍后重试。'}`, 'error')
      }
      return null
    }
  }

  function validBackView(candidate) {
    if (!candidate || candidate === 'search') return false
    if (BUILTIN_VIEWS.has(candidate)) return true
    if (candidate.startsWith('label:')) return labelsRef.current.some(label => `label:${label.id}` === candidate)
    return false
  }

  function handleClearSearch() {
    ++searchSeqRef.current
    setSearchLoading(false)
    setLoadingSafe(false)
    setSearchStateSafe(null)
    setQuerySafe('')
    if (viewRef.current !== 'search') return
    const target = validBackView(preSearchViewRef.current)
      ? preSearchViewRef.current
      : settingsRef.current?.aiAutoAnalyze ? 'focus' : 'inbox'
    void loadView(target)
  }

  function handleRemoveChip(key) {
    const current = searchStateRef.current
    if (!current?.filters) return
    const next = clearFilter(current.filters, key)
    setQuerySafe(next.q || '')
    if (!hasActiveFilters(next)) {
      handleClearSearch()
      return
    }
    void runFilteredSearch(next, {
      usedAi: false,
      explanation: '已更新筛选条件。',
      warning: null,
      adjusted: false,
      provider: null,
      model: null,
    })
  }

  function handleApplySearchFilters(nextFilters) {
    if (!accountIdRef.current) return
    const clean = normalizeFilters(nextFilters)
    if (!hasActiveFilters(clean)) {
      handleClearSearch()
      return
    }
    void runFilteredSearch(clean, {
      usedAi: false,
      explanation: '按筛选条件查找邮件。',
      warning: null,
      adjusted: false,
      provider: null,
      model: null,
    })
  }

  async function handleLoadMore() {
    if (loadingMoreRef.current || loadingRef.current) return
    const accountId = accountIdRef.current
    if (!accountId) return
    if (viewRef.current === 'search') {
      const current = searchStateRef.current
      if (!current || !hasMoreRef.current) return
      const seq = searchSeqRef.current
      const listSeq = listSeqRef.current
      loadingMoreRef.current = true
      setLoadingMore(true)
      try {
        const params = {
          accountId,
          ...filtersToParams(current.filters),
          limit: SEARCH_PAGE_SIZE,
          offset: threadsRef.current.length,
        }
        const data = await api.threads(params)
        if (seq !== searchSeqRef.current || listSeq !== listSeqRef.current || accountId !== accountIdRef.current) return
        const seen = new Set(threadsRef.current.map(thread => thread.id))
        const appended = (Array.isArray(data?.threads) ? data.threads : []).filter(thread => !seen.has(thread.id))
        setThreadsSafe([...threadsRef.current, ...appended])
        setTotal(Number(data?.total) || 0)
        setHasMoreSafe(Boolean(data?.hasMore))
        if (data?.counts !== undefined) {
          const nextCounts = data.counts || {}
          countsRef.current = nextCounts
          setCounts(nextCounts)
        }
      } catch (error) {
        showToast(`加载更多失败：${error?.message || '请稍后重试。'}`, 'error')
      } finally {
        loadingMoreRef.current = false
        setLoadingMore(false)
      }
      return
    }
    if (!hasMoreRef.current) return
    const viewAtStart = viewRef.current
    const seq = listSeqRef.current
    loadingMoreRef.current = true
    setLoadingMore(true)
    try {
      const data = await api.threads({ accountId, view: viewAtStart, limit: PAGE_SIZE, offset: threadsRef.current.length })
      if (seq !== listSeqRef.current || viewAtStart !== viewRef.current || accountId !== accountIdRef.current) return
      const seen = new Set(threadsRef.current.map(thread => thread.id))
      const appended = (Array.isArray(data?.threads) ? data.threads : []).filter(thread => !seen.has(thread.id))
      setThreadsSafe([...threadsRef.current, ...appended])
      setTotal(Number(data?.total) || 0)
      setHasMoreSafe(Boolean(data?.hasMore))
      if (data?.counts !== undefined) {
        const nextCounts = data.counts || {}
        countsRef.current = nextCounts
        setCounts(nextCounts)
      }
    } catch (error) {
      showToast(`加载更多失败：${error?.message || '请稍后重试。'}`, 'error')
    } finally {
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
  }

  async function refreshCurrentList({ silent = true } = {}) {
    const currentView = viewRef.current
    if (currentView === 'search') {
      const current = searchStateRef.current
      if (!current) return null
      return await runFilteredSearch(current.filters, null, { silent })
    }
    return await loadView(currentView, { silent })
  }

  async function refreshAfterChange({ threadId = selectedThreadIdRef.current, refreshSelected = true } = {}) {
    const data = await refreshCurrentList({ silent: true })
    if (data) {
      const ids = new Set((Array.isArray(data.threads) ? data.threads : []).map(thread => thread.id))
      const draftSourceIds = new Set(
        (Array.isArray(data.drafts) ? data.drafts : []).map(draft => draft.sourceThreadId || draft.threadId).filter(Boolean),
      )
      const selected = selectedThreadIdRef.current
      const selectedInList = selected
        ? (ids.has(selected) || draftSourceIds.has(selected))
        : false
      if (selected && !selectedInList && viewRef.current !== 'drafts') {
        closeReader()
      } else if (refreshSelected && selected && selectedInList) {
        await refreshThreadDetail(selected)
      }
    }
    void refreshMeta()
    return data
  }

  // ---------------------------------------------------------------- thread reading

  async function refreshThreadDetail(threadId) {
    if (!threadId) return
    try {
      const data = await api.thread(threadId)
      if (selectedThreadIdRef.current !== threadId) return
      const nextDetail = {
        thread: data?.thread || data || null,
        messages: Array.isArray(data?.messages) ? data.messages : [],
      }
      setDetail(nextDetail)
      setDetailError(null)
      if (Array.isArray(data?.labels)) {
        const nextLabels = mergeLabels(labelsRef.current, data.labels)
        labelsRef.current = nextLabels
        setLabels(nextLabels)
      }
    } catch (error) {
      if (selectedThreadIdRef.current !== threadId) return
      setDetailError(error?.message || '读取邮件失败，请稍后重试。')
    }
  }

  function updateThreadInList(updated) {
    if (!updated?.id) return
    setThreadsSafe(threadsRef.current.map(thread => (thread.id === updated.id ? { ...thread, ...updated } : thread)))
  }

  async function openThread(threadId) {
    if (!threadId) return
    const seq = ++detailSeqRef.current
    selectedThreadIdRef.current = threadId
    setSelectedThreadId(threadId)
    setMobileNavOpen(false)
    setDetail(null)
    setDetailError(null)
    setDetailLoading(true)
    try {
      const data = await api.thread(threadId)
      if (seq !== detailSeqRef.current || selectedThreadIdRef.current !== threadId) return
      const nextDetail = {
        thread: data?.thread || data || null,
        messages: Array.isArray(data?.messages) ? data.messages : [],
      }
      setDetail(nextDetail)
      setDetailError(null)
      setDetailLoading(false)
      if (Array.isArray(data?.labels)) {
        const nextLabels = mergeLabels(labelsRef.current, data.labels)
        labelsRef.current = nextLabels
        setLabels(nextLabels)
      }
      const thread = nextDetail.thread
      const hasUnread = (Number(thread?.unreadCount) || 0) > 0
        || nextDetail.messages.some(message => message.direction === 'in' && !message.seen)
      if (hasUnread) {
        try {
          const readResult = await api.markRead(threadId)
          if (seq === detailSeqRef.current && selectedThreadIdRef.current === threadId && readResult?.thread) {
            setDetail(previous => (previous ? { ...previous, thread: { ...previous.thread, ...readResult.thread } } : previous))
            updateThreadInList(readResult.thread)
            void refreshMeta()
          }
          if (readResult?.warning) showToast(readResult.warning, 'warn')
        } catch (error) {
          showToast(`未能标记已读：${error?.message || '请稍后重试。'}`, 'warn')
        }
      }
    } catch (error) {
      if (seq !== detailSeqRef.current || selectedThreadIdRef.current !== threadId) return
      setDetailLoading(false)
      setDetailError(error?.message || '读取邮件失败，请稍后重试。')
    }
  }

  function handleRetryDetail() {
    const id = selectedThreadIdRef.current
    if (id) void openThread(id)
  }

  // ---------------------------------------------------------------- account lifecycle

  async function handleSelectAccount(accountId) {
    if (!accountId) return
    if (accountId === accountIdRef.current && !switchingRef.current) {
      setAccountModalSafe(null)
      return
    }
    await selectAccount(accountId)
  }

  async function selectAccount(accountId) {
    if (!accountId) return
    const seq = ++accountSeqRef.current
    switchingRef.current = true
    autoPendingWarnedRef.current = null
    ++listSeqRef.current
    ++searchSeqRef.current
    ++detailSeqRef.current
    const previousView = viewRef.current
    const keepView = previousView !== 'search'
      && !String(previousView).startsWith('label:')
      && BUILTIN_VIEWS.has(previousView)
      ? previousView
      : null
    setAccountModalSafe(null)
    setConfirmSafe(null)
    setSettingsOpenSafe(false)
    setMobileNavOpen(false)
    closeReader()
    setQuerySafe('')
    setSearchStateSafe(null)
    setSearchLoading(false)
    setSelectedIdsSafe([])
    setThreadsSafe([])
    setDrafts([])
    setTotal(0)
    setHasMoreSafe(false)
    setLoadingSafe(true)
    loadingMoreRef.current = false
    setLoadingMore(false)
    setListError(null)
    setCounts({})
    countsRef.current = {}
    setLabels([])
    labelsRef.current = []
    setActivity([])
    accountIdRef.current = accountId
    setSelectedAccountId(accountId)
    try {
      const data = await api.bootstrap(accountId)
      if (seq !== accountSeqRef.current) return
      applyMeta(data, { select: true })
      const activeId = data.selectedAccountId || accountId
      const target = keepView || data.initialView || (data.settings?.aiAutoAnalyze ? 'focus' : 'inbox')
      viewRef.current = target
      setView(target)
      if (target === (data.initialView || 'inbox') && activeId === data.selectedAccountId) {
        applyBootList(data)
      } else {
        await loadView(target, { silent: true })
      }
    } catch (error) {
      if (seq !== accountSeqRef.current) return
      setLoadingSafe(false)
      setListError(error?.message || '切换邮箱账户失败，请稍后重试。')
      showToast(`切换邮箱失败：${error?.message || '请稍后重试'}`, 'error')
    } finally {
      if (seq === accountSeqRef.current) switchingRef.current = false
    }
  }

  async function handleAccountAdded(result, meta = {}) {
    const account = result?.account || result
    setAccountModalSafe(null)
    if (!account?.id) {
      showToast('邮箱已连接，但未返回账户信息，请刷新后重试。', 'warn')
      return
    }
    const seq = ++accountSeqRef.current
    switchingRef.current = true
    autoPendingWarnedRef.current = null
    ++listSeqRef.current
    ++searchSeqRef.current
    ++detailSeqRef.current
    closeReader()
    setConfirmSafe(null)
    setSettingsOpenSafe(false)
    setMobileNavOpen(false)
    setQuerySafe('')
    setSearchStateSafe(null)
    setSearchLoading(false)
    setSelectedIdsSafe([])
    setThreadsSafe([])
    setDrafts([])
    setTotal(0)
    setHasMoreSafe(false)
    setLoadingSafe(true)
    loadingMoreRef.current = false
    setLoadingMore(false)
    setListError(null)
    setCounts({})
    setLabels([])
    setActivity([])
    accountIdRef.current = account.id
    setSelectedAccountId(account.id)
    try {
      const data = await api.bootstrap(account.id)
      if (seq !== accountSeqRef.current) return
      applyMeta(data, { select: true })
      const activeId = data.selectedAccountId || account.id
      const target = data.initialView || (data.settings?.aiAutoAnalyze ? 'focus' : 'inbox')
      viewRef.current = target
      setView(target)
      applyBootList(data)
      switchingRef.current = false
      if (meta.demo || account.isDemo) {
        showToast('演示邮箱已就绪，所有操作都在本地模拟，不会发送或修改真实邮件。', 'ok')
      } else {
        showToast('邮箱已连接，正在同步近期邮件…', 'ok')
        await handleSync(activeId)
      }
    } catch (error) {
      if (seq !== accountSeqRef.current) return
      setLoadingSafe(false)
      setListError(error?.message || '加载新邮箱失败，请稍后重试。')
      showToast(`邮箱已连接，但加载失败：${error?.message || '请稍后重试'}`, 'warn')
    } finally {
      if (seq === accountSeqRef.current) switchingRef.current = false
    }
  }

  async function handleOnboardingDemo() {
    if (demoBusy) return
    setDemoBusy(true)
    switchingRef.current = true
    const seq = ++accountSeqRef.current
    ++listSeqRef.current
    ++searchSeqRef.current
    ++detailSeqRef.current
    closeReader()
    const savedQuery = queryRef.current
    setQuerySafe('')
    setSearchStateSafe(null)
    setSearchLoading(false)
    setSelectedIdsSafe([])
    try {
      const result = await api.addDemo()
      const account = result?.account || result
      if (!account?.id) throw new Error('演示邮箱创建失败，请稍后重试。')
      const data = await api.bootstrap(account.id)
      if (seq !== accountSeqRef.current) return
      applyMeta(data, { select: true })
      const target = data.initialView || (data.settings?.aiAutoAnalyze ? 'focus' : 'inbox')
      viewRef.current = target
      setView(target)
      applyBootList(data)
      setAccountModalSafe(null)
      setPhase('ready')
      showToast('演示邮箱已就绪，所有操作都在本地模拟，不会发送或修改真实邮件。', 'ok')
    } catch (error) {
      if (seq === accountSeqRef.current) {
        setQuerySafe(savedQuery)
        showToast(`创建演示邮箱失败：${error?.message || '请稍后重试'}`, 'error')
      }
    } finally {
      if (seq === accountSeqRef.current) switchingRef.current = false
      setDemoBusy(false)
    }
  }

  async function handleRemoveAccount(removed) {
    if (!removed?.id) return
    setAccountModalSafe(null)
    setConfirmSafe(null)
    if (removed.id !== accountIdRef.current) {
      void refreshMeta()
      showToast(`已移除 ${removed.email || removed.name || '邮箱账户'}。`, 'ok')
      return
    }
    const seq = ++accountSeqRef.current
    switchingRef.current = true
    ++listSeqRef.current
    ++searchSeqRef.current
    ++detailSeqRef.current
    closeReader()
    setQuerySafe('')
    setSearchStateSafe(null)
    setSearchLoading(false)
    setSelectedIdsSafe([])
    setThreadsSafe([])
    setDrafts([])
    setTotal(0)
    setHasMoreSafe(false)
    setListError(null)
    setLoadingSafe(true)
    setCounts({})
    setLabels([])
    setActivity([])
    try {
      const data = await api.bootstrap()
      if (seq !== accountSeqRef.current) return
      applyMeta(data, { select: true })
      const activeId = data.selectedAccountId
      if (!activeId) {
        resetForNoAccounts()
        showToast(`已移除 ${removed.email || removed.name || '邮箱账户'}。`, 'ok')
        return
      }
      const target = data.initialView || (data.settings?.aiAutoAnalyze ? 'focus' : 'inbox')
      viewRef.current = target
      setView(target)
      applyBootList(data)
      setPhase('ready')
      const nextAccount = (data.accounts || []).find(account => account.id === activeId)
      showToast(`已移除 ${removed.email || removed.name || '邮箱账户'}，切换到 ${nextAccount?.email || nextAccount?.name || '其他邮箱'}。`, 'ok')
      void refreshMeta()
    } catch (error) {
      setAccountModalSafe(null)
      showToast(`邮箱已移除，但加载邮箱列表失败：${error?.message || '请稍后重试'}`, 'warn')
      void initialize()
    } finally {
      if (seq === accountSeqRef.current) switchingRef.current = false
    }
  }

  async function handleSync(explicitAccountId) {
    const accountId = explicitAccountId || accountIdRef.current
    if (!accountId || syncingRef.current) return
    const seq = accountSeqRef.current
    syncingRef.current = true
    setSyncing(true)
    try {
      const result = await api.syncAccount(accountId)
      if (seq !== accountSeqRef.current || accountId !== accountIdRef.current) return
      const fetched = Number(result?.fetched) || 0
      const inserted = Number(result?.inserted) || 0
      const warnings = warningList(result)
      if (result?.demo) {
        showToast('演示邮箱使用本地示例数据，无需同步。', 'info')
      } else {
        const base = inserted > 0
          ? `同步完成：查看了 ${fetched} 封邮件，新增 ${inserted} 封。`
          : '已是最新，没有发现新邮件。'
        if (warnings.length) showToast(`${base} ${warnings[0]}`, 'warn')
        else showToast(base, 'ok')
      }
      await refreshMeta()
      autoPendingWarnedRef.current = null
      await refreshAfterChange({ refreshSelected: true })
      if (settingsRef.current?.aiAutoAnalyze && !aiRef.current?.available) void warnMissingAi()
    } catch (error) {
      if (seq === accountSeqRef.current) {
        showToast(`同步失败：${error?.message || '请检查邮箱连接后重试。'}`, 'error')
        void refreshMeta()
      }
    } finally {
      syncingRef.current = false
      setSyncing(false)
    }
  }

  function warnMissingAi() {
    if (warnMissingAi.shown) return
    warnMissingAi.shown = true
    showToast('已开启自动 AI 整理，但还没有可用的 AI 模型。请到「设置 → AI 与隐私」选择模型。', 'warn')
  }

  // ---------------------------------------------------------------- settings / labels

  function handleSettingsSaved(nextSettings, nextAi) {
    const normalized = nextSettings || settingsRef.current
    if (normalized) {
      settingsRef.current = normalized
      setSettings(normalized)
    }
    if (nextAi) {
      const normalizedAi = normalizeAi(nextAi, normalized)
      aiRef.current = normalizedAi
      setAi(normalizedAi)
    }
    autoPendingWarnedRef.current = null
    setSettingsOpenSafe(false)
    showToast('设置已保存。', 'ok')
    void refreshMeta()
  }

  async function handleLabelCreate(name, color) {
    const accountId = accountIdRef.current
    if (!accountId) throw new Error('邮箱账户尚未就绪，请稍后重试。')
    try {
      const result = await api.createLabel(accountId, name, color)
      if (Array.isArray(result?.labels)) {
        const nextLabels = result.labels
        labelsRef.current = nextLabels
        setLabels(nextLabels)
      } else if (result?.label) {
        const nextLabels = mergeLabels(labelsRef.current, [result.label])
        labelsRef.current = nextLabels
        setLabels(nextLabels)
      }
      return result?.label || null
    } catch (error) {
      throw new Error(error?.message || '创建标签失败，请稍后重试。')
    }
  }

  // ---------------------------------------------------------------- organize / undo

  function actionToast(action, label, count, batchId, warnings = []) {
    const text = doneText(action, label, count)
    const message = warnings.length ? `${text}。${warnings[0]}` : text
    showToast(
      message,
      warnings.length ? 'warn' : 'ok',
      batchId ? {
        label: '撤销',
        onClick: () => { void handleUndo(batchId) },
      } : null,
    )
  }

  async function performOrganize(action, threadIds, label = '') {
    const accountId = accountIdRef.current
    if (!accountId || !threadIds?.length) return null
    try {
      const result = await api.organize({
        threadIds,
        action,
        label: label || '',
        lang: document.documentElement?.lang?.startsWith('en') ? 'en' : 'zh',
      })
      await refreshAfterChange({ refreshSelected: true })
      setSelectedIdsSafe([])
      const changed = Number(result?.changed) || 0
      if (changed > 0) {
        actionToast(action, label, changed, result?.batchId, warningList(result))
      } else {
        showToast(result?.message || '所选邮件已处于目标状态，无需变更。', 'info')
      }
      return result
    } catch (error) {
      showToast(`操作失败：${error?.message || '请稍后重试。'}`, 'error')
      return null
    }
  }

  async function handleThreadAction(action, thread, label = '') {
    if (!thread?.id) return
    if (viewRef.current === 'focus' && thread.focusDone && (action === 'archive' || action === 'trash')) {
      setConfirmSafe({
        ...bulkConfirmCopy(action === 'trash' ? 'trash' : 'archive', '', 1),
        title: action === 'trash' ? '删除已完成的邮件？' : '归档已完成的邮件？',
        description: '这封邮件已在「今日聚焦」中标记为完成。继续后它会离开当前列表，你可以在「最近操作」中撤销。',
        run: () => performOrganize(action, [thread.id], label),
      })
      return
    }
    await performOrganize(action, [thread.id], label)
  }

  function handleBulk(action, ids, label = '') {
    const picked = (Array.isArray(ids) ? ids : []).filter(Boolean)
    if (!picked.length) return
    setConfirmSafe({
      ...bulkConfirmCopy(action, label, picked.length),
      run: () => performOrganize(action, picked, label),
    })
  }

  async function runConfirm() {
    const current = confirmRef.current
    if (!current || confirmBusy) return
    setConfirmBusy(true)
    try {
      await current.run?.()
    } catch (error) {
      showToast(`操作失败：${error?.message || '请稍后重试。'}`, 'error')
    } finally {
      setConfirmBusy(false)
      setConfirmSafe(null)
    }
  }

  async function handleUndo(batchId = null) {
    if (undoBusyRef.current) return
    undoBusyRef.current = true
    setUndoBusy(true)
    try {
      const result = await api.undo(batchId)
      await refreshAfterChange({ refreshSelected: true })
      setSelectedIdsSafe([])
      const warnings = warningList(result)
      if (warnings.length) showToast(`已撤销部分操作：${warnings[0]}`, 'warn')
      else showToast(batchId ? '已撤销刚才的操作。' : '已撤销最近一次操作。', 'ok')
    } catch (error) {
      showToast(`撤销失败：${error?.message || '请稍后重试。'}`, 'error')
      void refreshMeta()
    } finally {
      undoBusyRef.current = false
      setUndoBusy(false)
    }
  }

  // ---------------------------------------------------------------- AI actions

  function ensureAiReady() {
    if (aiRef.current?.available) return true
    showToast('还没有可用的 AI 模型，请先到「设置 → AI 与隐私」选择模型。', 'warn')
    setSettingsOpenSafe(true)
    return false
  }

  async function handleAnalyze(thread, force = false) {
    if (!thread?.id || analyzingId) return
    if (!ensureAiReady()) return
    setAnalyzingId(thread.id)
    try {
      await api.analyze(thread.id, { force: Boolean(force) })
      await refreshAfterChange({ threadId: thread.id, refreshSelected: true })
      showToast(force ? '已重新分析这封邮件。' : 'AI 已读完这封邮件，可以查看摘要与建议。', 'ok')
    } catch (error) {
      showToast(`AI 分析未完成：${error?.message || '请稍后重试。'}`, 'error')
    } finally {
      setAnalyzingId(null)
    }
  }

  async function handleAnalyzePending() {
    const accountId = accountIdRef.current
    if (!accountId || pendingBusyRef.current) return
    if (!ensureAiReady()) return
    pendingBusyRef.current = true
    setPendingBusy(true)
    try {
      const result = await api.analyzePending(accountId, 8)
      await refreshAfterChange({ refreshSelected: true })
      const analyzed = Number(result?.analyzed) || 0
      const failed = Number(result?.failed) || 0
      const remaining = Number(result?.remaining) || 0
      if (result?.aborted) {
        showToast(
          analyzed > 0
            ? `AI 暂时不可用，已分析 ${analyzed} 封，剩余 ${remaining} 封可稍后继续。`
            : `AI 分析未完成：${result?.errors?.[0]?.message || '请检查 AI 模型设置后重试。'}`,
          'warn',
        )
      } else if (remaining > 0) {
        showToast(`AI 已分析 ${analyzed} 封${failed ? `（${failed} 封未完成）` : ''}，还有 ${remaining} 封可在稍后继续。`, 'ok')
      } else if (analyzed > 0) {
        showToast(`AI 已分析 ${analyzed} 封邮件${failed ? `，其中 ${failed} 封未完成` : ''}。`, failed ? 'warn' : 'ok')
      } else {
        showToast('没有需要 AI 分析的邮件。', 'info')
      }
    } catch (error) {
      showToast(`AI 分析未完成：${error?.message || '请稍后重试。'}`, 'error')
    } finally {
      pendingBusyRef.current = false
      setPendingBusy(false)
    }
  }

  // Continue an auto-analysis queue while the user is on the mail page. The
  // backend starts the first batch after sync (using the same per-account run
  // key), so this worker naturally waits for that run and then drains any
  // remainder. It stops on account switch, disabled setting, unavailable AI,
  // or an aborted/failed batch instead of retrying forever.
  async function processPendingAuto() {
    if (autoPendingRunRef.current) return
    const startAccountId = accountIdRef.current
    const startAccount = accountsRef.current.find(item => item.id === startAccountId)
    if (!startAccount || startAccount.isDemo) return
    autoPendingRunRef.current = true
    pendingBusyRef.current = true
    setPendingBusy(true)
    let analyzedTotal = 0
    let failedTotal = 0
    let abortedResult = null
    let interrupted = null
    try {
      for (let round = 0; round < 20; round += 1) {
        if (switchingRef.current || accountIdRef.current !== startAccountId) break
        const account = accountsRef.current.find(item => item.id === startAccountId)
        if (!account || account.isDemo) break
        if (!settingsRef.current?.aiAutoAnalyze || !aiRef.current?.available) break
        const result = await api.analyzePending(startAccountId, 5)
        if (accountIdRef.current !== startAccountId) break
        analyzedTotal += Number(result?.analyzed) || 0
        failedTotal += Number(result?.failed) || 0
        if (result?.aborted) abortedResult = result
        await refreshMeta()
        if (accountIdRef.current !== startAccountId) break
        if (selectedThreadIdRef.current) await refreshThreadDetail(selectedThreadIdRef.current)
        if (accountIdRef.current !== startAccountId) break
        if (viewRef.current !== 'search' && viewRef.current !== 'drafts') {
          const data = await refreshCurrentList({ silent: true })
          if (data && accountIdRef.current === startAccountId) {
            const present = new Set((Array.isArray(data.threads) ? data.threads : []).map(thread => thread.id))
            setSelectedIdsSafe(selectedIdsRef.current.filter(id => present.has(id)))
          }
        }
        if (result?.aborted || (Number(result?.remaining) || 0) <= 0) break
        if (!settingsRef.current?.aiAutoAnalyze) break
      }
    } catch (error) {
      interrupted = error
    } finally {
      autoPendingRunRef.current = false
      pendingBusyRef.current = false
      setPendingBusy(false)
      if (accountIdRef.current === startAccountId) {
        if (abortedResult || interrupted) {
          if (autoPendingWarnedRef.current !== startAccountId) {
            autoPendingWarnedRef.current = startAccountId
            const remaining = Number(abortedResult?.remaining) || 0
            const reason = abortedResult?.errors?.[0]?.message || interrupted?.message || '请检查 AI 模型设置后重试。'
            showToast(
              analyzedTotal > 0
                ? `AI 自动整理已暂停，已分析 ${analyzedTotal} 封${remaining ? `，剩余 ${remaining} 封可稍后继续` : ''}。${reason}`
                : `AI 自动整理已暂停：${reason}`,
              'warn',
            )
          }
        } else if (failedTotal > 0 && autoPendingWarnedRef.current !== startAccountId) {
          // Keep automatic runs quiet on success; counts and AI cards update in place.
          // Only surface a warning when some threads could not be analyzed.
          autoPendingWarnedRef.current = startAccountId
          showToast(`AI 已整理 ${analyzedTotal} 封邮件，其中 ${failedTotal} 封未能完成分析。`, 'warn')
        }
      }
    }
  }

  async function handleSetBucket(threadId, bucket) {
    try {
      await api.setBucket(threadId, bucket)
      await refreshAfterChange({ threadId, refreshSelected: true })
      const meta = bucket ? bucketMeta(bucket) : null
      showToast(bucket === null ? '已交回 AI 自动分组。' : `已标记为「${meta?.label || bucket}」，AI 会记住你的选择。`, 'ok')
    } catch (error) {
      showToast(`设置分组失败：${error?.message || '请稍后重试。'}`, 'error')
    }
  }

  async function handleSetNeedsReply(threadId, value) {
    try {
      await api.setNeedsReply(threadId, value)
      await refreshAfterChange({ threadId, refreshSelected: true })
      const text = value === null
        ? '已清除手动回复判断。'
        : value === 'yes'
          ? '已标记为「需要我回复」，AI 会记住你的选择。'
          : '已标记为「无需回复」，AI 会记住你的选择。'
      showToast(text, 'ok')
    } catch (error) {
      showToast(`保存回复判断失败：${error?.message || '请稍后重试。'}`, 'error')
    }
  }

  // ---------------------------------------------------------------- compose

  async function handleCompose(kind = 'new', thread = null, options = {}) {
    if (kind === 'new') {
      const openId = ++composeKeyRef.current
      setComposeSafe({ openId, kind: 'new', draft: null, thread: null, autoGenerate: false })
      return
    }
    const accountId = accountIdRef.current
    if (!accountId || !thread?.id) return
    if (options?.aiDraft && !aiRef.current?.available) {
      showToast('还没有可用的 AI 模型。请先到「设置 → AI 与隐私」选择模型，再让 AI 帮你起草回复。', 'warn')
      setSettingsOpenSafe(true)
      return
    }
    let result = null
    if (!options?.aiDraft) {
      // ComposeModal initialises its fields only when it mounts, so the draft
      // for reply/reply-all/forward must be ready before the modal opens.
      try {
        result = await api.composeThread(thread.id, kind)
      } catch (error) {
        if (accountIdRef.current === accountId) {
          showToast(`打开草稿失败：${error?.message || '请稍后重试。'}`, 'error')
        }
        return
      }
      if (accountIdRef.current !== accountId) return
    }
    const openId = ++composeKeyRef.current
    setComposeSafe({
      openId,
      kind,
      draft: result?.draft || null,
      thread: result?.thread || thread,
      autoGenerate: Boolean(options?.aiDraft),
    })
    if (options?.aiDraft) return
    if (result?.reused) showToast('已打开这封邮件未发送的草稿。', 'info')
  }

  function handleComposeClose() {
    setComposeSafe(null)
  }

  async function handleComposeSent(result) {
    setComposeSafe(null)
    await refreshAfterChange({ refreshSelected: true })
    showToast('邮件已发送。', 'ok')
  }

  function handleNotify(message, tone = 'ok') {
    showToast(message, tone)
  }

  // ---------------------------------------------------------------- navigation & selection

  function handleViewChange(nextView) {
    if (!nextView) return
    setMobileNavOpen(false)
    if (nextView === 'search') return
    void loadView(nextView)
  }

  function handleQueryChange(nextQuery) {
    setQuerySafe(String(nextQuery ?? ''))
  }

  function handleToggleSelect(threadId) {
    if (!threadId) return
    const current = selectedIdsRef.current
    const next = current.includes(threadId)
      ? current.filter(id => id !== threadId)
      : [...current, threadId]
    setSelectedIdsSafe(next)
  }

  function handleSelectAll(shouldSelect) {
    if (shouldSelect) {
      const selectable = threadsRef.current.map(thread => thread.id)
      setSelectedIdsSafe(selectable)
    } else {
      setSelectedIdsSafe([])
    }
  }

  function handleOpenDraftFromList(draft) {
    if (!draft) return
    const openId = ++composeKeyRef.current
    setComposeSafe({ openId, kind: draft.kind || 'new', draft, thread: null, autoGenerate: false })
  }

  async function handleDeleteDraft(draft) {
    if (!draft?.id) return
    const confirmDelete = async () => {
      try {
        await api.deleteDraft(draft.id)
        await refreshAfterChange({ refreshSelected: true })
        showToast('草稿已删除。', 'ok')
      } catch (error) {
        showToast(`删除草稿失败：${error?.message || '请稍后重试。'}`, 'error')
      }
    }
    if (draft.isAiDraft || draft.aiGenerated) {
      await confirmDelete()
      return
    }
    setConfirmSafe({
      title: '删除这封草稿？',
      description: '删除后无法恢复。未发送的邮件内容将被丢弃。',
      confirmText: '删除草稿',
      tone: 'danger',
      icon: 'trash',
      run: confirmDelete,
    })
  }

  function handleRetryList() {
    if (viewRef.current === 'search') {
      if (searchStateRef.current) void runFilteredSearch(searchStateRef.current.filters, null, { silent: false })
      else void handleSearchSubmit(queryRef.current)
      return
    }
    void loadView(viewRef.current, { silent: false })
  }

  // ---------------------------------------------------------------- side effects

  useEffect(() => {
    if (phase !== 'ready' || !selectedAccountId) return undefined
    const interval = window.setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return
      if (pollBusyRef.current || switchingRef.current || syncingRef.current) return
      if (composeRef.current || accountModalRef.current || settingsOpenRef.current || confirmRef.current) return
      if (loadingRef.current || loadingMoreRef.current) return
      if (!accountIdRef.current) return
      const pollAccountId = accountIdRef.current
      pollBusyRef.current = true
      try {
        const data = await refreshMeta()
        if (!data || accountIdRef.current !== pollAccountId) return
        const selected = selectedThreadIdRef.current
        if (selected) await refreshThreadDetail(selected)
        const currentView = viewRef.current
        if (currentView !== 'search' && currentView !== 'drafts' && accountIdRef.current === pollAccountId) {
          const requested = Math.max(PAGE_SIZE, threadsRef.current.length)
          const listSeqAtStart = listSeqRef.current
          try {
            const result = await api.threads({ accountId: accountIdRef.current, view: currentView, limit: requested, offset: 0 })
            if (listSeqRef.current === listSeqAtStart && viewRef.current === currentView && accountIdRef.current) {
              const nextThreads = Array.isArray(result?.threads) ? result.threads : []
              setThreadsSafe(nextThreads)
              setTotal(Number(result?.total) || 0)
              setHasMoreSafe(Boolean(result?.hasMore))
              if (result?.counts !== undefined) {
                const nextCounts = result.counts || {}
                countsRef.current = nextCounts
                setCounts(nextCounts)
              }
              const present = new Set(nextThreads.map(thread => thread.id))
              setSelectedIdsSafe(selectedIdsRef.current.filter(id => present.has(id)))
            }
          } catch {
            // A failed background list refresh is intentionally silent.
          }
        }
      } finally {
        pollBusyRef.current = false
      }
    }, META_POLL_MS)
    return () => window.clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, selectedAccountId])

  useEffect(() => {
    if (phase !== 'ready' || !selectedAccountId) return undefined
    if (!settings?.aiAutoAnalyze || !ai?.available || !(Number(ai?.pending) > 0)) return undefined
    const currentAccount = accountsRef.current.find(item => item.id === selectedAccountId)
    if (!currentAccount || currentAccount.isDemo) return undefined
    if (autoPendingRunRef.current || pendingBusyRef.current || syncingRef.current) return undefined
    const timer = window.setTimeout(() => { void processPendingAuto() }, 900)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, selectedAccountId, settings?.aiAutoAnalyze, ai?.available, ai?.pending])

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape' && mobileNavOpen && !composeRef.current && !accountModalRef.current && !settingsOpenRef.current && !confirmRef.current) {
        setMobileNavOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileNavOpen])

  // ---------------------------------------------------------------- derived values

  const account = useMemo(
    () => accounts.find(item => item.id === selectedAccountId) || accounts[0] || null,
    [accounts, selectedAccountId],
  )
  const selectedThread = detail?.thread || null
  const messages = detail?.messages || []
  const isSearching = view === 'search'
  const title = useMemo(() => viewTitle(view, labels, searchState), [view, labels, searchState])
  const showOnboarding = phase === 'ready' && accounts.length === 0
  const searching = isSearching && (searchLoading || Boolean(searchState))

  // ---------------------------------------------------------------- render states

  if (phase === 'loading') {
    return (
      <div className={cx('me-app me-app-state', isMobile && 'is-mobile')}>
        {hostSidebarCollapsed && (
          <HostSidebarToggle onToggle={onToggleHostSidebar} className="me-startup-host-toggle" />
        )}
        <div className="me-startup-card" role="status" aria-live="polite">
          <span className="me-startup-mark"><MailLogo size={42} /></span>
          <h1>正在打开你的邮箱…</h1>
          <p>读取本地邮件索引与 AI 设置</p>
          <span className="me-startup-bar" aria-hidden="true" />
        </div>
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className={cx('me-app me-app-state', isMobile && 'is-mobile')}>
        {hostSidebarCollapsed && (
          <HostSidebarToggle onToggle={onToggleHostSidebar} className="me-startup-host-toggle" />
        )}
        <div className="me-startup-card is-error" role="alert">
          <span className="me-startup-mark"><Icon name="alert" size={24} /></span>
          <h1>暂时打不开邮箱</h1>
          <p>{bootError || '无法连接邮件服务，请确认 DSH 正在运行后重试。'}</p>
          <button type="button" className="me-btn me-btn-primary me-btn-lg" onClick={() => { void initialize() }}>
            <Icon name="refresh" size={16} /> 重试
          </button>
        </div>
      </div>
    )
  }

  if (showOnboarding) {
    return (
      <div className={cx('me-app', isMobile && 'is-mobile')}>
        <Onboarding
          onConnect={() => setAccountModalSafe('add')}
          onAddDemo={() => { void handleOnboardingDemo() }}
          demoBusy={demoBusy}
          onToggleHostSidebar={onToggleHostSidebar}
          hostSidebarCollapsed={hostSidebarCollapsed}
        />
        {accountModal && (
          <AccountModal
            mode="add"
            accounts={accounts}
            selectedAccountId={null}
            onClose={() => setAccountModalSafe(null)}
            onSwitch={id => { void handleSelectAccount(id) }}
            onAdded={handleAccountAdded}
            onRemoved={handleRemoveAccount}
            onAddDemo={() => { void handleOnboardingDemo() }}
          />
        )}
        <Toast toast={toast} onDismiss={dismissToast} />
      </div>
    )
  }

  return (
    <div className={cx('me-app', isMobile && 'is-mobile', isMobile && selectedThreadId && 'is-mobile-reading')}>
        <Sidebar
          accounts={accounts}
          selectedAccountId={selectedAccountId}
          onSelectAccount={id => { void handleSelectAccount(id) }}
          counts={counts}
          view={view}
          onViewChange={handleViewChange}
          labels={labels}
          onCreateLabel={handleLabelCreate}
          onCompose={() => { void handleCompose('new') }}
          onOpenAccounts={() => setAccountModalSafe('manage')}
          onOpenSettings={() => setSettingsOpenSafe(true)}
          onSync={handleSync}
          syncing={syncing}
          onAnalyzePending={() => { void handleAnalyzePending() }}
          pendingBusy={pendingBusy}
          ai={ai}
          activity={activity}
          onUndo={() => { void handleUndo(null) }}
          undoBusy={undoBusy}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
          hostSidebarCollapsed={hostSidebarCollapsed}
          onToggleHostSidebar={onToggleHostSidebar}
        />
        {isMobile && mobileNavOpen && (
          <button
            type="button"
            className="me-sidebar-backdrop"
            aria-label="关闭邮件导航"
            onClick={() => setMobileNavOpen(false)}
          />
        )}
        <div className="me-main">
          <Topbar
            account={account}
            counts={counts}
            view={view}
            title={title}
            query={query}
            onQueryChange={handleQueryChange}
            onSearchSubmit={text => { void handleSearchSubmit(text) }}
            onClearSearch={handleClearSearch}
            searchState={searchState}
            onApplySearchFilters={handleApplySearchFilters}
            onOpenMobileNav={() => setMobileNavOpen(true)}
            onOpenSettings={() => setSettingsOpenSafe(true)}
            onSync={handleSync}
            syncing={syncing}
            ai={ai}
            mobileReading={isMobile && Boolean(selectedThreadId)}
            onBackToList={closeReader}
            searchInputRef={searchInputRef}
            searchLoading={searchLoading}
          />
          <div className="me-workspace">
            <ThreadList
              view={view}
              title={title}
              threads={threads}
              drafts={drafts}
              loading={loading}
              loadingMore={loadingMore}
              error={listError}
              total={total}
              hasMore={hasMore}
              selectedThreadId={selectedThreadId}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelect}
              onSelectAll={handleSelectAll}
              onClearSelection={() => setSelectedIdsSafe([])}
              onOpenThread={id => { void openThread(id) }}
              onOpenDraft={handleOpenDraftFromList}
              onDeleteDraft={handleDeleteDraft}
              onCompose={() => { void handleCompose('new') }}
              onLoadMore={() => { void handleLoadMore() }}
              onRetry={handleRetryList}
              onRowAction={(action, thread) => { void handleThreadAction(action, thread) }}
              onBulk={handleBulk}
              labels={labels}
              ai={ai}
              onOpenSettings={() => setSettingsOpenSafe(true)}
              onSync={handleSync}
              onChangeView={handleViewChange}
              onRemoveChip={handleRemoveChip}
              onClearSearch={handleClearSearch}
              searchState={searchState}
              searchLoading={searchLoading}
              account={account}
              syncing={syncing}
            />
            <Reader
              detail={detail}
              loading={detailLoading}
              error={detailError}
              onRetry={handleRetryDetail}
              onBack={closeReader}
              isMobile={isMobile}
              ai={ai}
              account={account}
              analyzing={Boolean(selectedThreadId) && analyzingId === selectedThreadId}
              onAnalyze={(thread, force) => { void handleAnalyze(thread, force) }}
              onAction={(action, thread, label) => handleThreadAction(action, thread, label)}
              onSetBucket={handleSetBucket}
              onSetNeedsReply={handleSetNeedsReply}
              onLabelCreate={handleLabelCreate}
              onCompose={(kind, thread, options) => { void handleCompose(kind, thread, options) }}
              onOpenSettings={() => setSettingsOpenSafe(true)}
              onNotify={handleNotify}
              counts={counts}
              onChangeView={handleViewChange}
            />
          </div>
        </div>
      {compose && account && (
        <ComposeModal
          key={compose.openId}
          compose={compose}
          account={account}
          ai={ai}
          onClose={handleComposeClose}
          onSent={handleComposeSent}
          onOpenSettings={() => setSettingsOpenSafe(true)}
          onNotify={handleNotify}
        />
      )}

      {accountModal && (
        <AccountModal
          mode={accountModal}
          accounts={accounts}
          selectedAccountId={selectedAccountId}
          onClose={() => setAccountModalSafe(null)}
          onSwitch={id => { void handleSelectAccount(id) }}
          onAdded={handleAccountAdded}
          onRemoved={handleRemoveAccount}
          onAddDemo={() => { void handleOnboardingDemo() }}
        />
      )}

      {settingsOpen && settings && (
        <SettingsModal
          settings={settings}
          ai={ai}
          account={account}
          accounts={accounts}
          onClose={() => setSettingsOpenSafe(false)}
          onSaved={handleSettingsSaved}
          onOpenAccounts={() => {
            setSettingsOpenSafe(false)
            setAccountModalSafe('manage')
          }}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          description={confirm.description}
          confirmText={confirm.confirmText}
          tone={confirm.tone || 'primary'}
          icon={confirm.icon || 'alert'}
          busy={confirmBusy}
          onConfirm={() => { void runConfirm() }}
          onCancel={() => { if (!confirmBusy) setConfirmSafe(null) }}
        />
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  )
}
