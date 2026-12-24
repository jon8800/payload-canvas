// Admin server components (import map paths):
//   'payload-canvas/rsc#BuilderView'     — the full-screen builder, a root admin view
//   'payload-canvas/rsc#BuilderRedirect' — the document's `/builder` path, redirects to it
//   'payload-canvas/rsc#LayoutDiff'      — the layout field in Versions > compare, in plain words
//   'payload-canvas/rsc#NoDiff'          — no row in Versions > compare (the generated CSS)
//   'payload-canvas/rsc#SubmissionView'        — a form submission: answers with the form's labels, files, reply link; marks it read
//   'payload-canvas/rsc#SubmissionSummaryCell' — the submissions list's Message column
//   'payload-canvas/rsc#SubmissionReadCell'    — the submissions list's "New" badge / opened date
//   'payload-canvas/rsc#SubmissionDeliveries'     — where a submission was sent, with "Send again"
//   'payload-canvas/rsc#SubmissionDeliveriesCell' — the submissions list's "Sent to" column
//   'payload-canvas/rsc#AbTestNameCell', '#AbTestPageCell', '#AbTestLeaderCell' — the list of A/B tests
//   'payload-canvas/rsc#AbTestResultsView' — the numbers on a test's own page
export { BuilderView } from './server/BuilderView'
export { BuilderRedirect } from './server/BuilderRedirect'
export { LayoutDiff } from './diff/LayoutDiff'
export { NoDiff } from './diff/NoDiff'
export { SubmissionDeliveries, SubmissionDeliveriesCell } from './integrations/SubmissionDeliveries'
export { SubmissionView } from './forms/SubmissionView'
export { AbTestLeaderCell, AbTestNameCell, AbTestPageCell, AbTestResultsView } from './abtests/AbTestViews'
export { SubmissionReadCell, SubmissionSummaryCell } from './forms/SubmissionCells'
