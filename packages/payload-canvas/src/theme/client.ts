'use client'
// Theme admin components (import map paths used by the theme global):
//   'payload-canvas/theme-client#ThemeColorField'  — hex color with a picker
//   'payload-canvas/theme-client#ThemeFontField'   — Google Font family with previews
//   'payload-canvas/theme-client#ThemeSliderField' — slider plus number input (number or text field)
//   'payload-canvas/theme-client#ThemeSaveSignal'  — tells open canvases that the theme changed
//   'payload-canvas/theme-client#ThemeVariableValueField', '#ThemeVariableRowLabel', '#ThemeVariablesWarning' — the Variables list
//   'payload-canvas/theme-client#ThemeSchemeRowLabel' — a row of the Colour schemes list
// The fields work in any Payload config, not only in the theme global.
export { ThemeColorField } from './admin/ColorField'
export { ThemeFontField } from './admin/FontField'
export { ThemeSliderField } from './admin/SliderField'
export { ThemeSaveSignal } from './admin/SaveSignal'
export { ThemeSchemeRowLabel, ThemeVariableRowLabel, ThemeVariableValueField, ThemeVariablesWarning } from './admin/Variables'
