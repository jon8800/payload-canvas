import { createRequire } from 'node:module'
import path from 'node:path'
import type { Config, Endpoint, GlobalConfig, Payload, Plugin } from 'payload'

import { AB_COLLECTOR_KEY, AB_CONFIG_KEY } from '../abtests/shared'
import { aiEndpoints } from '../ai/endpoint'
import { AI_IMAGES_KEY } from '../ai/images/service'
import { AI_SETTINGS_KEY, aiSettingsGlobal } from '../ai/settings'
import { CLASSES_CONFIG_KEY } from '../classes'
import { cssFieldName } from '../core/blocks'
import { cssEntryProblems, getStyleTokens } from '../css'
import { pageCssEndpoint } from '../css/pageSheet'
import { BUILDER_CONFIG_KEY, documentEndpoints, installShutdownFlush, LIVE_RUNTIME_KEY, liveEndpoints } from '../live'
import { CONTENT_MODE_KEY, withDesignAccess, type ContentModeConfig } from '../live/contentMode'
import { FIELD_REGISTRY_KEY } from '../live/fieldChecks'
import { leasesCollection } from '../live/lease'
import { regionEndpoints } from '../live/regions'
import { installLocalApiBoundary, installTransactionSignals, withGateSignals } from '../live/writeGate'
import { MAINTENANCE_COMMANDS } from '../maintain/commands'
import { THEME_CONFIG_KEY } from '../theme/config'
import { themeGlobal } from '../theme/global'
import { themeStyleTokens } from '../theme/server'
import { builderCollection } from './builderCollection'
import { formClaimEndpoint } from './formsSync'
import type { WebsiteBuilderOptions } from './options'
import { REFERENCES_CONFIG_KEY } from './references'
import { resolveBuilder, type ResolvedBuilder } from './resolve'
import { SAVED_SECTIONS_CONFIG_KEY } from './sections'
import { SITE_CSS_KEY, type SiteCssConfig } from './siteCss'
import { withStaticPages } from './staticPages'
import { styleEndpoints } from './styleEndpoints'
import { templateEndpoint } from './templateEndpoint'
import { TEMPLATES_CONFIG_KEY } from './templates'

export type { FontFamilies } from '../css'
export type { GeneratedCss } from './hook'
export type { FormsOptions } from './forms'
export type { FormIntegrationsOptions } from './formIntegrations'
export type { SavedSectionsOptions } from './sections'
export type { ReferencesOptions } from './references'
export type { AbTestsOptions } from '../abtests'
export { resolveCssOptions, type BuilderCollectionOptions, type TemplatesOptions, type WebsiteBuilderOptions } from './options'
export { SITE_CSS_KEY, siteCssConfigOf, type SiteCssConfig } from './siteCss'
export { cssFieldName }
export { BULK_STATUS_COMPONENT, builderConfigFieldName } from './collection'

const BUILDER_VIEW_COMPONENT = 'payload-canvas/rsc#BuilderView'
/** Key of the full-screen builder view in `admin.components.views`. */
export const BUILDER_VIEW_KEY = 'websiteBuilder'
/** Path of the full-screen builder view below the admin route. */
export const BUILDER_VIEW_PATH = '/builder/:collection/:id'

/**
 * `config.bin` with the plugin's CLI commands (`pnpm payload canvas:upgrade`, `canvas:css`; see
 * maintain/commands.ts). Payload imports a command's script only when the command runs. The
 * scripts resolve from the folder the app starts in, as the package's `bin/<name>` export. A key
 * the app uses itself stays the app's. When the package does not resolve (a bundled server), the
 * list stays as it is: the CLI never runs there.
 */
export function withMaintenanceCommands(bin: Config['bin'], cwd = process.cwd()): Config['bin'] {
  const list = bin ?? []
  const added: NonNullable<Config['bin']> = []
  try {
    const require = createRequire(path.join(cwd, 'package.json'))
    for (const command of MAINTENANCE_COMMANDS) {
      if (list.some((entry) => entry.key === command.key)) continue
      // The name is joined at run time, so a bundler does not try to follow it.
      added.push({ key: command.key, scriptPath: require.resolve(['payload-canvas', 'bin', command.script].join('/')) })
    }
  } catch {
    return bin
  }
  return added.length > 0 ? [...list, ...added] : bin
}

/** What the plugin's server code reads back from `payload.config.custom`: one runtime, so everything shares the bus and the lock. */
function serverCustom(b: ResolvedBuilder): Record<string, unknown> {
  const { abTests, ai, blocks, classes, css, references, savedSections, templates, theme } = b
  return {
    [LIVE_RUNTIME_KEY]: b.live,
    [FIELD_REGISTRY_KEY]: b.fieldRegistry,
    [BUILDER_CONFIG_KEY]: b.server,
    [CONTENT_MODE_KEY]: { canEditDesign: b.options.editor?.canEditDesign } satisfies ContentModeConfig,
    [SITE_CSS_KEY]: { css, blocks } satisfies SiteCssConfig,
    ...(classes ? { [CLASSES_CONFIG_KEY]: classes.server } : {}),
    ...(templates ? { [TEMPLATES_CONFIG_KEY]: templates } : {}),
    ...(theme ? { [THEME_CONFIG_KEY]: theme } : {}),
    ...(abTests ? { [AB_CONFIG_KEY]: abTests.server, [AB_COLLECTOR_KEY]: abTests.collector } : {}),
    ...(savedSections ? { [SAVED_SECTIONS_CONFIG_KEY]: savedSections } : {}),
    ...(references ? { [REFERENCES_CONFIG_KEY]: references } : {}),
    ...(ai ? { [AI_IMAGES_KEY]: ai.images } : {}),
    ...(ai?.settings ? { [AI_SETTINGS_KEY]: ai.settings } : {}),
  }
}

function builderGlobals(b: ResolvedBuilder): GlobalConfig[] {
  const { ai, classes, options } = b
  return [
    // The theme is design: content mode cannot change it (nor the classes).
    ...(options.theme === false ? [] : [withDesignAccess(themeGlobal(options.theme ?? {}), ['update'])]),
    ...(classes ? [classes.global] : []),
    ...(ai?.settingsOptions ? [aiSettingsGlobal(ai.options, ai.settingsOptions)] : []),
  ]
}

function builderEndpoints(b: ResolvedBuilder): Endpoint[] {
  const { ai, blocks, css, fieldRegistry, forms, live, pageForms, savedSections, templates, templatesSlug, theme } = b
  const { collections } = b.server
  return [
    ...liveEndpoints({ collections, blocks, runtime: live, heartbeatMs: b.options.live?.heartbeatMs, fieldRegistry }),
    // Region fields: only when a collection has regions.
    ...(Object.keys(b.regions).length > 0 ? regionEndpoints({ collections, runtime: live, gate: b.writeGate }) : []),
    ...documentEndpoints({
      collections,
      templates: b.server.templates,
      sections: savedSections?.slug ?? null,
      runtime: live,
      // The publish check uses the same binding rules as the save hook of each collection.
      check: { blocks, bindings: b.bindingCheck(templatesSlug), fieldRegistry },
    }),
    // The template a document renders through, for the editor's empty page.
    ...(templates ? [templateEndpoint({ collections, templatesSlug, targets: b.targets })] : []),
    // "Move into this page": the Form block takes over a saved form that no other page uses.
    ...(pageForms ? [formClaimEndpoint({ forms: pageForms.slug, settings: pageForms.settings, collections, runtime: live })] : []),
    ...(b.classes ? b.classes.endpoints : []),
    ...(b.abTests ? b.abTests.endpoints : []),
    // The page stylesheets of `pageCssLink` (`payload-canvas/react/server`).
    pageCssEndpoint(),
    ...(ai
      ? aiEndpoints({
          ai: ai.options,
          images: ai.images,
          settings: ai.settings,
          collections,
          blocks,
          sections: b.sections,
          savedSections,
          getTokens: (req) => (req ? themeStyleTokens(req.payload, css) : getStyleTokens(css)),
          templates: templates ? { slug: templatesSlug, sources: templates.sources } : null,
          forms: forms ? { slug: forms.slug, blocks: b.formFieldBlocks, integrations: b.formIntegrationsSlug !== null } : null,
        })
      : []),
    ...styleEndpoints({ css, theme, fontFamilies: b.options.css.fontFamilies }),
  ]
}

/** Setup mistakes that give no error by themselves, in the log at startup. */
function logSetupProblems(payload: Payload, b: ResolvedBuilder) {
  // The CSS entry and its @plugin lines, checked once at startup: a plugin missing from
  // `css.plugins` would otherwise fail only when the builder loads. Not awaited: startup does
  // not wait for a Tailwind compile.
  void cssEntryProblems(b.css).then(
    (problems) => {
      for (const problem of problems) payload.logger.error(`[websiteBuilder] ${problem}`)
    },
    () => {},
  )
  if (b.unsupportedConditions.size > 0) {
    payload.logger.warn(
      `[websiteBuilder] These block fields have an admin.condition the builder cannot read, so the inspector always shows them: ${[...b.unsupportedConditions].join(', ')}. Add admin.custom.builderCondition to each (see "Custom blocks" in the docs).`,
    )
  }
  for (const [slug, { field = 'layout' }] of Object.entries(b.builderOptions)) {
    // A Payload blocks field stays where the collection put it.
    if (b.storages[slug]) continue
    const collection = payload.config.collections.find((c) => c.slug === slug)
    if (collection?.fields.some((f) => 'name' in f && f.name === field)) continue
    payload.logger.error(
      `[websiteBuilder] The "${field}" field of "${slug}" is no longer a top-level field. A plugin listed after websiteBuilder moved it (for example SEO with tabbedUI). Put websiteBuilder last in "plugins".`,
    )
  }
}

/**
 * The website builder plugin. Put it LAST in `plugins`: plugins such as SEO with `tabbedUI`
 * move all fields into tabs, and the layout field must stay a top-level field.
 *
 * Editors open the builder full screen at `{admin}/builder/:collection/:id` (a root admin view
 * without Payload's nav and header). The document's "Builder" tab and the layout field link there.
 */
export function websiteBuilder(options: WebsiteBuilderOptions): Plugin {
  return (incoming: Config): Config => {
    const b = resolveBuilder(incoming, options)
    const { abTests, classes, comments, config, live, writeGate } = b
    const views = config.admin?.components?.views
    if (views?.[BUILDER_VIEW_KEY]) {
      throw new Error(`[websiteBuilder] An admin view named "${BUILDER_VIEW_KEY}" already exists. The plugin needs this name for the builder view.`)
    }

    const next: Config = {
      ...config,
      // `pnpm payload canvas:upgrade` and `canvas:css` (maintain/).
      bin: withMaintenanceCommands(config.bin),
      // The write gate hears of every commit, rollback and failed Local API save from the first one
      // on, also without onInit (`payload migrate`) and in migrations on connect (live/writeGate.ts).
      ...(config.db ? { db: withGateSignals(config.db, writeGate) } : {}),
      admin: {
        ...config.admin,
        components: {
          ...config.admin?.components,
          views: {
            ...views,
            // Root views with three path segments render without Payload's nav and header.
            [BUILDER_VIEW_KEY]: { Component: BUILDER_VIEW_COMPONENT, path: BUILDER_VIEW_PATH, meta: { title: 'Builder' } },
          },
        },
      },
      collections: [
        ...b.collections.map((collection) => builderCollection(collection, b)),
        ...(classes ? [withDesignAccess(classes.collection)] : []),
        ...(comments ? [comments.collection] : []),
        ...(abTests ? abTests.collections : []),
        leasesCollection(),
      ],
      custom: { ...config.custom, ...serverCustom(b) },
      globals: [...(config.globals ?? []), ...builderGlobals(b)],
      // A failed GraphQL or REST request ends its builder saves without a transaction (live/writeGate.ts).
      hooks: {
        ...config.hooks,
        afterError: [...(config.hooks?.afterError ?? []), ({ req }) => writeGate.failRequest(req)],
      },
      endpoints: [...(config.endpoints ?? []), ...builderEndpoints(b)],
      onInit: async (payload) => {
        // The adapter's init already did this (withGateSignals); again here for a `db` that came
        // in some other way. Before the app's own onInit saves anything: the write gate learns
        // from the adapter itself when a transaction committed or rolled back…
        installTransactionSignals(payload.db as never, writeGate)
        // …and when a Local API update ended, also a failed one without a transaction.
        installLocalApiBoundary(payload as never, writeGate)
        await config.onInit?.(payload)
        // Save unsaved live edits when the server stops.
        installShutdownFlush(abTests ? abTests.shutdownWork(live.sessions, payload) : live.sessions)
        logSetupProblems(payload, b)
      },
    }
    if (!options.staticPages) return next
    const shown = [...Object.keys(b.builderOptions), ...(options.listCollections ?? [])]
    const ownGlobals = [b.theme?.slug, classes?.global.slug, b.ai?.settings?.slug, b.formIntegrationsSlug].filter((slug): slug is string => Boolean(slug))
    return withStaticPages(next, options.staticPages === true ? {} : options.staticPages, shown, ownGlobals)
  }
}
