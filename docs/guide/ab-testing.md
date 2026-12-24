# A/B tests

Show some visitors another version of a block or a section, and see which one works better. It is on by default. Pages stay static, at one address, with no cookies and no other service.

## Make a test

1. Select a block or a section, open its menu and choose **Test another version**. It becomes version A, and a copy becomes version B.
2. Change one thing in version B, for example the headline. The small **A | B** switch on the canvas shows the other version. Layers lists both.
3. Select the test. Choose **What counts as a success?**
4. Press **Start test**. This publishes the page.

Test one idea at a time. When the headline and the picture both change, you cannot tell which one helped.

**What counts as a success**

| Goal | Counts when a visitor |
|---|---|
| Click a link or button in the test | clicks any link or button in the version they see (tabs and arrows do not count) |
| Click a block you choose | clicks that block. A block inside the test counts in every version |
| Send a form on this page | sends a form and it is accepted |
| Visit a page | opens that page later, by a link or with a new page load |
| Custom event | does what your site reports with `trackGoal` ([below](#custom-goals)) |

Each visitor counts once as a visitor, when the test comes on their screen, and at most once as a success.

A test can have up to four versions (**Add version**). **Visitors per version** sets the split. A change of the split moves only new visitors: the others keep their version.

## Read the result

Select the test. One sentence says what the numbers mean, for example "Version B is winning, but wait for about 400 more visitors." Under it, each version has its visitors, its rate, the change against version A, and the chance that it is the best.

A version is called the winner only when all of this is true:

- each version has at least 100 visitors, and the test has at least 20 successes,
- it had enough visitors for a difference of this size,
- its chance to be the best is at least 95% (more with three or four versions),
- the test ran for a full week, because weekdays and weekends differ.

Then press **Use version B** (or **Use this version** under any version). Its blocks take the place of the test, as one step you can undo. Publish the page.

- **Stop test** shows version A to everyone again. The numbers stay.
- **Reset numbers** starts from zero. Do this after you change a version of a running test: the old and the new numbers do not belong together. The editor warns you about such a change.
- **Preview** opens the page with one version, for you only: `?ab=<test>:b`. It does not count. In a draft preview these links also work before the start.
- **A/B tests** in the admin lists every test with its page, status and result. A finished test keeps its numbers there after it left the page.

Editors without design rights ([content mode](./editor.md)) see the results and change texts in the versions. They cannot start, stop or change a test.

## What visitors get

- The page's HTML holds every version. A small inline script picks one before the browser paints, so nothing flashes or jumps. The choice stays in the browser's local storage.
- The other versions load no pictures, videos or fonts, and run no scripts, popups or animations. The code of the blocks they use can load ahead, at low priority.
- Search engines and visitors without JavaScript get version A.
- Pages without a running test get nothing extra. While a test counts page visits or custom goals, every page loads one cached file of about 0.5 KB.
- When local storage is blocked, the visitor sees version A and does not count.

Not counted: people signed in to the admin, previews, bots.

## Privacy

The browser sends the test, the version, and "seen" or "success" (with the minute it was seen). No visitor id, no address, no page history. The server stores one number per test, version and day. It writes no visitor data to its logs.

The version is stored in the visitor's browser. Whether you need consent for that depends on your law. With `consent: true`, visitors see version A, and nothing is stored or counted, until your site says so:

```ts
import { setAbTestConsent } from 'payload-canvas/react'

setAbTestConsent(true) // after your consent banner. false forgets everything again
```

It takes effect on the next page load.

## Setup

`websiteBuilder({ abTests })`:

| Option | Default | |
|---|---|---|
| `abTests: false` | | Removes the blocks, the collections and the endpoints |
| `consent` | `false` | Wait for `setAbTestConsent(true)` |
| `respectDoNotTrack` | `false` | Visitors with Do Not Track or Global Privacy Control see version A and do not count |
| `analytics` | `false` | Tell Google Analytics and others which version a visitor sees ([below](#google-analytics)) |
| `trustedIpHeader` | none | `x-forwarded-for`, `x-real-ip` or `cf-connecting-ip`, set by your proxy. Limits how much one address can count. The address is never stored |
| `slug`, `countsSlug` | `builder-ab-tests`, `builder-ab-counts` | The two collections |
| `admin` | | Merged into the list's `admin` options, for example `group` |

The two collections need a migration in production, like any new collection.

`BuilderHead` in the site's `<head>` includes the file that counts goals on other pages. A layout that uses `ThemeStyle` and `ClassesStyle` itself adds `AbTestScript`:

```tsx
import { AbTestScript, ClassesStyle, ThemeStyle } from 'payload-canvas/react/server'

<head>
  <ThemeStyle payload={payload} />
  <ClassesStyle payload={payload} />
  <AbTestScript payload={payload} />
</head>
```

`loadLayoutData` (and `BuilderPage`) turns tests on. A layout rendered without it shows version A.

### Custom goals

Choose the goal **Custom event** and give it a name. Then report it from any page of the site:

```ts
import { trackGoal } from 'payload-canvas/react'

trackGoal('signup')
```

Without a bundler: `(window.abTestGoals = window.abTestGoals || []).push('signup')`.

Forms made with `payload-canvas/forms/react` report themselves. For a form of your own that sends with JavaScript, use a custom event.

### Google Analytics

With `analytics: true`, each page view with a test on screen adds this to `window.dataLayer`:

```js
{ event: 'ab_test', ab_test: 'Shorter headline', ab_version: 'B' }
```

The same data comes as a `payload-canvas:ab-test` event on `window` (`event.detail`).

### Content Security Policy

The two inline scripts are always the same text, so a strict `script-src` can allow them by hash:

```ts
import { AB_TEST_SCRIPT_HASHES } from 'payload-canvas/react/server'

const scriptSrc = ["'self'", ...AB_TEST_SCRIPT_HASHES.map((hash) => `'${hash}'`)].join(' ')
```

The hashes change only when the package changes the scripts. If the policy blocks them, everyone sees version A and nothing counts.

### Your own components in a test

A component inside a running test gets `lazy: true`. The visitor may never see this version, so load nothing ahead: `loading="lazy"` on images, no `priority`, no `preload()`. The built-in blocks do this themselves.

The test adds no box to the layout (`display: contents`). Inside a parent that spaces its children with margins (`space-y-4`, `divide-y`) it is one box: put several blocks in a Stack before you test them there.

### AI and MCP

The assistant and the MCP tools can make a test, read it and keep a version: `createAbTest`, `getAbTestResults`, `pickAbTestWinner`. Agents start one with `applyOperations` (`status: 'running'` on the test block) and publish the page. The assistant in the editor cannot publish: press **Start test**.

## Limits

- A block with its own `<noscript>` (some embed codes) does not belong in version A: visitors of the other versions then load the part of version A after it, hidden.
- One test cannot sit inside another. Fields inside a form cannot be tested: test the whole form. Each version of a form built on the page is a form of its own, with its own submissions.
- Tests need the builder's JSON layout. A collection that edits its own Payload `blocks` field has none.
- Numbers show after a few seconds: each server collects them in memory and adds them to the database together. Several servers can count at once.
- The count endpoint is public, like any website statistics. It checks the test and the version, ignores other sites and bots, and has limits, but someone who tries can still add false numbers.
- A visitor with two browsers counts twice.
