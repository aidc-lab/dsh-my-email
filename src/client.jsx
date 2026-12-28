import React from 'react'
import App from './App.jsx'
import { Icon } from './icons.jsx'
import { HostSidebarToggle } from './ui.jsx'
import { useHostSidebarCollapsed } from './host.js'
import styles from './styles.css'

const PANEL_ID = 'dsh-my-email'

class PanelErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    // Keep one broken surface from blanking the whole DSH window. Details go
    // to the devtools console only; UI copy stays calm and user-facing.
    console.error('[dsh-my-email] panel render failed', error, info?.componentStack || '')
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="me-app me-app-state">
        {this.props.hostSidebarCollapsed && (
          <HostSidebarToggle onToggle={this.props.onToggleHostSidebar} className="me-startup-host-toggle" />
        )}
        <div className="me-startup-card is-error" role="alert">
          <span className="me-startup-mark"><Icon name="alert" size={22} /></span>
          <h1>邮件页面遇到了一点问题</h1>
          <p>已经发送的操作不受影响。可以重新加载这个面板；如果问题持续，请查看 DSH 日志。</p>
          <button type="button" className="me-btn me-btn-primary" onClick={() => this.setState({ error: null })}>
            <Icon name="refresh" size={14} />
            重新加载
          </button>
        </div>
      </div>
    )
  }
}

function PanelIcon({ size = 20, active = false }) {
  return (
    <span
      className={`me-panel-icon${active ? ' is-active' : ''}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: active ? 'var(--dsw-alias-brand-primary, currentColor)' : 'currentColor',
      }}
    >
      <Icon name="mail" size={size} strokeWidth={active ? 1.9 : 1.65} />
    </span>
  )
}

function MainPanel({ onToggleHostSidebar }) {
  const hostSidebarCollapsed = useHostSidebarCollapsed()
  return (
    <PanelErrorBoundary onToggleHostSidebar={onToggleHostSidebar} hostSidebarCollapsed={hostSidebarCollapsed}>
      <App onToggleHostSidebar={onToggleHostSidebar} />
    </PanelErrorBoundary>
  )
}

export const inject = ['slots', 'layout']

export function apply(ctx) {
  // Let the mail page always bring the host sidebar back, even after the user
  // collapses it from DSH's own top-left control. The layout service owns the
  // desktop width and the narrow-screen drawer; our UI only asks it to toggle.
  const HostMainPanel = () => (
    <MainPanel
      onToggleHostSidebar={() => {
        if (typeof ctx.layout?.toggleSidebar === 'function') ctx.layout.toggleSidebar()
      }}
    />
  )

  ctx.effect(() => {
    const style = document.createElement('style')
    style.id = 'dsh-my-email-style'
    style.textContent = styles
    document.head.appendChild(style)

    const disposers = []
    const keep = (disposer) => {
      if (typeof disposer === 'function') disposers.push(disposer)
    }

    keep(ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: PANEL_ID,
      order: 30,
      label: '我的邮件',
    }, PanelIcon)))

    keep(ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: PANEL_ID,
    }, HostMainPanel)))

    return () => {
      for (let index = disposers.length - 1; index >= 0; index -= 1) {
        try {
          disposers[index]()
        } catch {
          // One failing disposer must not prevent the other slot/style from
          // unloading when the plugin is disabled or hot-reloaded.
        }
      }
      if (style.parentNode) style.parentNode.removeChild(style)
    }
  }, 'dsh-my-email: sidebar entry and mail panel')
}

export default { inject, apply }
