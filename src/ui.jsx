import React, { useEffect, useId, useRef } from 'react'
import { Icon } from './icons.jsx'
import { colorFromString, cx, initialChar, themeColor } from './utils.js'

export function Spinner({ size = 16, light = false, className = '' }) {
  return <span className={cx('me-spinner', light && 'is-light', className)} style={{ width: size, height: size }} role="status" aria-label="加载中" />
}

export function Avatar({ name, email, color, size = 36, square = false, className = '' }) {
  const label = name || email || '邮'
  return (
    <span
      className={cx('me-avatar', square && 'is-square', className)}
      style={{ width: size, height: size, background: themeColor(color) || colorFromString(email || name), fontSize: Math.max(11, Math.round(size * 0.4)) }}
      aria-hidden="true"
    >
      {initialChar(label)}
    </span>
  )
}

export function Toggle({ checked, onChange, label, disabled = false, id }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={cx('me-toggle', checked && 'is-on')}
      onClick={() => onChange?.(!checked)}
    >
      <span className="me-toggle-knob" />
    </button>
  )
}

export function Segmented({ value, options, onChange, ariaLabel, className = '' }) {
  return (
    <div className={cx('me-segmented', className)} role="group" aria-label={ariaLabel}>
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          className={cx('me-segment', value === option.value && 'is-active')}
          aria-pressed={value === option.value}
          onClick={() => onChange?.(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function useOutsideClick(ref, handler, active = true) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler
  useEffect(() => {
    if (!active) return undefined
    const onPointer = event => {
      if (ref.current && !ref.current.contains(event.target)) handlerRef.current?.(event)
    }
    const onKey = event => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        handlerRef.current?.(event)
      }
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [active, ref])
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function Modal({ title, subtitle, icon, size = 'md', onClose, children, footer = null, className = '', role = 'dialog', backdropClose = true, eyebrow = null }) {
  const titleId = useId()
  const backdropRef = useRef(null)
  const panelRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const previous = document.activeElement
    const panel = panelRef.current
    if (!panel) return undefined
    const getFocusable = () => Array.from(panel.querySelectorAll(FOCUSABLE)).filter(el => el.offsetParent !== null || el === document.activeElement)
    const first = panel.querySelector('[data-autofocus]') || getFocusable()[0] || panel
    const timer = window.setTimeout(() => {
      if (panel.contains(document.activeElement)) return
      first.focus?.({ preventScroll: true })
    }, 20)
    const onKey = event => {
      const backdrops = Array.from(document.querySelectorAll('.me-modal-backdrop'))
      if (backdrops[backdrops.length - 1] !== backdropRef.current) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const items = getFocusable()
      if (!items.length) {
        event.preventDefault()
        panel.focus()
        return
      }
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      if (!panel.contains(document.activeElement)) {
        event.preventDefault()
        firstItem.focus()
      } else if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault()
        lastItem.focus()
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault()
        firstItem.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKey, true)
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
        window.setTimeout(() => previous.focus({ preventScroll: true }), 0)
      }
    }
  }, [])

  return (
    <div
      className="me-modal-backdrop"
      ref={backdropRef}
      onMouseDown={event => {
        if (event.target === event.currentTarget && backdropClose) closeRef.current?.()
      }}
    >
      <section
        ref={panelRef}
        className={cx('me-modal', `me-modal-${size}`, className)}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="me-modal-head">
          <div className="me-modal-heading">
            {icon && <span className="me-modal-emblem"><Icon name={icon} size={19} /></span>}
            <div>
              {eyebrow && <div className="me-eyebrow">{eyebrow}</div>}
              <h2 id={titleId}>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
          </div>
          <button type="button" className="me-icon-btn me-modal-close" aria-label="关闭" onClick={() => closeRef.current?.()}>
            <Icon name="x" size={18} />
          </button>
        </header>
        <div className="me-modal-body">{children}</div>
        {footer && <footer className="me-modal-foot">{footer}</footer>}
      </section>
    </div>
  )
}

export function ConfirmDialog({ title, description, confirmText = '确定', cancelText = '取消', tone = 'primary', icon = 'alert', busy = false, onConfirm, onCancel }) {
  return (
    <Modal
      title={title}
      subtitle={description}
      icon={icon}
      size="sm"
      role="alertdialog"
      onClose={busy ? () => {} : onCancel}
      backdropClose={!busy}
      footer={(
        <>
          <button type="button" className="me-btn me-btn-quiet" data-autofocus onClick={onCancel} disabled={busy}>{cancelText}</button>
          <button type="button" className={cx('me-btn', tone === 'danger' ? 'me-btn-danger' : 'me-btn-primary')} onClick={onConfirm} disabled={busy}>
            {busy && <Spinner size={14} light={tone !== 'danger'} />}
            {confirmText}
          </button>
        </>
      )}
    >
      {null}
    </Modal>
  )
}

export function Toast({ toast, onDismiss }) {
  if (!toast) return null
  const tone = toast.tone || 'ok'
  const icon = tone === 'error' ? 'alert' : tone === 'warn' ? 'alert' : tone === 'info' ? 'info' : 'check'
  return (
    <div className={cx('me-toast', `me-toast-${tone}`)} role={tone === 'error' ? 'alert' : 'status'} aria-live="polite">
      <span className="me-toast-icon"><Icon name={icon} size={16} /></span>
      <span className="me-toast-text">{toast.message}</span>
      {toast.action && (
        <button type="button" className="me-toast-action" onClick={() => { toast.action.onClick?.(); onDismiss?.() }}>
          {toast.action.label}
        </button>
      )}
      <button type="button" className="me-toast-close" aria-label="关闭提示" onClick={onDismiss}>
        <Icon name="x" size={13} />
      </button>
    </div>
  )
}

export function EmptyState({ icon = 'inbox', title, description, action = null, compact = false }) {
  return (
    <div className={cx('me-empty', compact && 'is-compact')}>
      <span className="me-empty-icon"><Icon name={icon} size={26} /></span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  )
}

export function ErrorState({ message, onRetry, retryLabel = '重试' }) {
  return (
    <div className="me-error-state" role="alert">
      <span className="me-error-state-icon"><Icon name="alert" size={20} /></span>
      <div>
        <strong>出了点问题</strong>
        <p>{message || '请稍后重试。'}</p>
      </div>
      {onRetry && <button type="button" className="me-btn me-btn-quiet me-btn-sm" onClick={onRetry}>{retryLabel}</button>}
    </div>
  )
}

export function SkeletonList({ rows = 6 }) {
  return (
    <div className="me-skeleton-list" aria-label="正在加载邮件" role="status">
      {Array.from({ length: rows }).map((_, index) => (
        <div className="me-skeleton-row" key={index}>
          <span className="me-skeleton me-skeleton-avatar" />
          <div className="me-skeleton-lines">
            <span className="me-skeleton me-skeleton-line" style={{ width: `${34 + (index % 3) * 11}%` }} />
            <span className="me-skeleton me-skeleton-line is-short" style={{ width: `${58 + (index % 2) * 17}%` }} />
            <span className="me-skeleton me-skeleton-line is-faint" style={{ width: `${44 + (index % 3) * 9}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function LinkButton({ children, onClick, icon, className = '', title, disabled = false }) {
  return (
    <button type="button" className={cx('me-link-btn', className)} onClick={onClick} title={title} disabled={disabled}>
      {icon && <Icon name={icon} size={15} />}
      {children}
    </button>
  )
}

// Host-owned navigation escape hatch. Callers render it only while the host
// sidebar is collapsed, so it never duplicates DSH's own top-left control.
export function HostSidebarToggle({ onToggle, className = '' }) {
  if (!onToggle) return null
  return (
    <button
      type="button"
      className={cx('me-icon-btn me-host-sidebar-toggle', className)}
      onClick={onToggle}
      aria-label="展开 DSH 侧边栏"
      title="展开 DSH 侧边栏"
    >
      <Icon name="sidebar" size={17} />
    </button>
  )
}
