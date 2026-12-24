// How an AI agent rebuilds a page from another platform (Webflow, Framer, WordPress, Shopify, a
// Figma export, a screenshot) as builder blocks. One text for the MCP tool `getTransferGuide` and
// for the skill file `npx payload-canvas skill` writes. No imports: the CLI loads it alone.

export const TRANSFER_GUIDE = `Rebuild an existing page as builder blocks. The result must look like the source, and an editor must be able to change every text, picture and link in it. Copy the design, not the markup: one clean block per thing a person would edit, never a copy of the source's nested divs.

Only transfer pages the user owns or may copy. Say so once if it is unclear.

## 1. Look at the source
- Open it in a browser when you have one. Take full-page screenshots at 1440 px and 390 px wide, and scroll to the end first so lazy pictures load. Without a browser, fetch the HTML and its CSS, or work from the screenshots the user gives you, and say that details are estimates.
- Read the computed styles of what repeats: body text, each heading size, link, button, card, section padding, container width, gaps, corner radius, colours, shadows, fonts. Round to the closest step of the site's scale.
- Note what moves or opens: menus, tabs, accordions, carousels, popups, hover effects, entrance animations.
- Write a list of the page's sections in order, each with its purpose, its layout at both widths, and its exact text, pictures and links. Never invent, shorten or improve copy. Missing text stays missing: ask.

## 2. Look at this site
- Call listBlocks for the collection once, and listSections. Read the \`guide\`, the theme (colours, fonts), variables, schemes and classes in the result.
- Decide with the user how the design arrives:
  - The site is new: set the theme first (the theme global: colours, fonts, corner radius, colour schemes for dark sections), then use theme classes such as bg-background and text-primary everywhere.
  - The site has a design already: keep its theme and take over only layout and content. Do not change the theme of a live site without a yes: it changes every page.

## 3. Bring the pictures
- Upload each picture once with uploadMedia, from its largest version (take the biggest candidate of srcset, and drop resize parameters). Write real alt text: what the picture shows. Reuse the returned id.
- SVGs come over exactly with uploadSvg: { "name": "Globe icon", "url": "https://…/globe.svg" }, or "code" instead of "url". Find them all: inline <svg>, <img src="….svg">, CSS backgrounds, <use> sprites (put the symbol's shapes into the code) and icon fonts (take the same icon as SVG from the icon project).
  - A logo or an illustration, with one colour or many: an image block with the returned id. When it uses currentColor, pass \`color\`: the colour it has on the source page.
  - An icon of one colour: an icon block with the returned id as "image", and its size and colour as classes ("size-8 text-primary"). Use an icon of the site's own set ("name") only when it is the same icon. Do not settle for one that is merely close.
  - Upload each different SVG once and reuse its id. A background picture is an image block placed first in a stack with "relative isolate", "absolute inset-0 -z-10 size-full object-cover". A colour over it is an empty stack between the two, "absolute inset-0 -z-10 bg-black/50".
- Decorative shapes (waves, blobs, gradient lines) are empty blocks with attrs.ariaHidden, a height and a background: a gradient class, or an SVG data address in a CSS variable (attrs.style {"--wave": "url(...)"}) with "bg-(image:--wave) bg-cover".

## 4. Build one section at a time
- Use a section from listSections when it fits, and replace its content. Otherwise insert one tree per section with applyOperations: a stack with props.as "section" and a label ("Hero", "Pricing"), an inner stack for the container width, then the content.
- Map things to the block that does the job:
  heading -> heading (level 1 once, then no level left out) | paragraph -> text, or richText when it has bold, links or lists | button -> button | clickable card -> link with blocks inside | bullet list -> list | FAQ -> accordion | tabs -> tabs | slider -> carousel | logo strip that moves -> marquee | modal -> popup | video -> video, or embed for a player of another site | contact form -> the form block (the form tools make its fields) | list of posts or products -> collectionList bound to the collection, never typed copies.
- Styles are Tailwind classes, mobile first: write the 390 px layout, then md: and lg: for the wider one. Use grid or flex with gap, never margins to line things up. Use scale steps (py-20, text-4xl, max-w-6xl); an arbitrary value ([37px]) only when the design depends on it.
- Three or more equal cards: build one, check it, then copy it, so they match.
- Hover effects: hover: classes, group and group-hover: for a card that changes as a whole, with "transition duration-200". Entrance animations: the block's motion. Skip effects that only decorate.
- The header and footer belong to the site, not to the page. Tell the user if they differ. A hero of 100vh in the source sits under the site's own header here: take the header's measured height off (69 px: min-h-[calc(100svh-69px)]).
- Blocks and parts start without classes over MCP: copy defaultClassName from listBlocks where you want the usual look (a popup's close button, a form's fields). On a form field, a part's classes replace the ones the form gives that part: send the full list.
- Links to other pages of the old site: point them at the matching page here (a reference, not a URL). List the ones that have no page yet.

## 5. Compare and correct
- After each section, look at the draft (getPreviewUrl) at 1440 px and 390 px next to the source. Check in this order: missing content, order, widths and columns, spacing, type sizes and line breaks, colours, then small things. Correct, look again. Two rounds per section are normal.
- Nothing may scroll sideways at 390 px.
- Call validateLayout at the end and fix what it lists. It does not list links that still go to "#": name them yourself.
- To read the page's other fields again, pass draft: true to findDocument. Without it you get the published values, which are empty on a new page.

## 6. Finish
- Take over the page title, description and share picture (the document's meta fields) and the address (slug). If the address changes, say that a redirect is needed.
- Leave the page as a draft. Give the user the editor link and a short list: what differs from the source and why, what needs an answer, which links have no page. The "Check the page" button in the builder finds the rest.
`

/** The skill file for Claude Code and other agents that read skills. */
export const TRANSFER_SKILL = `---
name: transfer-page
description: Rebuild a page from any platform (Webflow, Framer, WordPress, Shopify, Figma, a live URL or a screenshot) as Payload Canvas blocks, over the site's MCP server. Use when the user asks to copy, move, migrate, import or recreate a page or a design in this site.
---

# Transfer a page into Payload Canvas

You need the site's MCP tools (listBlocks, applyOperations, uploadMedia, …). When they are missing, tell the user to connect the site: the Assistant panel of the builder shows the command (link icon).

${TRANSFER_GUIDE}`
