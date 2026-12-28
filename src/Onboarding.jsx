import React from 'react'
import { Icon } from './icons.jsx'
import { HostSidebarToggle, Spinner } from './ui.jsx'

const PREVIEW_THREADS = [
  { sender: '林知夏', subject: 'Q3 预算修订：周五前确认', snippet: '预算表里市场费用需要再压缩 8%，附件是修订版…', time: '09:41', color: '#a85f52', tag: '需回复', tone: 'action', unread: true },
  { sender: '周予安', subject: '关于合同条款的两点疑问', snippet: '第 4.2 条的付款节点和我们的排期有些冲突，想听听你的意见。', time: '09:18', color: '#55799c', tag: '待回复', tone: 'action', unread: true },
  { sender: 'GitHub', subject: '[dsh] Build failed on main', snippet: 'Run #4821 failed in the test stage. View logs on GitHub.', time: '昨天', color: '#4d8069', tag: '通知', tone: 'info', unread: false },
  { sender: '豆瓣电影', subject: '你标记的《沙丘 2》本周末重映', snippet: '周六下午还有少量余票，购票入口已更新。', time: '昨天', color: '#9a6a34', tag: '订阅', tone: 'info', unread: false },
]

export default function Onboarding({
  onConnect,
  onAddDemo,
  demoBusy = false,
  onToggleHostSidebar = null,
  hostSidebarCollapsed = false,
}) {
  return (
    <div className="me-onboarding">
      <div className="me-onboarding-top">
        <div className="me-brand">
          {hostSidebarCollapsed && (
            <HostSidebarToggle onToggle={onToggleHostSidebar} />
          )}
          <span className="me-brand-mark"><Icon name="mail" size={20} /></span>
          <span className="me-brand-name">我的邮件</span>
          <span className="me-brand-sep">/</span>
          <span className="me-brand-en">dsh-my-email</span>
        </div>
        <span className="me-onboarding-badge"><Icon name="sparkles" size={13} /> AI 邮箱工作台</span>
      </div>

      <div className="me-onboarding-main">
        <section className="me-onboarding-copy">
          <span className="me-eyebrow">PERSONAL MAIL · 在你的 DSH 里</span>
          <h1>你的收件箱，<br />值得更清爽。</h1>
          <p className="me-onboarding-lead">
            把分散的邮件放进一个安静、由 AI 帮你先读一遍的工作台：
            重要的事被看见，重复的事少花时间，回信不必从空白开始。
          </p>

          <div className="me-onboarding-points">
            <div className="me-onboarding-point">
              <span className="me-onboarding-point-icon"><Icon name="sparkles" size={17} /></span>
              <div>
                <strong>AI 先替你读一遍</strong>
                <p>每封来信提炼一句话摘要、待办事项与回复建议，重要邮件优先浮上来。</p>
              </div>
            </div>
            <div className="me-onboarding-point">
              <span className="me-onboarding-point-icon"><Icon name="focus" size={17} /></span>
              <div>
                <strong>只留下需要你的事</strong>
                <p>「AI 待办」聚合需要回复和要处理的邮件；账单、订阅与通知安静地待在收件箱。</p>
              </div>
            </div>
            <div className="me-onboarding-point">
              <span className="me-onboarding-point-icon"><Icon name="reply" size={17} /></span>
              <div>
                <strong>从「回复建议」到「发出去」</strong>
                <p>基于整段对话起草回复，你可以自由修改、保存草稿，确认后再发送。</p>
              </div>
            </div>
          </div>

          <div className="me-onboarding-actions">
            <button type="button" className="me-btn me-btn-primary me-btn-lg" onClick={onConnect}>
              <Icon name="mail" size={17} /> 连接我的邮箱
            </button>
            <button type="button" className="me-btn me-btn-lg" onClick={onAddDemo} disabled={demoBusy}>
              {demoBusy ? <Spinner size={15} /> : <Icon name="sparkles" size={16} />}
              {demoBusy ? '正在准备演示邮箱…' : '先体验演示邮箱'}
            </button>
          </div>
          <p className="me-onboarding-privacy">
            <Icon name="lock" size={13} /> 使用 IMAP / SMTP 连接你自己的邮箱，授权码仅保存在本机 DSH 凭证库；无需注册额外账号。演示邮箱只使用本地示例数据。
          </p>
        </section>

        <section className="me-onboarding-preview" aria-label="邮件工作台预览">
          <div className="me-onboarding-preview-card">
            <div className="me-onboarding-preview-head">
              <div>
                <span className="me-onboarding-preview-kicker">收件箱 · 今天</span>
                <strong>早上好，有 2 件事值得先看</strong>
              </div>
              <span className="me-onboarding-preview-ai"><Icon name="sparkles" size={13} /> AI 已整理</span>
            </div>
            <div className="me-onboarding-preview-focus">
              <div className="me-onboarding-preview-focus-title">
                <span><Icon name="focus" size={14} /> 今日聚焦</span>
                <em>2 封需要回复</em>
              </div>
              {PREVIEW_THREADS.slice(0, 2).map(item => (
                <div className="me-onboarding-preview-thread is-focus" key={item.subject}>
                  <span className="me-preview-avatar" style={{ background: item.color }}>{item.sender.slice(0, 1)}</span>
                  <div className="me-preview-thread-main">
                    <div className="me-preview-thread-line">
                      <strong>{item.sender}</strong>
                      <span>{item.time}</span>
                    </div>
                    <div className="me-preview-thread-subject">{item.subject}</div>
                    <p>{item.snippet}</p>
                    <div className="me-preview-tags">
                      <span className={`me-preview-tag is-${item.tone}`}><Icon name="reply" size={11} /> {item.tag}</span>
                      <span className="me-preview-tag is-soft"><Icon name="clock" size={11} /> 今天</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="me-onboarding-preview-lower">
              <div>
                {PREVIEW_THREADS.slice(2).map(item => (
                  <div className="me-onboarding-preview-row" key={item.subject}>
                    <span className="me-preview-avatar is-small" style={{ background: item.color }}>{item.sender.slice(0, 1)}</span>
                    <div>
                      <div className="me-preview-thread-line"><strong>{item.sender}</strong><span>{item.time}</span></div>
                      <div className="me-preview-thread-subject">{item.subject}</div>
                    </div>
                    <span className="me-preview-tag is-muted">{item.tag}</span>
                  </div>
                ))}
              </div>
              <div className="me-onboarding-preview-summary">
                <div className="me-onboarding-preview-summary-title"><span className="me-spark"><Icon name="sparkles" size={13} /></span> AI 一句话</div>
                <p>预算修订需要你在周五前确认；合同条款的疑问来自昨晚的来信，建议今天优先回复。</p>
                <div className="me-onboarding-preview-summary-actions">
                  <span className="me-preview-chip"><Icon name="reply" size={11} /> 起草回复</span>
                  <span className="me-preview-chip"><Icon name="check" size={11} /> 标记完成</span>
                </div>
              </div>
            </div>
          </div>
          <div className="me-onboarding-preview-glow" aria-hidden="true" />
        </section>
      </div>

      <div className="me-onboarding-foot">
        <span><Icon name="shield" size={14} /> 邮件与摘要均保存在本机，发送前由你确认</span>
        <span>dsh-my-email · 0.1.0</span>
      </div>
    </div>
  )
}
