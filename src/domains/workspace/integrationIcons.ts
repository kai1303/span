import gitlab from '@iconify-icons/logos/gitlab-icon'
import confluence from '@iconify-icons/logos/confluence'
import gmail from '@iconify-icons/logos/google-gmail-2020'
import googlecalendar from '@iconify-icons/logos/google-calendar-2020'
import github from '@iconify-icons/logos/github-icon'
import linear from '@iconify-icons/logos/linear-icon'
import slack from '@iconify-icons/logos/slack-icon'
import jira from '@iconify-icons/logos/jira'
import googlemeet from '@iconify-icons/logos/google-meet-2020'
import googledrive from '@iconify-icons/logos/google-drive-2020'
import notion from '@iconify-icons/logos/notion-icon'
import grafana from '@iconify-icons/logos/grafana'
import pagerduty from '@iconify-icons/logos/pagerduty-icon'

// Keep each logo's gradient IDs isolated. Nothing is fetched from an icon CDN.
function logo({ width, height, body }: typeof github) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>`
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}
export const integrationIcons = {
  googlecalendar: logo(googlecalendar),
  gmail: logo(gmail),
  gitlab: logo(gitlab),
  confluence: logo(confluence),
  github: logo(github),
  linear: logo(linear),
  slack: logo(slack),
  jira: logo(jira),
  googlemeet: logo(googlemeet),
  googledrive: logo(googledrive),
  notion: logo(notion),
  grafana: logo(grafana),
  pagerduty: logo(pagerduty),
}
