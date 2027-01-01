// A role switch loads a new document, including its requests and client-side caches.
export const isContributor = new URLSearchParams(globalThis.location?.search).get('role') === 'ic'
export const personalEndpoint = '/api/v1/workspaces/' + (isContributor ? 'ic' : 'personal')
const personalWorkspace = isContributor ? '/?role=ic#/' : '/#/'
export const personalIntegrations = personalWorkspace + 'integrations'
export const personalKnowledgeReview = personalWorkspace + 'knowledge?view=review'
