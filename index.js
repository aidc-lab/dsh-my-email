import { createHandler } from './lib/http.js'
import { registerMailTools, registerToolApproval } from './lib/tools.js'
import { MailService } from './lib/service.js'

/** Host services required by the plugin: HTTP route, agent tools and secret storage. */
export const inject = ['webServer', 'tools', 'credentials']

/**
 * Mount the "我的邮件" workbench:
 * - named HTTP route under /dsh-my-email/api for the client page
 * - six agent tools backed by the same MailService as the UI
 * - an approval gate for any state-changing mail action
 */
export function apply(ctx, config) {
  const service = new MailService(ctx, config || {})

  ctx.effect(() => {
    service.start()
    return () => service.close()
  }, 'dsh-my-email lifecycle')

  registerToolApproval(ctx)
  registerMailTools(ctx, service)

  const { handler, apiPrefix } = createHandler(service)
  ctx.effect(() => {
    const dispose = ctx.webServer.register({
      kind: 'prefix',
      path: apiPrefix,
      auth: 'required',
      handler: (req, res) => {
        void handler(req, res)
      },
    })
    return () => dispose()
  }, 'dsh-my-email HTTP routes')
}

export default { inject, apply }
