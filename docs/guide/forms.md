# Form builder

Edit the forms of the official [`@payloadcms/plugin-form-builder`](https://payloadcms.com/docs/plugins/form-builder) in the same full-screen builder as pages:

- **Left:** the form's fields in Layers. Drag to reorder. The Blocks tab adds a field of any type the form-builder plugin offers. Duplicate and delete work as for blocks.
- **Centre:** a live preview of the form alone, rendered by your app's own form component, so it matches the site. A click on a field selects it.
- **Right:** the selected field's settings with Payload's own inputs, on up to three tabs: **Field** (name, label, description, placeholder, default value, options, label visibility, radio display), **Validation** (required, error message, file types, size and number of files) and **Conditions** (display conditions). The settings hold only content and behaviour. Looks, the width too, are the field's classes in the **Styles** panel, as for any block: see [Field width](#field-width). With no field selected, the panel shows the form's settings in sections that fold: **General** (title, submit button label), **After submit** (confirmation type, message, redirect) **Mail** (the emails) and **Integrations** (Slack, Mailchimp, a webhook and more, see [Integrations](#integrations)). Any other top-level `group` field of the forms collection (for example spam protection settings) gets a section of its own.
- **No sections:** form fields are not page sections, so the form builder has no Sections tab and no "Save as section…".
- **Top bar:** title, save state, undo and redo, and **All fields** for Payload's own edit screen. Each change saves at once (forms have no drafts).
- **Styles:** a field's looks (its box, label, input, help text, error, options) are edited in the Styles panel, as on pages. They are stored in the field's hidden `cssClass` and `partClasses`.

The form's `fields` stay a Payload `blocks` field: the builder edits it in place, as in [Using existing Payload blocks](./payload-blocks.md#using-existing-payload-blocks). Nothing is copied and nothing needs a migration.

## Turn it on

`npx payload-canvas init --forms` does all of this on a new setup ([Forms on pages](./install.md#forms-on-pages)). By hand:

1. Add `formBuilderPlugin()` before `websiteBuilder()`, and set `forms: true` (or `{ collection: 'my-forms' }` for another slug):

   ```ts
   import { fields as formFields, formBuilderPlugin } from '@payloadcms/plugin-form-builder'
   import { formEmails, formFileUploads, formFileUploadsCleanup, formSubmissionConditions, websiteBuilder } from 'payload-canvas'
   import { withFormConditions, withFormEmailFields, withFormFieldSettings } from 'payload-canvas/forms'

   plugins: [
     formBuilderPlugin({
       // The plugin's own field blocks, each with a `conditions` field and more settings (both optional, see below).
       fields: { text: withFormFieldSettings(withFormConditions(formFields.text)), email: withFormFieldSettings(withFormConditions(formFields.email)) /* … */ },
       // Each email: To, From name, From email, Reply-To, CC, BCC, Subject, rich text or HTML body (see "Emails").
       beforeEmail: formEmails(),
       formOverrides: { fields: ({ defaultFields }) => withFormEmailFields(defaultFields) },
       formSubmissionOverrides: {
         hooks: {
           // Hidden fields are never required, and their answers are dropped. Wrong formats are refused.
           beforeValidate: [formSubmissionConditions()],
           // Files of `file` fields go to a private upload collection and are linked on the submission (see "More field types").
           beforeChange: [formFileUploads({ collection: 'form-files', field: 'attachments' })],
           // A submission that fails after its files were stored removes them again.
           afterError: [formFileUploadsCleanup()],
         },
       },
     }),
     websiteBuilder({ collections, forms: true /* … */ }),
   ]
   ```

   The plugin adds a **Builder** tab to each form. With `editor.openInBuilder`, a saved form opens in the builder.

2. Show the form in the canvas. The canvas route renders each field with a component of yours. The server action renders the form around the fields as a page frame (see [Whole-page editing](./regions.md#whole-page-editing-regions-outside-the-layout)). The field types are `formText`, `formEmail`, and so on (`formFieldType('text')`); `formFieldSlug(type)` gives the plugin's `blockType` back.

   ```tsx
   // CanvasClient.tsx ('use client')
   import { formFieldType } from 'payload-canvas/forms'
   const formComponents = Object.fromEntries(['text', 'email', 'textarea', 'select', 'checkbox'].map((slug) => [formFieldType(slug), FormFieldBlock]))
   <BuilderCanvas components={{ ...blockComponents, ...formComponents }} /* … */ />

   // FormFieldBlock: one field, with the canvas attributes on its root element
   export function FormFieldBlock({ block, props, attributes }: BlockComponentProps) {
     const field = { ...props, blockType: formFieldSlug(block.type) }
     return <MyFormField field={field} attributes={attributes} preview />
   }

   // actions.tsx ('use server'): the form around the fields
   createCanvasServer({
     /* … */
     frame: ({ document, doc, region }) =>
       document.collection === 'forms' ? (
         <form className="flex flex-col gap-5">
           <LayoutOutlet className="flex flex-wrap gap-x-4 gap-y-5" />
           {region(FORM_SETTINGS_REGION, <SubmitButton label={doc.submitButtonLabel} />)}
         </form>
       ) : null,
   })
   ```

   `LayoutOutlet` (from `payload-canvas/react`) is where the fields go. Its `className` styles their box, so fields with a width share a line as on the site. The submit button is the form settings region: a click on it selects the settings. In the preview, inputs should take no clicks (`pointer-events: none`), so a click selects the field. The starter's `FormParts.tsx`, `FormFieldBlock.tsx` and `FormFrame.tsx` are a complete example: the site's form and the preview render the same field component.

   The fields in `LayoutOutlet` are not the frame's children, so the frame cannot give them props. To give them the form-wide looks (the same part classes as a Form block on a page), wrap `LayoutOutlet` in `<FormLookProvider parts={…} variant="…">` from `payload-canvas/forms/react`. It is a client component; a server frame may render it. The field blocks read it with `useFormLook()` or `useFormField()` (see [Render forms with your own components](#render-forms-with-your-own-components)).

## Add it to a site with its own form components

A site that already renders forms with its own components (blocks-field mode, its own Tailwind build) needs these steps.

1. **Register a component per field type** in the canvas client. Give each type the component the site uses for that field. The field types are `formFieldType(slug)`: `formText`, `formEmail`, `formMessage`, and so on.

   ```tsx
   // CanvasClient.tsx ('use client')
   import { formFieldType } from 'payload-canvas/forms'

   const formComponents = {
     [formFieldType('text')]: TextFieldBlock,
     [formFieldType('email')]: EmailFieldBlock,
     [formFieldType('message')]: MessageFieldBlock,
     // one entry for each field type of the forms collection
   }
   <BuilderCanvas components={{ ...blockComponents, ...formComponents }} /* … */ />
   ```

   Each component puts the canvas `attributes` on its root element, so a click selects the field.

2. **Add a frame for forms** in `createCanvasServer`. The frame renders the form around the fields. `LayoutOutlet` is where the fields go. Put the submit button in the form settings region, so a click on it opens the form's settings.

   ```tsx
   import { FORM_SETTINGS_REGION } from 'payload-canvas/forms'
   import { LayoutOutlet } from 'payload-canvas/react'

   createCanvasServer({
     /* … */
     frame: ({ document, doc, region }) =>
       document.collection === 'forms' ? (
         <form className="flex flex-col gap-5">
           <LayoutOutlet className="flex flex-wrap gap-x-4 gap-y-5" />
           {region(FORM_SETTINGS_REGION, <SubmitButton label={doc.submitButtonLabel} />)}
         </form>
       ) : null,
   })
   ```

3. **Add the width classes** to the site's CSS: `@import "payload-canvas/forms/widths.css";` after `@import "tailwindcss";` (see [Field width](#field-width)). Other classes from the Styles panel need the same care (see "No stored CSS" in the form builder's [Limits](#limits)).

4. **Render the rich text of `message` fields.** The plugin stores a message as Lexical JSON, not as a string. Render it with Payload's `RichText` from `@payloadcms/richtext-lexical/react` (`<RichText data={field.message} />`), or turn it into text first.

5. **Keep shared layout constants in a plain module.** The frame is a server component. When a server component imports a constant from a `'use client'` module, it gets a client reference, not the value. So a class string imported that way is not a string. Put the constants that the frame and the client components share (for example the classes of the fields' box) in a module without `'use client'`. Import that module from both.

A custom upload block that keeps `blockType: 'upload'` works in the builder unchanged. The builder shows it as **File upload**.

## Forms on pages

Build a form right on a page, like in Webflow: the fields are blocks inside a **Form** block, in Layers, the Blocks tab, the inspector and the Styles panel. There is no trip to the Forms collection.

1. List the Form block and the Submit button block in your blocks, next to `forms: true`:

   ```ts
   import { formBlocks } from 'payload-canvas/forms'

   export const blocks = [
     ...defaultBlocks(),
     // Default classes of the form-wide parts: labels, inputs, help texts, errors and the button.
     ...formBlocks({ partClassNames: { label: 'text-sm font-medium', input: 'w-full rounded-md border px-3 py-2' } }),
   ]
   ```

   The plugin completes the Form block with the forms collection's own settings fields and adds one block per field type of the collection (`formText`, `formEmail`, …), so each field and each setting has one definition. Your site renders them with your components: `form`, `formSubmit` and every field type. `payload-canvas/forms/react` holds the running form (state, checks, conditions, submit), so your components only draw the fields (see [Render forms with your own components](#render-forms-with-your-own-components); the starter's `Form.tsx`, `FormFieldBlock.tsx`, `FormSubmitBlock.tsx` and `FormRuntime.tsx` use it).

   **A site block with the type `form`.** The Form block's type is `form`, and every block type must be unique, so `websiteBuilder()` stops with an error when your own block has it too. The type is stored in each layout and used by the editor, MCP and the publish, so it cannot change. Pick one:

   - **Your block shows a saved form and stores its id in `props.form`:** remove your block's definition and list `formBlocks()`. Stored layouts need no change: a `form` block without a `mode` that names a form opens as the Form block in "Use a saved form" mode. Render it with your Form block component (`formBlockView` reads both modes).
   - **Your block stores something else:** give your block a new type (for example `siteForm`), then change `type` in the stored layouts with a script that reads each document through the Local API, renames the type in the layout tree and saves it. Run it once per environment.

2. In the editor, **Form** in the Blocks tab adds a ready contact form: Name, Email, Message and a Submit button. The field blocks are in the **Fields** category. They go only inside a Form block, at any depth (in a grid or a stack inside it too); a drop or a click elsewhere is refused with the reason. Layers shows each field's name.

| On the Form block | |
|---|---|
| **Form fields** | **Build here**: the blocks inside are the form. **Use a saved form**: shows a form of the Forms collection, marked **Shared form** with its name and where it is used, with **Edit fields here** (edit the shared form on this page, see [Edit a saved form on the page](#edit-a-saved-form-on-the-page)), **Edit form** (the form builder) and **Move into this page** (its fields become this page's own). Layouts from before keep showing their saved form. |
| **General, After submit, Mail, Spam protection** | The same settings as in the form builder, folding. |
| **Styles** | The Form block is the `<form>` element. Its parts **Labels**, **Inputs**, **Help texts**, **Error messages** and **Submit button** style every field inside. |

- **Field names** are unique within one Form block: two forms may each have an `email`. A copied, pasted or duplicated field gets a free name (`email2`). Renaming a field of a form with submissions shows a warning: old submissions keep the old name.
- **A field's own looks:** each field block has its own classes (its box) and parts (Label, Input, Help text, Error message, Options). A part without classes uses the Form block's classes; the Styles panel starts from them, so changing one value copies the rest. Clearing a part's classes goes back to the form's.
- **Publishing** the page (or saving it, for collections without drafts) writes each "Build here" Form block to a document of the Forms collection: its fields in tree order (the plugin's own field rows) and its settings. Emails, spam protection and submissions keep working through the plugin. Drafts and the canvas use the block's own data, so a draft never changes the live form. A form without a title gets the page title ("Contact form"); without a confirmation message, "Thank you. We will reply soon." A page created already published (REST, MCP, a copy in a collection without drafts) gets its forms right after the create. A Form block without a `mode` that holds fields (as MCP and the assistant insert it) is "Build here", and the publish sets `mode: 'build'`.
- **Copies:** each form remembers the block it was made from (a hidden `source` group: collection, document id, block id). A copied page or a duplicated Form block gets its own new form when it is published, never the original's. A create never takes over another document's form.
- **Removed forms:** deleting a Form block keeps its form, with its submissions. A new submission to a form built on a page or a saved section is refused (410, "This form is no longer on the site.") when that document no longer shows it: the block is gone, or the page is unpublished or deleted. Forms made in the Forms collection are not checked.
- **Only the public part reaches the browser** (0.6.26). `loadLayoutData` keeps only what the renderer uses in each Form block (`withPublicForms`). A saved form becomes its id, title, fields, submit button label, confirmation, redirect address and Turnstile site key (`publicFormDoc`). A "Build here" Form block loses its emails, its stored spam settings and every other setting of the forms collection except those. So a page never shows a form's recipients, subjects or email bodies. Before 0.6.26 the whole form document went into the page. A block of your own with a relationship to the forms collection gets the document as the visitor may read it: the form-builder plugin lets only admin users read `emails`, so they stay out.
- **Redirects:** a redirect to a page (`redirect: { type: 'reference', reference }`, the default with `redirectRelationships`) gets the page's address on the server: `loadLayoutData` loads the page (published only, with the visitor's access) and resolves it with `resolveLink`, else the collection's `url` option, else `/<slug>`. The browser gets `redirect: { url }` only, for saved forms and "Build here" Form blocks alike. A page that cannot be loaded (deleted, unpublished) gives no redirect, so the form shows its message: never the old `url` the plugin keeps after the type changes. The form follows only a path on this site or an `http:` / `https:` address (`safeRedirectUrl` from `payload-canvas/forms`), so a `javascript:` address never runs. A route that answers a form itself uses `resolveFormRedirect(payload, form.redirect, { resolveLink })` from `payload-canvas/react/server` for the same address.
- **Saved sections:** a Form block in a saved section (`builder-sections`) is written when the section is saved (sections have no drafts): one form per section block, shared by every page that shows the section live. A copy of the section on a page (inserted or detached) is a page block and gets its own form.
- **Move into this page** puts the saved form's fields in place of the block's content, in one undo step. It writes nothing: the page's next publish takes the form over (its id and its submissions stay) when no other document uses it and no other block owns it. Otherwise, or without the references index (`references: false`, so usage is unknown), the page gets its own copy on publish. An undo, or closing the page without publishing, leaves the form as it was. The form is read with the user's access. The form builder shows a note on forms built on a page, with a link to the page: a publish that changes the form there replaces changes made in the form builder.
- **Who edits a page form:** the publish writes the form as the system (access off), so whoever may publish the page edits its form, emails included. To limit that, limit who may update or publish the page collection, or give a setting field of the forms collection its own `access.update` (for example on `emails`): the Form block's props keep the field's access, so the inspector, REST and MCP keep the stored value for users without it.
- **Locales:** with Payload's localization the publish writes the default locale explicitly. When the forms collection has localized fields, it writes each other locale too, from the block's translations.
- **AI:** MCP tools and the assistant use the same blocks. `listBlocks` explains the Form block, its modes and that fields go inside it.

The `source` group is a new set of columns on the forms table: production needs a migration (`pnpm payload migrate:create`).

## Edit a saved form on the page

A form of the Forms collection can show on many pages, and a site may use it elsewhere too (for example in a chat). **Edit fields here** edits that one form from a page that shows it, so the form stays the one source for every place (0.6.29).

1. Select the Form block (a click on the form selects it). The inspector shows **Shared form**, the form's name and how many documents show it ("Used in 3 places", from the references index).
2. Click **Edit fields here**. The form's fields, its hidden fields too, become field blocks inside the Form block, followed by a Submit button. Its settings show in the right panel (General, After submit, Mail, and the collection's other groups). Select, edit, add, remove and reorder fields as on a form built on the page; undo works. The name tag of a selected field says **Shared form**, and its settings say that it belongs to a shared form.
3. **Publish** the page. The publish writes the fields and the settings to the form, then clears the copy: the published page stores only `mode: 'saved'` and `form: <id>`. Every page that shows the form, and anything else that reads it, shows the change. **Discard changes** shows the form as it is stored again.

When the changes save, and why:

- **With the page's publish** (or its save, in a collection without drafts). The form-builder plugin's forms have no drafts, so a write to the form is live at once, on every page. Until the publish, the copy lives only in the page's draft: other pages, the live page and the page's draft preview show the form as stored. A draft never changes the live form, and **Revert to published** drops the copy. This is the same rule as for forms built on a page.
- **A change made elsewhere is not overwritten.** The copy remembers a hash of the form when it was made (the hidden `formEdit` prop: the form's id and the hash). When the page changed the form and the form changed somewhere else since (the form builder, another page), the publish stops with a message: discard the changes and edit again. When the page changed nothing, the publish writes nothing and only clears the copy.
- **Only users who may update the forms collection edit it here.** The endpoint that makes the copy checks update access to the form (and the page). The publish writes the form with the publishing user's access, so a user who may not update forms cannot change one, also through REST or MCP. Other users see the form read only, as before. The form is read with the user's access: a field the user may not read is never in the copy, and the publish neither compares nor clears it.
- **Emails stay on the server.** The copy holds the form's emails in the page's draft, for the editor's Mail section. `loadLayoutData` keeps only the public part of every Form block (`withPublicForms`), and the publish clears the copy, so a page never sends a form's emails to the browser.

Limits: one Form block per page can edit a form at a time (the field blocks keep the form's row ids). Changing the **Saved form** while the block holds a copy drops the copy at the next publish. With Payload's localization the publish writes the default locale.

## Forms without JavaScript

A form must send when JavaScript is off or failed to load. The starter's form is a real `<form method="post" action="/forms/submit" enctype="multipart/form-data">` with two hidden inputs (`_form`: the form id, `_return`: the page path). With JavaScript, its submit handler sends the request as before and the post never happens.

- `app/(frontend)/forms/submit/route.ts` reads the native form data, builds the same submission the script sends (`noScriptSubmission(form.fields, formData)`: answers by field name, files as parts, the honeypot), and creates it with the Local API as the visitor (no user, `overrideAccess: false`, the request's headers and files), so every submissions hook runs. It sets `context[FORM_NO_SCRIPT_CONTEXT]` (only server code can): the fill time cannot be measured, so that check passes; the honeypot and the rate limit stay. A form that uses Turnstile is refused with a clear message (the check needs its widget). Files of a failed submission are removed (`removeStoredFormFiles`).
- It redirects with 303 back to the page (the `Referer` on this site, else `_return`; `safeReturnPath` refuses other hosts), with the result in the query (`formResultSearch`: `?form-result=sent|error&form-id=…`, the message and the problems) and `#form-<id>`. A form with a redirect confirmation goes there instead: the same address the page's form follows (`resolveFormRedirect`).
- Pages stay static: `proxy.ts` rewrites only addresses with `form-result` to the dynamic `app/(frontend)/form-result/[[...slug]]` route, which renders the same page inside `FormResultProvider` (`readFormResult`). The form the result belongs to shows its confirmation, or its problems above the button, in the server render. A result view is `noindex`, and a submission's page address leaves the result out (`withoutFormResult`).
- Limits: after a refused post the answers are empty again (they never go into the address). Fields that need JavaScript to change (the dropdown, the file drop zone's list) post their default or native value.

## Display conditions

`withFormConditions(block)` adds a **Display conditions** group to a field block. **Show when** is "all rules match" or "any rule matches". Each rule is *field*, *test*, *value*. Tests: equals, does not equal, contains, is empty, is not empty. Text compares without case; a ticked checkbox equals `true`. In the builder, the rule's field is a list of the form's other fields, and the preview notes each field's conditions under it ("Shows when topic equals “website”"). The preview always shows every field.

- **On the site:** `hiddenFormFields(fields, values)` from `payload-canvas/forms` returns the names of the fields the current answers hide. Do not render, check or send those fields. A rule that reads a hidden field sees it as empty, so chains of conditions work.
- **Endpoints of your own** that check the answers themselves (with their own messages) can tell the hook to skip a submission they create: `payload.create({ collection: 'form-submissions', data, context: { [FORM_CHECKED_CONTEXT]: true } })` (`FORM_CHECKED_CONTEXT` from `payload-canvas`). Only server code can set `context`, so a visitor cannot skip the checks.
- **On submission:** `formSubmissionConditions()` (a `beforeValidate` hook for the submissions collection) reads the form and drops the answers of hidden fields. It refuses a submission that leaves a shown required field empty (400, "Company: Enter your company.") or gives an answer in the wrong format (400, "Web address: Enter a web address like https://example.com."). Each message starts with the field's label. After a label that is a question there is no colon: "Have you worked here before? Choose an option." (`formProblemWithLabel`). The form-builder plugin has no server checks of its own; this hook adds them. `formAnswerProblem(field, value)` in `payload-canvas/forms` is the same check for the site's form, so both show the same messages.
- **Messages for an empty required field** fit any label. A plain noun gets "Enter your first name." (title case goes, "CV" and "ABN" stay). A dropdown or radio buttons get "Choose an option.". Country and state get "Choose a country." and "Choose a state.". A file field gets "Choose a file.", and a box "Tick this box to continue.". A label that is a question gets "Please answer this question.". A sentence or an instruction ("Tell us about yourself") gets "Please fill in this field.". The field's own **Error message** replaces these (see [Field settings](#field-settings)).
- `applyFormConditions(fields, submissionData)` (pure, in `payload-canvas`) is the same rule without Payload, for your own handlers.

## Field settings

`withFormFieldSettings(block)` adds the Gravity Forms style settings a field block lacks. It keeps the settings a block has already. A new setting needs no migration when the database stores blocks as JSON: `blocksAsJSON: true` on the Postgres or SQLite adapter (the starter sets it), or MongoDB. Without `blocksAsJSON`, each setting is a column of the block's table, and production needs a migration (`pnpm payload migrate:create`).

| Setting | Field types | On the site |
|---|---|---|
| **Description** (`description`) | all but hidden and message | help text under the input, linked with `aria-describedby` |
| **Label visibility** (`labelVisibility`: `visible`, `hidden`) | all but hidden, message, checkbox and consent | `hidden` keeps the label for screen readers only |
| **Placeholder** (`placeholder`) | text, email, long text, number, phone, web address, dropdown, country, state | grey text in the empty input; a dropdown's empty choice |
| **Default value** (`defaultValue`) | email, country and state (the others have it already) | the starting answer |
| **Display** (`display`: `list`, `inline`, `buttons`, `cards`) | radio, checkboxes | one option per line, on one line, joined buttons, or a box per option. Real radio or checkbox inputs underneath, so the keyboard and screen readers work |
| **Error message** (`errorMessage`) | all but hidden and message. It shows when **Required** is ticked, on the Validation tab | the message for an empty answer or an unticked box, on the site and from `formSubmissionConditions`. Empty: the message from the type and label |
| **Classes** (hidden `cssClass` and `partClasses`) | all but hidden | the field's box and its parts, edited in the builder's Styles panel. Older "CSS class" values show there as the field's classes |

`withFormFieldSettings` and `withFormConditions` take the form-builder plugin's field blocks as its `fields` export types them (a block or a function), so `withFormFieldSettings(withFormConditions(fields.text))` needs no cast and returns a Payload `Block`. `payment` and `upload` are functions in that plugin: call them first (`fields.upload(['media'])`); passing the function throws with that advice.

`withFormFieldSettings` also hides the plugin's `width` (see [Field width](#field-width)). `radioDisplay`, `isLabelShown` and `maxFileCount` read the settings. The starter's `FormParts.tsx` renders every setting; its dropdown is the project's shadcn Select (Base UI, with a hidden input that submits the value).

## Field width

A field's width is classes on the field, set in the Styles panel like any block's: **Width**, or **Flex basis** and **Col span** under "As a child". The settings have no width. Fields sit side by side through the form's own layout: the fields area wraps (`flex flex-wrap gap-x-4 gap-y-5`, the Form block's default), or put fields in a Grid or Stack block inside the form. In a wrapping row with a 1rem gap, half a row from the `sm` breakpoint is `sm:w-[calc(50%-0.5rem)]`: the field's share of the row less its share of the gap. A plain `w-1/2` leaves no room for the gap, so the next field wraps.

Forms from before keep their look. The plugin's `width` (a percentage) becomes classes:

| Stored `width` | Classes |
|---|---|
| empty, 0, above 75 | none (full width) |
| 68 to 75 | `sm:w-[calc(75%-0.25rem)]` |
| 51 to 67 | `sm:w-[calc(66.667%-0.333rem)]` |
| 35 to 50 | `sm:w-[calc(50%-0.5rem)]` |
| 26 to 34 | `sm:w-[calc(33.333%-0.667rem)]` |
| 1 to 25 | `sm:w-[calc(25%-0.75rem)]` |

- **When the builder opens** a form or a page (editor, MCP tools), each field with a stored `width` gets these classes (`withWidthClass`, the field blocks' `upgrade`), unless its classes set a width already. Its `width` becomes `null`, so the next save stores the classes and clears the plugin's value. Clearing it means the classes alone decide the width: remove the width class and the field is full width. A number kept next to the classes could not hold a grid span or a different width per breakpoint, and it would bring the old width back.
- **Until that save** the site draws a stored `width` with the same classes (`withStoredWidth(className, width)`, in the starter's `FormParts.tsx`), so nothing moves. The generated CSS has these classes wherever there are form fields or a Form block (their definitions' `classes`). The field's box needs the `builder-css` class for them.
- `withFormFieldSettings` and `formFieldBlocks` hide the plugin's `width` field, in Payload's own form too. MCP and the assistant set the width with `className`, never `width`.
- **A site with its own form components** renders the classes itself, so its own Tailwind build must have them. Without them the widths break, and nothing shows an error. Import the list after Tailwind in the site's CSS:

  ```css
  @import "tailwindcss";
  @import "payload-canvas/forms/widths.css";
  ```

  The file is one `@source inline(...)` line (Tailwind v4.1 or later). It holds each class of `FORM_FIELD_WIDTH_CLASSES` without a breakpoint and at each breakpoint of the Styles panel (`sm` to `2xl`): 30 classes. `formFieldWidthSourceClasses()` returns the same list. The builder's own compile ignores `@source inline` lines, so the file can go in the `css.entry` file too. With standalone output, the compile must then find the file on disk: add `./node_modules/payload-canvas/package.json` and `./node_modules/payload-canvas/dist/forms/*.css` to `outputFileTracingIncludes` (step 8; `tracingIncludes()` has them). Without them every save and page compile fails with "Cannot find package payload-canvas" and falls back to the stored CSS.

## More field types

`moreFormFields` from `payload-canvas/forms` adds six field types to the plugin's `fields` option. Each has a label, an icon and a tooltip in the Blocks tab, and display conditions work with all of them.

| Type | Stores | Checks |
|---|---|---|
| `phone` | text | 6 to 15 digits; `+`, spaces, `-`, `.`, `(` `)` allowed |
| `url` | text | an http or https address; `example.com` counts |
| `hidden` | its **Value**, sent with every answer | none. The preview shows it as a dashed note |
| `checkboxes` | the ticked option values, joined by `", "` | **Required** needs one tick. **Fewest picks** and **Most picks** (Validation tab) limit the number. Each value must be an option, unless **Accept other answers** is on (for answers your site sets from elsewhere, such as a chat). An option value cannot hold a comma. **Display**: list, inline, buttons or cards. `formPicks(value)` reads the values back |
| `consent` | `true` or `false` | must be ticked when required (the default). Its **Text** is rich text, so it can link to the privacy policy |
| `file` | the files, in an upload collection | **Allowed file types** (`image/*, application/pdf, .docx`; empty: images, PDF, office documents, text and CSV), **Largest file (MB)** for each file (at most 10 MB), and **Allow several files** with **Most files** (default 5, at most 20). HTML, SVG, scripts and XML are never taken |

The plugin's own `radio` and `date` types need nothing extra. `formAnswerProblem` checks that a radio or select answer is one of the options, and that a date is a real date.

```ts
import { fields as formFields } from '@payloadcms/plugin-form-builder'
import { moreFormFields, withFormConditions, withFormFieldSettings } from 'payload-canvas/forms'

formBuilderPlugin({
  fields: {
    radio: withFormConditions(formFields.radio),
    date: withFormConditions(formFields.date),
    ...Object.fromEntries(Object.entries(moreFormFields).map(([slug, block]) => [slug, withFormFieldSettings(withFormConditions(block))])),
  },
})
```

Your form renders them (the starter's `FormParts.tsx` is an example). For a `file` field, send the submission as multipart form data: the JSON in `_payload`, and each file as a part named after its field (several files: several parts with the same name), with the file names as the field's answer in `submissionData`. `filesProblem(files, field)` checks the number of files, their type and size; the starter's drop zone (`FileDropZone.tsx`) shows its message at once. `formFileUploads({ collection, field })` (a submissions `beforeChange` hook) runs the same check again, stores each file in `collection` (required), and links them on `field` (default `attachments`: a `hasMany` relationship or upload field you add to the submissions). It replaces the answer with the file names and addresses, so emails show them. Keep `collection` private: visitors send CVs and other private files. Give it `read` access for signed-in users only and a `staticDir` outside `public/` (the starter's `src/collections/FormFiles.ts`); never use a public collection such as Media. A file field that the visitor's answers hide is skipped. Links a visitor sends in `attachments` are ignored, and so is any answer a visitor writes for a file field: only stored files answer it.

File types are checked by the file's ending and its MIME type (`fileTypeAllowed`). An ending in `accept` (`.pdf`) must match the name; a MIME pattern (`image/*`) needs both the type the browser sends and the type of the ending to match, so a file never passes on the browser's word alone. An empty `accept` takes `DEFAULT_FILE_ACCEPT` (images except SVG, PDF, office documents, text, CSV), never any type. HTML, SVG, scripts and XML (`fileTypeBlocked`) are refused whatever `accept` says: a stored file opens on the site's own address, where its script would run with a signed-in admin's cookies. Serve the upload collection's files as downloads too: the starter's `FormFiles.ts` sets `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff` with `upload.modifyResponseHeaders`.

When a submission fails after its files were stored (a refused answer, a database error), `formFileUploadsCleanup()` (a submissions `afterError` hook) deletes the upload documents and their files on disk. Payload runs `afterError` for REST and GraphQL requests; server code calls `removeStoredFormFiles(req)` after a failed Local API create. With a cloud storage adapter (no `staticDir`) the files stay. The plugin's own `upload` type cannot take display conditions (the plugin ignores a config for it), so use `file`.

## Emails

Each form has a list of emails, as in Contact Form 7: for example a notification to the site owner and an auto-reply to the visitor. `withFormEmailFields(defaultFields)` (for `formOverrides.fields`) gives each email **To**, **From name**, **From email**, **Reply-To**, **CC**, **BCC**, **Subject** and a **Body** that is rich text or **Custom HTML**. The plugin's own field names stay, so stored emails keep working. `fromName`, `bodyType` and `html` are new columns (production needs a migration).

Merge tags work in every line and in the body:

- `{{name}}`: the answer of the field named `name`. An empty or hidden answer gives nothing. A tag that names no field stays as it is, so you see the typo.
- `{{*}}`: every answer, with the field labels. A table in the body, "Label: value" in a line. A ticked box reads "Yes".
- `{{formTitle}}` and `{{formSubmissionID}}`.

In the builder, each of these inputs has an **Insert field** menu with the form's fields and `{{*}}`. It inserts the tag at the cursor, also in the rich text body. `formEmails()` (the plugin's `beforeEmail`) builds each email. Answers are HTML-escaped in the body. Address lines keep only valid addresses, so an answer can never add a recipient or a header. An email with no To address is not sent. Without a From email, the email adapter's address is used; without both From fields, its name too. Each email also gets a plain text part.

## AI agents edit forms

`builderMcpTools({ forms: true })` (the same value as the plugin's `forms`) adds six MCP tools:

| Tool | Does |
|---|---|
| `listForms` | The forms with their field names and the form builder link. |
| `getForm` | One form: its fields in order (type, name, label, required, className (its classes, width included), options, message text, display conditions and `shows`, the conditions in words), the field types this site offers, the settings and a guide. Includes unsaved edits of people who have the form open. |
| `createForm` | A new form with its fields and settings. |
| `editFormFields` | Changes the fields, in order, all or nothing: `add { type, values, index? }`, `update { field, values, unset? }`, `move { field, index }`, `remove { field }`, `setConditions { field, conditions }`. `field` is the name or the id. |
| `updateFormSettings` | Title, submit button, confirmation, redirect, emails, integrations and other settings groups (spam protection). |
| `listIntegrationChoices` | The choices of an integration, read from the service: Mailchimp audiences, Brevo lists, contact fields. |

- Field changes are commits to the form's live session, as in the form builder. An open builder shows each change at once, and the form saves about a second later.
- Settings save through the same code as the settings panel (Payload's Local API as the key's user, with the document's write gate). An open builder reloads them.
- Agents see each integration, whether it is ready, and the connections by name. They never see or set a key: an admin adds it.
- Agents send rich text (a message field, the confirmation message, email bodies) as plain text, one paragraph per line, and read it back as plain text.
- The tools check names (letters, digits and `_`, unique in the form) and conditions (a rule names another field of the form). A new field without a name gets one from its label ("Company size" becomes `company_size`); options sent as strings get a value from the label. Renaming a field renames it in the other fields' rules.
- The tool descriptions explain the field types and the condition format: `{ match: "all" | "any", rules: [{ field, operator, value }] }`, operators `equals`, `notEquals`, `contains`, `isEmpty`, `isNotEmpty`.
- The editor's AI assistant has the same field changes in the form builder (`getForm`, `editFormFields`), with a prompt and suggestions for forms. It also reads and sets the form's integrations (`getFormIntegrations`, `setFormIntegrations`); these save at once, outside the undo.
- `formFieldOps(layout, changes, definitions)` (pure, in `payload-canvas/forms`) turns the changes into builder operations, for your own tools.

## Spam protection

`spamProtectionField()` adds a **Spam protection** group to each form, and `formSpamProtection()` checks every submission on the server:

```ts
import { formSpamProtection, formSubmissionConditions, spamProtectionField } from 'payload-canvas'

formBuilderPlugin({
  formOverrides: { fields: ({ defaultFields }) => [...defaultFields, spamProtectionField()] },
  // Spam checks first, then the display conditions.
  // trustedIpHeader: the header the proxy in front of the server sets (see "Rate limit").
  formSubmissionOverrides: { hooks: { beforeValidate: [formSpamProtection({ trustedIpHeader: 'x-forwarded-for' }), formSubmissionConditions()] } },
})
```

- **Honeypot** (on by default): a hidden input people never see. A bot that fills it is refused.
- **Minimum fill time** (default 3 seconds): a form sent faster than this after it showed is refused. This is a heuristic only: the visitor's browser measures the time, so a bot can send any value. The honeypot, the rate limit and Turnstile are the real checks. (Signed timestamps are not used: cached pages make them unreliable.)
- **Cloudflare Turnstile** (off by default): needs `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`. Without both keys it stays off, even when a form turns it on. The server checks each token with Cloudflare and refuses when the check fails.
- **Rate limit** per visitor IP (default 5 per 10 minutes, 0 turns it off). Counts live in Payload's key-value store (`payload.kv`) under a hash of the IP. Any visitor can send IP headers, so none is trusted by default, and without an IP the limit does not apply. Set `trustedIpHeader` to the header your proxy sets: `'x-forwarded-for'` behind one reverse proxy (nginx, Caddy, Traefik) that appends the address it sees (the rightmost entry is used, never the ones the visitor wrote before it); `'x-real-ip'` for a proxy that sets that header; `'cf-connecting-ip'` only when Cloudflare is the only way to reach the server. For other setups pass `ipOf(req)`. The starter trusts `x-forwarded-for`.

A blocked submission is not stored. The server logs it (`Form submission blocked`, with the reason) and answers with one generic message, "Your message could not be sent. Please try again later." (400, or 429 for the rate limit), so bots learn nothing.

Your form sends the checks' values next to the answers: `{ form, submissionData, spam: { honeypot, elapsedMs, token } }`. `honeypot` is the value of the hidden input named `HONEYPOT_NAME`, `elapsedMs` the time since the form showed, `token` the Turnstile token. The hook removes `spam` before the submission is stored. `spamProtection.turnstileSiteKey` (a virtual field) holds the site key on read, only when the form uses Turnstile and both keys are set, so the renderer needs no environment variable. Server code (Local API) that sends no `spam` values and signed-in admins in the admin's create view are not checked; server code that sends them (the no-JavaScript route) is. `CanvasForm` from `payload-canvas/forms/react` sends all of this (see [Render forms with your own components](#render-forms-with-your-own-components)); the starter's `Turnstile.tsx` is a widget for it.

- **Turnstile keys:** the site key is `TURNSTILE_SITE_KEY`, else `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (the name a Next.js site uses for its browser code). `TURNSTILE_SITE_KEY` wins when both are set. The secret key is `TURNSTILE_SECRET_KEY`. A site with other names passes `env` to both `spamProtectionField` and `formSpamProtection`.
- **Posts without a fill time:** your own code or a REST client may post without `spam.elapsedMs`, for example with only a Turnstile token in `spam.token`. Such a post skips the minimum fill time only when Turnstile checks its form: Turnstile is on for the form and both keys are set. Turnstile then decides. Without Turnstile the missing time counts as too fast. So your own code that posts to a form without Turnstile sends `spam.elapsedMs`, or that form sets its minimum fill time to 0. The site's form always sends the time. To check the time on every post, also with Turnstile, pass `formSpamProtection({ requireSpamValues: true })`. The fill time is only a speed bump: the browser reports it, so a bot can send any value. Turnstile and the rate limit are the real checks.
- **Defaults for new forms:** `spamProtectionField({ defaults: { turnstile: true } })` starts each new form with Turnstile on (any setting: `honeypot`, `minFillSeconds`, `turnstile`, `rateLimit: { max, windowMinutes }`). Give `formSpamProtection({ defaults })` the same object, so forms saved before the field existed follow it too. A value stored on the form always wins.

  ```ts
  const spamDefaults = { turnstile: true }
  formOverrides: { fields: ({ defaultFields }) => [...defaultFields, spamProtectionField({ defaults: spamDefaults })] },
  formSubmissionOverrides: { hooks: { beforeValidate: [formSpamProtection({ defaults: spamDefaults, trustedIpHeader: 'x-forwarded-for' }), formSubmissionConditions()] } },
  ```

## Integrations

A form can send each answer to other services: **Slack**, **Discord**, **Mailchimp**, **Brevo**, **HubSpot**, or any address with a **Webhook** (Zapier, Make, n8n, your own server). It is on when `forms` is on. It adds a field, a global and two hidden collections, so create a migration (`pnpm payload migrate:create`) before you deploy.

### Set it up (editors)

1. Open the form (or the Form block on a page). In its settings, open **Integrations** and click **Add integration**.
2. The first time, click **Connect Slack** (or the other service). An admin pastes the key there once, with the steps on the screen. Every form can then use it.
3. Choose the options, for example the Mailchimp audience. Under **What goes where** the form's fields are matched for you: change a line only when it is wrong.
4. Click **Send a test**. You see the service's real answer.

- **When to send:** with a tick box in the form, an integration can send only the answers where it is ticked. Use it for a newsletter.
- **A form on a page** sends to a new integration after you publish the page, like its other settings.
- **Mailchimp** asks new people to confirm by email first (you can turn that off). A person who unsubscribed is never subscribed again without confirming.
- **Webhook:** paste the address in the form. To sign requests or add headers, save the webhook under **Form integrations** instead, and choose it in the form.

### See what was sent

A submission shows **Sent to**, with each service, its status and the service's own error text. **Send again** sends it once more, with the form's settings of now. The list of submissions has the same in its **Sent to** column (add it under Columns when your site sets its own columns).

- A visitor never waits for a service. Sending starts after the answer is stored.
- When a service is busy or down (no connection, 429, 5xx), the site tries again after 30 seconds, 2 minutes, 10 minutes, 1 hour and 6 hours. A refused request (a wrong key, a bad address) is not tried again.
- Answers that the spam checks refuse are not stored, so they are not sent.

### Keys

Keys live in the global **Form integrations** (slug `builder-form-integrations`), encrypted with Payload's `secret`. They are never sent to the browser or to AI agents. When the `secret` changes, paste them again.

The server environment works too. A service whose key is set there shows as connected:

| Service | Variable |
|---|---|
| Slack | `SLACK_WEBHOOK_URL` |
| Discord | `DISCORD_WEBHOOK_URL` |
| Mailchimp | `MAILCHIMP_API_KEY` |
| Brevo | `BREVO_API_KEY` |
| HubSpot | `HUBSPOT_ACCESS_TOKEN` (a service key, or the token of an older private app) |

### Options

```ts
websiteBuilder({
  forms: {
    integrations: {
      // Add your own service, or return a shorter list.
      providers: (builtIn) => [...builtIn, crm],
      // Who may open the keys. Default: every admin user.
      settings: { access: ({ req }) => isAdmin(req.user) },
    },
  },
})
```

| Option | Default | |
|---|---|---|
| `providers` | the six services | A list, or a function that gets the built-in ones. |
| `settings` | | `slug`, `access` and `admin` of the global with the keys. |
| `allowPrivateNetworks` | `false` | Webhooks to private, local and cloud metadata addresses are refused, also after a redirect. `true` allows them all; a list allows these host names (they may use `http` too). |
| `shouldSend` | | `({ submission, form, req }) => boolean`. Return false for a submission your own check marked as spam. |
| `timeoutMs`, `maxAttempts` | `10000`, `6` | Longest wait for one request, and the tries of one delivery. |
| `siteUrl` | `serverURL` | The address of links in messages. Without one, messages have no link to the admin. |
| `deliveries` | | `slug` and `attemptsSlug` of the two hidden collections of the log. |

`forms: { integrations: false }` turns it all off.

- **An import or a seed** should not send old answers. Create them with `context: { [SKIP_FORM_INTEGRATIONS_CONTEXT]: true }` (from `payload-canvas`).
- **Several servers** can share the database: each try is claimed there, so only one sends it. When a server stops in the middle of a request, the try is repeated with the same id. Slack and Discord cannot drop such a repeat; the others can.
- **After a restart** the server goes on when Payload starts, which in Next is the first request that uses it. Where no server keeps running (serverless), call `processFormDeliveries(payload)` from a cron job.
- **Files** are sent as links to your private upload collection. Whoever opens one has to be signed in, as before.

### What a webhook gets

```json
{
  "event": "form.submitted",
  "id": "msg_75ebb9cd71e6…",
  "test": false,
  "createdAt": "2026-12-24T11:09:11.725Z",
  "form": { "id": "18", "title": "Contact" },
  "submission": { "id": "32", "url": "https://example.com/admin/collections/form-submissions/32" },
  "page": "https://example.com/contact",
  "answers": { "name": "Ada Lovelace", "email": "ada@example.com", "terms": true },
  "fields": [{ "name": "name", "label": "Your name", "type": "text", "value": "Ada Lovelace" }],
  "files": [{ "field": "cv", "name": "cv.pdf", "url": "https://example.com/api/form-files/file/cv.pdf" }]
}
```

Any 2xx status counts as received. Requests carry `webhook-id` (the same for each try, so you can drop repeats) and `webhook-timestamp`. With a signing secret they also carry `webhook-signature`, as in [Standard Webhooks](https://www.standardwebhooks.com): `v1,` and the base64 HMAC-SHA256 of `<id>.<timestamp>.<body>`. The key is the base64 part after `whsec_`, or the secret as it is without that prefix. Check it with the raw body, and refuse an old timestamp:

```ts
import { createHmac, timingSafeEqual } from 'node:crypto'

const body = await request.text()
const id = request.headers.get('webhook-id')
const time = request.headers.get('webhook-timestamp')
const key = Buffer.from(process.env.WEBHOOK_SECRET.replace('whsec_', ''), 'base64')
const expected = Buffer.from(`v1,${createHmac('sha256', key).update(`${id}.${time}.${body}`).digest('base64')}`)
const given = Buffer.from(request.headers.get('webhook-signature') ?? '')
const valid = given.length === expected.length && timingSafeEqual(given, expected) && Math.abs(Date.now() / 1000 - Number(time)) < 300
```

### Your own service

```ts
import { integrationError, type FormIntegration } from 'payload-canvas/forms'

export const crm: FormIntegration = {
  type: 'crm',
  label: 'Our CRM',
  description: 'Create a lead.',
  credentials: [{ name: 'token', label: 'API token', required: true, env: 'CRM_TOKEN' }],
  options: [{ name: 'team', label: 'Team', type: 'select', choices: [{ label: 'Sales', value: 'sales' }] }],
  // The fields that take answers. `kind` helps the matching.
  targets: [
    { key: 'email', label: 'Email', kind: 'email', required: true },
    { key: 'name', label: 'Name', kind: 'fullName' },
  ],
  async send({ mapped, options, credentials, idempotencyKey, fetch }) {
    const response = await fetch('https://crm.example.com/api/leads', {
      method: 'POST',
      headers: { authorization: `Bearer ${credentials.token}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify({ ...mapped, team: options.team }),
    })
    if (!response.ok) throw await integrationError('Our CRM', response)
    return { detail: 'Created a lead.' }
  },
}
```

- Use the `fetch` it gets: it has the time limit and refuses private addresses.
- `integrationError` puts the service's own words in the log, and tries again on 429 and 5xx. Throw a `FormIntegrationError` to decide yourself (`retry`).
- Return `{ skipped: 'why' }` when an answer is not for the service. `submission` holds every answer, for a service without `targets`.
- `load` on a select option and `loadTargets` read choices from the service. `check` is the **Check connection** button.

## Render forms with your own components

`payload-canvas/forms/react` holds the running form: the answers, the checks (the same messages as the server), the display conditions, the spam values (honeypot, fill time, Turnstile token) and the submission. Your site writes only the field views: label, input, help text and error, in its own markup and controls (shadcn, Base UI or plain HTML).

| Export | Does |
|---|---|
| `formBlockView({ block, props, partAttributes, defaultParts })` | Pure. Everything the Form block component needs: `mode`, `needsForm` (a saved form not chosen yet), `formId`, `fields`, `settings`, the form-wide `parts`, `hasSubmit`, and `savedFieldBlocks` (a saved form's fields as blocks, for the canvas). |
| `<CanvasForm …>` | The `<form>` element with the form's state, the honeypot, and the context the field blocks read. Takes every `useCanvasForm` option, plus `parts`, `variant` (your own look name, for example `"chat"`), `className`, `formProps` (the canvas attributes; `method`, `action` and `encType` for a form that also posts without JavaScript), `renderSent(form)` and `honeypotClassName`. It sets `noValidate` only after hydration. |
| `useCanvasForm(options)` | The same state without markup, for a site that renders its own `<form>` (give it `form.formRef` and `form.submit`, and wrap the fields in `<CanvasFormProvider form={form}>`). |
| `useFormField({ block, props, className, partAttributes })` | One field block: `shown` (false when the answers hide it: render nothing), `preview`, `field`, `id`, `value`, `error`, `onChange`, `note` (its conditions, in a preview) and `classes` (its own part classes, else the form's). |
| `useFormSubmit(label)` | The Submit button block: `label`, `submitting`, `preview`, `failure` (the problems or the message of a refused submission), `siteKey`, `setSpamToken`, `spamReset` and the form-wide `buttonClassName`. |
| `<FormLookProvider parts variant>`, `useFormLook()` | The form-wide looks for fields outside a running form: the form builder's page frame. |
| `initialFormValues`, `formInputProblem`, `formAnswerText`, `formSubmissionBody`, `formRefusal`, `richTextToPlain` | The pure parts, for code of your own. |

`useCanvasForm` options: `formId`, `fields`, `settings`, `preview`; `values` and `onValueChange` (answers kept outside the form, see below); `endpoint` (default `/api/form-submissions`); `getSpamToken` (a Turnstile widget with a promise API, for example `getResponsePromise` of `@marsidev/react-turnstile`), else the token your widget sets with `setSpamToken`; `onSpamReset` (reset your widget after a refused submission: a token works once); `messages` (`connection`, `notLive`, `spamCheck`); `initialResult` (the result of a post without JavaScript); `onSent`.

```tsx
'use client'
import { CanvasForm, formBlockView, useFormField, useFormSubmit } from 'payload-canvas/forms/react'
import type { BlockComponentProps } from 'payload-canvas/react'

export function FormBlock({ block, props, className, attributes, partAttributes, slots, mode }: BlockComponentProps) {
  const view = formBlockView({ block, props, partAttributes })
  if (view.needsForm) return null
  return (
    <CanvasForm formId={view.formId} fields={view.fields} settings={view.settings} parts={view.parts} preview={mode === 'canvas'} className={className} formProps={attributes}>
      {slots.children}
    </CanvasForm>
  )
}

export function FieldBlock(props: BlockComponentProps) {
  const field = useFormField(props)
  if (!field.shown) return null
  return <MyField {...field} attributes={props.attributes} /> // your markup: label, input, help text, error
}

export function SubmitBlock({ props, partAttributes }: BlockComponentProps) {
  const submit = useFormSubmit(props.label)
  return <MySubmitRow {...submit} className={partAttributes?.button?.className ?? submit.buttonClassName} />
}
```

- **Answers kept outside the form:** pass `values` and `onValueChange(name, value)`, for example a chat that asks the same questions and shares the answers with the form. The form reads and checks them; only the form's own fields are sent, so other names in your store stay out of the submission. "Send another" (`form.reset()`) leaves your store alone.
- **Answer values:** text, `true`/`false` for a checkbox or consent box, a list of values for `checkboxes`, a list of `File`s for a file field. With files the submission is multipart form data.
- **The canvas:** with `preview`, nothing is sent and there is no honeypot; `useFormField` gives the default answer, the id `builder-<block id>` and the conditions note.

## Form submissions admin

`formSubmissionsAdmin()` arranges the plugin's submissions for the people who read them:

```ts
import { formSubmissionsAdmin } from 'payload-canvas'

const submissionsAdmin = formSubmissionsAdmin()

formBuilderPlugin({
  formSubmissionOverrides: {
    admin: { ...submissionsAdmin.admin },
    fields: ({ defaultFields }) => submissionsAdmin.fields([...defaultFields /* your fields */]),
  },
})
```

- **List:** the sender (name and email when the form has them) with the start of the message, the form, a **New** badge until someone opens the submission, and the date.
- **Detail:** a table of the form's questions (its field labels) and the answers, checkboxes as Yes or No, email answers as links, files as thumbnails (the `attachments` upload field, option `attachments`, and the plugin's own uploads), the date and the page the form was sent from, and **Reply by email**. The raw `submissionData` stays in a collapsed **Raw data** group.
- Opening a submission as an admin user sets `readAt` once (`context.formSubmissionRead`, so hooks can skip that update).
- `sourceUrl` stores the page on create: the value the form sends, else the `Referer` header. Only site paths and http(s) URLs are kept.
- `submissionSummary(submissionData, formFields)` and `submissionAnswers(formFields, submissionData)` from `payload-canvas/forms` give the same summary and table to your own views (the starter's dashboard widget uses them).
- The new fields need a migration in production: run `pnpm payload migrate:create` when you prepare the release.
- Example submissions for a demo: the starter's `pnpm seed:submissions` adds 12 to the Contact form and 4 to every other form, over the past 3 weeks, some new and some read, one with a file from the media library. It runs once (it looks for its `@example.net` answers) and sends no emails.

## Limits

- A new field starts with its type as its name (`text`, `checkbox`). A second one gets `text2`, and a duplicated or pasted field gets a free name too (`uniqueProps`, scoped to the Form block on pages). Payload itself does not check that names are unique, so a field renamed by hand can still clash; on pages, Publish reports it.
- Forms on pages write the forms collection's other locales only when its fields are localized; otherwise the form holds the default locale's text.
- A Form block in "Use a saved form" mode shows the saved form's own field classes on the site; the canvas preview of it shows only classes the site's CSS has.
- A setting that needs another field (choosing **Redirect** needs a page or a URL) waits until that field has a value, then both save together.
- Labels that the form-builder plugin writes as translation functions show as words from the field name in the builder ("Submit Button Label").
- The AI assistant edits a form's fields, not its settings. It tells people where the settings are.
- **No stored CSS for forms of the Forms collection.** A form's `fields` is a Payload blocks field, so the plugin stores no generated CSS for it (pages store theirs in `<field>Css`). The canvas compiles the Styles panel's classes while you edit, so the preview shows them. The site has only the classes in its own CSS. So a site that renders these forms with its own components needs the width classes (`payload-canvas/forms/widths.css`) and every other class people type in the Styles panel. Use only classes the site's CSS has, or list the extra classes with `@source inline(...)` in the site's CSS. Forms built on a page are not affected: the page's generated CSS has their classes.
