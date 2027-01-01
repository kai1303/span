import airtable from '@iconify-icons/simple-icons/airtable'
import asana from '@iconify-icons/simple-icons/asana'
import atlassian from '@iconify-icons/simple-icons/atlassian'
import box from '@iconify-icons/simple-icons/box'
import calendly from '@iconify-icons/simple-icons/calendly'
import canva from '@iconify-icons/simple-icons/canva'
import clickup from '@iconify-icons/simple-icons/clickup'
import discord from '@iconify-icons/simple-icons/discord'
import figma from '@iconify-icons/simple-icons/figma'
import github from '@iconify-icons/simple-icons/github'
import gitlab from '@iconify-icons/simple-icons/gitlab'
import gmail from '@iconify-icons/simple-icons/gmail'
import googlecalendar from '@iconify-icons/simple-icons/googlecalendar'
import googledocs from '@iconify-icons/simple-icons/googledocs'
import googledrive from '@iconify-icons/simple-icons/googledrive'
import googlemeet from '@iconify-icons/simple-icons/googlemeet'
import googlesheets from '@iconify-icons/simple-icons/googlesheets'
import grafana from '@iconify-icons/simple-icons/grafana'
import hubspot from '@iconify-icons/simple-icons/hubspot'
import intercom from '@iconify-icons/simple-icons/intercom'
import linear from '@iconify-icons/simple-icons/linear'
import meta from '@iconify-icons/simple-icons/meta'
import miro from '@iconify-icons/simple-icons/miro'
import monday from '@iconify-icons/logos/monday-icon'
import notion from '@iconify-icons/simple-icons/notion'
import pagerduty from '@iconify-icons/simple-icons/pagerduty'
import salesforce from '@iconify-icons/simple-icons/salesforce'
import slack from '@iconify-icons/simple-icons/slack'
import stripe from '@iconify-icons/simple-icons/stripe'
import teams from '@iconify-icons/simple-icons/microsoftteams'
import todoist from '@iconify-icons/simple-icons/todoist'
import trello from '@iconify-icons/simple-icons/trello'
import zoom from '@iconify-icons/simple-icons/zoom'
import { logo } from '../logoData.ts'
import type { AgentTool } from './response.ts'

// Provider names and hosts select a bundled mask. No tool input becomes an image URL.
const providers = new Map<string, { id: string; mask: string }>()
function register(id: string, source: Parameters<typeof logo>[0] | string, ...aliases: string[]) {
  const mark = { id, mask: typeof source === 'string' ? source : logo(source) }
  for (const name of [id, ...aliases]) providers.set(name, mark)
}
register('span', '/span-64.png?mono')
register('github', github, 'api.githubcopilot.com', 'github.com', 'api.github.com')
register('gitlab', gitlab, 'gitlab.com')
register('linear', linear, 'mcp.linear.app', 'linear.app')
register('atlassian', atlassian, 'mcp.atlassian.com', 'jira', 'confluence')
register('googlecalendar', googlecalendar, 'calendarmcp.googleapis.com', 'calendar.google.com')
register('gmail', gmail, 'gmailmcp.googleapis.com', 'mail.google.com')
register('googledrive', googledrive, 'drivemcp.googleapis.com', 'drive.google.com')
register('googledocs', googledocs, 'docsmcp.googleapis.com', 'docs.google.com')
register('googlesheets', googlesheets, 'sheetsmcp.googleapis.com', 'sheets.google.com')
register('googlemeet', googlemeet, 'meet.google.com')
register('airtable', airtable, 'mcp.airtable.com')
register('asana', asana, 'mcp.asana.com')
register('box', box, 'mcp.box.com')
register('calendly', calendly, 'mcp.calendly.com')
register('clickup', clickup, 'mcp.clickup.com')
register('hubspot', hubspot, 'mcp.hubspot.com')
register('intercom', intercom, 'mcp.intercom.com')
register('metaads', meta, 'mcp.facebook.com', 'meta')
register('miro', miro, 'mcp.miro.com')
register('notion', notion, 'mcp.notion.com', 'notion.so')
register('stripe', stripe, 'mcp.stripe.com')
register('todoist', todoist, 'ai.todoist.net')
register('trello', trello, 'mcp.trello.com')
register('zoom', zoom, 'mcp.zoom.us')
register('discord', discord, 'docs.discord.com', 'discorddocs')
register('slack', slack, 'mcp.slack.com', 'slack.com')
register('canva', canva, 'api.canva.com')
register('monday', monday, 'mcp.monday.com')
register('freshbooks', '/mcp-freshbooks.svg', 'mcp.freshbooks.com')
register('salesforce', salesforce, 'api.salesforce.com')
register('teams', teams, 'workiq.svc.cloud.microsoft', 'microsoft365', 'microsoftteams')
register('figma', figma, 'mcp.figma.com')
register('grafana', grafana, 'spacegrafana')
register('pagerduty', pagerduty, 'mcp.pagerduty.com')

const discovery = new Set(['search_tools', 'call_tool', 'call_personal_tool', 'call_workspace_tool'])

export function toolProvider({ name, mcp_logo_host: host }: Pick<AgentTool, 'name' | 'mcp_logo_host'>) {
  // Saved Factory turns retain names but omit provider metadata.
  const server = /^mcp__(.+?)__/.exec(name)?.[1] ?? /^([\w-]+)\.[\w-]/.exec(name)?.[1]
  const local = /^(span|factory)_/.test(name)
  const value = (host || server || (local ? 'span' : '')).toLowerCase()
  if (!value && !name.startsWith('mcp__') && !discovery.has(name)) return
  const key = value.includes('.') ? value : value.replace(/[-_]/g, '')
  return providers.get(key) ?? { id: 'unknown', mask: '' }
}
