/**
 * Reading's server side, for a host app: set the host, load the page, and put
 * things on the list on behalf of other apps. The HTTP API is in 'reading/api'.
 */
export { setReadingHost, readingHost, type HostProject, type ReadingHost, type ReadingDb } from './host'
export { readingPageData } from './api'
export { addDocument, listDocuments, unreadCount, type DocumentSummary, type DocumentView, type NewDocument, type Kind, type Source } from './lib/store'
