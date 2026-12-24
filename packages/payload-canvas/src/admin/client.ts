'use client'
// Admin client entry (import map paths used by the plugin):
//   'payload-canvas/client#LayoutField' — the layout JSON field: a summary and "Open builder"
//   'payload-canvas/client#BuilderTab'  — the document's "Builder" tab, a link to the full-screen view
//   'payload-canvas/client#DocumentEditView' — the edit view with `editor.openInBuilder`: opens the builder
//   'payload-canvas/client#PublishButton' — Payload's Publish button, hidden in the builder's settings drawer
//   'payload-canvas/client#TemplateConditionsField' — a template's conditions as condition rows
//   'payload-canvas/client#AiKeyField' — an API key in the AI settings global ("Set, ends in …4f2a", Replace, Clear)
//   'payload-canvas/client#FormIntegrationsField' — a form's integrations in Payload's form editor
//   'payload-canvas/client#FormConnectionsField' — the connections in the form integrations global
//   'payload-canvas/client#ArrayRowLabel' — a row label for any array field, from the row's own values (core `rowLabel`)
//   'payload-canvas/client#BulkStatusActions' — Publish and Unpublish for the rows selected in a builder collection's list
export { AiKeyField } from './AiKeyField'
export { ArrayRowLabel } from './ArrayRowLabel'
export { BuilderTab } from './BuilderTab'
export { BulkStatusActions } from './list/BulkStatusActions'
export { DocumentEditView } from './DocumentEditView'
export { PublishButton } from './editor/topbar/settingsDrawer'
export { FormConnectionsField } from './integrations/FormConnectionsField'
export { FormIntegrationsField } from './integrations/FormIntegrationsField'
export { LayoutField } from './LayoutField'
export { TemplateConditionsField } from './TemplateConditionsField'
export { TemplateDefaultCell } from './TemplateDefaultCell'
