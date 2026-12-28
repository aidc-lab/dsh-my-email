import React, { useMemo, useState } from 'react'
import { Icon } from './icons.jsx'
import { Avatar, Modal, Spinner } from './ui.jsx'
import { api } from './api.js'
import { cx, formatRelative, modelLabel, modelValue, parseModelValue, shortProviderLabel } from './utils.js'

const TABS = [
  { id: 'ai', label: 'AI 与隐私', icon: 'sparkles' },
  { id: 'sync', label: '同步与通知', icon: 'refresh' },
  { id: 'account', label: '账户与数据', icon: 'shield' },
]

const SYNC_WINDOW_OPTIONS = [
  { value: 30, label: '最近 30 天' },
  { value: 90, label: '最近 90 天' },
  { value: 180, label: '最近 180 天' },
  { value: 365, label: '最近 1 年' },
  { value: 0, label: '全部邮件' },
]

const AUTO_SYNC_OPTIONS = [
  { value: 0, label: '关闭自动同步' },
  { value: 5, label: '每 5 分钟' },
  { value: 15, label: '每 15 分钟' },
  { value: 30, label: '每 30 分钟' },
  { value: 60, label: '每 1 小时' },
  { value: 120, label: '每 2 小时' },
]

function Switch({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cx('me-switch', checked && 'is-on')}
      onClick={() => { if (!disabled) onChange(!checked) }}
      disabled={disabled}
    >
      <span className="me-switch-thumb" />
    </button>
  )
}

function sourceLabel(source) {
  if (source === 'settings') return '来自此插件的模型设置'
  if (source === 'profile') return '跟随 DSH 当前对话模型'
  if (source === 'fallback') return '自动选择可用模型中的第一个'
  return ''
}

export default function SettingsModal({
  settings,
  ai,
  account,
  accounts = [],
  onClose,
  onSaved,
  onOpenAccounts,
}) {
  const initial = useMemo(() => ({
    autoAnalyze: Boolean(settings?.aiAutoAnalyze),
    modelSelection: settings?.aiProvider && settings?.aiModel ? modelValue(settings.aiProvider, settings.aiModel) : '',
    syncWindowDays: Number.isFinite(Number(settings?.syncWindowDays)) ? Number(settings.syncWindowDays) : 90,
    autoSyncMinutes: Number.isFinite(Number(settings?.autoSyncMinutes)) ? Number(settings.autoSyncMinutes) : 15,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [settings?.aiAutoAnalyze, settings?.aiProvider, settings?.aiModel, settings?.syncWindowDays, settings?.autoSyncMinutes])

  const [tab, setTab] = useState('ai')
  const [autoAnalyze, setAutoAnalyze] = useState(initial.autoAnalyze)
  const [modelSelection, setModelSelection] = useState(initial.modelSelection)
  const [syncWindowDays, setSyncWindowDays] = useState(initial.syncWindowDays)
  const [autoSyncMinutes, setAutoSyncMinutes] = useState(initial.autoSyncMinutes)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const providers = Array.isArray(ai?.providers) ? ai.providers : []
  const available = Boolean(ai?.available)
  const pending = Number(ai?.pending) || 0
  const usage = ai?.usage || {}
  const currentRoute = ai?.route || null
  const selectedParser = parseModelValue(modelSelection)
  const dirty = autoAnalyze !== initial.autoAnalyze
    || modelSelection !== initial.modelSelection
    || syncWindowDays !== initial.syncWindowDays
    || autoSyncMinutes !== initial.autoSyncMinutes

  const syncWindowOptions = SYNC_WINDOW_OPTIONS.some(item => item.value === syncWindowDays)
    ? SYNC_WINDOW_OPTIONS
    : [...SYNC_WINDOW_OPTIONS, { value: syncWindowDays, label: `当前设置：${syncWindowDays === 0 ? '全部邮件' : `最近 ${syncWindowDays} 天`}` }].sort((a, b) => (a.value === 0 ? 99999 : a.value) - (b.value === 0 ? 99999 : b.value))

  const autoSyncOptions = AUTO_SYNC_OPTIONS.some(item => item.value === autoSyncMinutes)
    ? AUTO_SYNC_OPTIONS
    : [...AUTO_SYNC_OPTIONS, { value: autoSyncMinutes, label: `当前设置：每 ${autoSyncMinutes} 分钟` }]

  async function save() {
    if (saving || !dirty) return
    setError('')
    setSaving(true)
    try {
      const parsed = parseModelValue(modelSelection)
      const payload = {
        aiAutoAnalyze: autoAnalyze,
        aiProvider: parsed.provider,
        aiModel: parsed.model,
        syncWindowDays: Number(syncWindowDays),
        autoSyncMinutes: Number(autoSyncMinutes),
      }
      const result = await api.updateSettings(payload)
      setSaving(false)
      await onSaved?.(result?.settings || payload, result?.ai || ai)
    } catch (saveError) {
      setSaving(false)
      setError(saveError?.message || '保存设置失败，请稍后重试。')
    }
  }

  const close = saving ? () => {} : onClose

  return (
    <Modal
      title="设置"
      subtitle="自定义 AI 整理、同步节奏与本地数据偏好"
      icon="settings"
      size="lg"
      eyebrow="我的邮件"
      className="me-settings-modal"
      onClose={close}
      backdropClose={!saving}
      footer={(
        <>
          <span className="me-settings-foot-note">
            {dirty ? '有尚未保存的更改' : '所有更改已保存'}
          </span>
          <div className="me-modal-foot-spacer" />
          <button type="button" className="me-btn me-btn-quiet" onClick={close} disabled={saving}>取消</button>
          <button type="button" className="me-btn me-btn-primary" onClick={save} disabled={saving || !dirty}>
            {saving ? <><Spinner size={14} light /> 正在保存…</> : <><Icon name="check" size={15} /> 保存设置</>}
          </button>
        </>
      )}
    >
      <div className="me-settings">
        <div className="me-settings-tabs" role="tablist" aria-label="设置分区">
          {TABS.map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={cx('me-settings-tab', tab === item.id && 'is-active')}
              onClick={() => { setTab(item.id); setError('') }}
            >
              <Icon name={item.icon} size={16} />
              <span>{item.label}</span>
              {item.id === 'ai' && pending > 0 && <span className="me-settings-tab-badge">{pending}</span>}
            </button>
          ))}
        </div>

        {error && (
          <div className="me-form-alert is-error" role="alert">
            <Icon name="alert" size={16} />
            <span>{error}</span>
          </div>
        )}

        {tab === 'ai' && (
          <div className="me-settings-panel" role="tabpanel">
            <section className="me-settings-section">
              <div className="me-settings-section-head">
                <div>
                  <h3>智能整理</h3>
                  <p>自动分析新邮件的意图、优先级与待办，并把需要你处理的邮件放进「AI 待办」。</p>
                </div>
                <Switch checked={autoAnalyze} onChange={value => { setAutoAnalyze(value); setError('') }} label="自动整理新邮件" />
              </div>
              <div className="me-settings-option-row">
                <span>自动整理新邮件</span>
                <div className="me-settings-option-state">
                  <strong>{autoAnalyze ? '开启' : '关闭'}</strong>
                  {pending > 0 && <span className="me-settings-pending"><Icon name="clock" size={13} /> 还有 {pending} 封等待分析</span>}
                </div>
              </div>
              <p className="me-settings-hint">
                {autoAnalyze
                  ? '同步或导入新邮件后，会在后台自动分析（每次最多处理 20 封），分析期间不会阻塞你阅读邮件。'
                  : '关闭时，新邮件只做本地基础整理（重要邮件的规则判断），你可以随时在邮件阅读区手动点击「AI 摘要」。'}
                {autoAnalyze && pending > 0 ? ' 队列中已有待分析邮件，返回邮件页即可继续自动处理。' : ''}
              </p>
            </section>

            <section className="me-settings-section">
              <div className="me-settings-section-head">
                <div>
                  <h3>AI 模型</h3>
                  <p>用于生成单行摘要、分类、待办提取、起草回复与自然语言搜索。</p>
                </div>
              </div>
              <label className="me-field me-settings-model-field">
                <span>整理与草稿模型</span>
                <select
                  className="me-select"
                  value={modelSelection}
                  onChange={event => { setModelSelection(event.target.value); setError('') }}
                  aria-label="选择 AI 模型"
                >
                  <option value="">跟随 DSH 当前默认模型</option>
                  {providers.map(provider => (
                    <optgroup key={provider.id} label={provider.name || provider.id}>
                      {provider.models?.length ? provider.models.map(model => (
                        <option key={model.id} value={modelValue(provider.id, model.id)}>
                          {model.name || model.id}
                        </option>
                      )) : (
                        <option value={modelValue(provider.id, '')} disabled>（该服务商没有可用模型）</option>
                      )}
                    </optgroup>
                  ))}
                </select>
              </label>
              <div className={cx('me-settings-route', !available && 'is-warning')}>
                <span className="me-settings-route-icon"><Icon name={available ? 'sparkles' : 'alert'} size={16} /></span>
                <div>
                  {available ? (
                    <>
                      <strong>{selectedParser.provider ? (modelLabel(selectedParser) || selectedParser.model) : '跟随 DSH 默认模型'}</strong>
                      <p>
                        {selectedParser.provider
                          ? '保存后，AI 功能会优先使用你选择的模型；模型不可用时会回退到当前默认模型。'
                          : 'AI 功能会跟随 DSH 当前对话所选模型；若未选择则自动使用第一个可用模型。'}
                        {currentRoute && (
                          <span className="me-settings-route-now">当前生效：{modelLabel(currentRoute)}（{sourceLabel(currentRoute.source)}）</span>
                        )}
                      </p>
                    </>
                  ) : (
                    <>
                      <strong>DSH 中还没有可用的 AI 模型</strong>
                      <p>请先在 DSH 的模型设置中添加服务商；完成前仍可阅读、搜索和手动整理邮件，AI 功能会提示不可用。</p>
                    </>
                  )}
                </div>
              </div>
              <div className="me-settings-usage">
                <div><span>今日调用</span><strong>{Number(usage.today) || 0} 次</strong></div>
                <div><span>失败</span><strong>{Number(usage.todayFailed) || 0} 次</strong></div>
                <div><span>待分析</span><strong>{pending} 封</strong></div>
              </div>
              {usage.lastError?.message && (
                <p className="me-settings-last-error"><Icon name="alert" size={13} /> 上次错误：{usage.lastError.message}</p>
              )}
            </section>

            <section className="me-settings-section me-settings-privacy">
              <h3>数据与隐私</h3>
              <ul>
                <li><Icon name="check" size={14} /><span>邮件只作为 AI 分析的输入发送给你选择的模型服务商，不发送到插件自己的服务器。</span></li>
                <li><Icon name="check" size={14} /><span>AI 可以给出分类、摘要与待办建议；<strong>发送邮件、移入废件箱等外部动作始终需要你确认</strong>，不会自动执行。</span></li>
                <li><Icon name="check" size={14} /><span>没有可用模型时，分类与待办会退回本地规则，邮件仍可正常使用。</span></li>
              </ul>
            </section>
          </div>
        )}

        {tab === 'sync' && (
          <div className="me-settings-panel" role="tabpanel">
            <section className="me-settings-section">
              <div className="me-settings-section-head">
                <div>
                  <h3>当前邮箱</h3>
                  <p>同步设置会应用到所有已连接的真实邮箱。</p>
                </div>
                {account && (
                  <span className="me-settings-account-pill">
                    <Avatar name={account.name || account.email} email={account.email} color={account.color} size={24} />
                    <span>{account.email}</span>
                    {account.isDemo && <span className="me-tag me-tag-soft">演示</span>}
                  </span>
                )}
              </div>
              <div className="me-settings-sync-status">
                <div>
                  <span>最近同步</span>
                  <strong>{account?.isDemo ? '演示邮箱无需同步' : account?.lastSyncAt ? formatRelative(account.lastSyncAt) : '尚未同步'}</strong>
                </div>
                <div>
                  <span>服务商</span>
                  <strong>{account?.isDemo ? '本地示例数据' : shortProviderLabel(account?.provider)}</strong>
                </div>
                <div>
                  <span>同步状态</span>
                  <strong className={account?.syncError ? 'is-error' : ''}>{account?.syncError ? '上次同步失败' : account?.syncing ? '正在同步' : '正常'}</strong>
                </div>
              </div>
              {account?.syncError && (
                <p className="me-settings-last-error"><Icon name="alert" size={13} /> {account.syncError}</p>
              )}
            </section>

            <section className="me-settings-section">
              <h3>同步范围</h3>
              <label className="me-field me-settings-model-field">
                <span>首次同步及之后的邮件窗口</span>
                <select className="me-select" value={syncWindowDays} onChange={event => setSyncWindowDays(Number(event.target.value))} aria-label="同步邮件范围">
                  {syncWindowOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              <p className="me-settings-hint">
                IMAP 会按此范围拉取收件箱与已发送邮件；修改后从下一次同步开始生效。范围越大，首次同步耗时越久、本地占用越多；已缓存的旧邮件不会被自动删除。
              </p>
            </section>

            <section className="me-settings-section">
              <div className="me-settings-section-head">
                <div>
                  <h3>自动同步</h3>
                  <p>DSH 打开期间定时检查新邮件。</p>
                </div>
              </div>
              <label className="me-field me-settings-model-field">
                <span>同步间隔</span>
                <select className="me-select" value={autoSyncMinutes} onChange={event => setAutoSyncMinutes(Number(event.target.value))} aria-label="自动同步间隔">
                  {autoSyncOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              <p className="me-settings-hint">
                {Number(autoSyncMinutes) > 0 ? `开启后，插件会在 DSH 打开期间大约每 ${autoSyncMinutes} 分钟检查一次新邮件（只在有真实邮箱时生效）。` : '自动同步已关闭，你仍可随时点击右上角的同步按钮手动检查新邮件。'}
                新邮件不会自动发送、删除或归档；打开邮件时的已读状态会同步到邮箱服务器。
              </p>
            </section>
          </div>
        )}

        {tab === 'account' && (
          <div className="me-settings-panel" role="tabpanel">
            <section className="me-settings-section">
              <div className="me-settings-section-head">
                <div>
                  <h3>已连接的邮箱</h3>
                  <p>管理登录授权、切换账户，或添加新的邮箱。</p>
                </div>
                <button
                  type="button"
                  className="me-btn me-btn-sm"
                  onClick={() => { onOpenAccounts?.('manage') }}
                  disabled={saving}
                >
                  <Icon name="settings" size={14} /> 管理邮箱账户
                </button>
              </div>
              {accounts.length === 0 ? (
                <div className="me-settings-empty">还没有连接邮箱。前往「邮箱账户」添加。</div>
              ) : (
                <div className="me-settings-account-list">
                  {accounts.map(item => (
                    <div key={item.id} className="me-settings-account-row">
                      <Avatar name={item.name || item.email} email={item.email} color={item.color} size={32} />
                      <div>
                        <strong>{item.name || shortProviderLabel(item.provider)}</strong>
                        <span>{item.email}{item.isDemo ? ' · 演示数据' : ''}</span>
                      </div>
                      {item.id === account?.id && <span className="me-tag me-tag-accent">当前使用</span>}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="me-settings-section">
              <h3>本地数据与安全</h3>
              <ul className="me-settings-info-list">
                <li><Icon name="shield" size={15} /><div><strong>邮件与索引保存在本机</strong><p>没有插件自己的云端账户或中转服务。移除邮箱账户会清除本地缓存、草稿和对应的登录授权；服务器上的邮件不受影响。</p></div></li>
                <li><Icon name="lock" size={15} /><div><strong>授权码保存在 DSH 凭证存储</strong><p>邮箱密码或应用专用授权码不会出现在 API 响应、界面文字或日志中。你可以在「邮箱账户」中随时移除。</p></div></li>
                <li><Icon name="info" size={15} /><div><strong>当前版本说明</strong><p>支持 IMAP / SMTP 与授权码登录，暂不支持 OAuth、邮件附件上传、稍后处理（Snooze）或周期性规则。演示邮箱只用于体验界面与 AI 流程。</p></div></li>
              </ul>
            </section>

            <p className="me-settings-version">dsh-my-email · 我的邮件 · 0.1.0</p>
          </div>
        )}
      </div>
    </Modal>
  )
}
