import { z } from 'zod'

export const providers = ['GitHub', 'GitLab', 'Slack'] as const
export const connections = {
  GitHub: {
    destination: 'Organization/team slug',
    example: 'acme/platform',
    identity: 'GitHub username',
    levels: ['Member'],
    target: /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9][A-Za-z0-9_-]*$/,
    account: /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/,
  },
  GitLab: {
    destination: 'GitLab.com project ID',
    example: '12345',
    identity: 'GitLab.com user ID',
    levels: ['Guest', 'Reporter', 'Developer'],
    target: /^[1-9][0-9]{0,14}$/,
    account: /^[1-9][0-9]{0,14}$/,
  },
  Slack: {
    destination: 'Channel ID',
    example: 'C0123456789',
    identity: 'Slack member ID',
    levels: ['Member'],
    target: /^[CG][A-Z0-9]{7,19}$/,
    account: /^[UW][A-Z0-9]{7,19}$/,
  },
}
export const bindingSchema = z
  .strictObject({ provider: z.enum(providers), target: z.string().max(160), account: z.string().max(80) })
  .refine((b) => {
    const c = connections[b.provider]
    return c.target.test(b.target) && (!b.account || c.account.test(b.account))
  })
export type Binding = z.infer<typeof bindingSchema>
