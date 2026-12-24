// What the editor changes on the page around it while it is open.

/** Set on `<html>` while the editor is open. Styles outside the editor read it (the toasts, the page's overscroll). */
export const BUILDER_OPEN_ATTRIBUTE = 'data-builder-open'

/**
 * Payload's admin rules that pair `:has()` with a `*` subject, and what replaces them (`null`:
 * nothing). With such a rule on the page, every DOM change anywhere makes the browser style every
 * element again: on a page of 1,000 blocks, 10 to 20 ms each time the pointer reached another block.
 * A selector that a Payload update changes is no longer found, and the editor is only slower.
 */
export const SLOW_RULES: ReadonlyMap<string, string | null> = new Map([
  // The cursor of a drag in the folder view. The builder never shows that overlay.
  ['body:has(.drag-overlay) *', null],
  // The fields of a row with two or more: the same elements and specificity, without `:has()`.
  ['.field-type.row .row__fields:has(> :nth-child(2)) > *', '.field-type.row .row__fields > :not(:only-child)'],
])

type RuleList = Pick<CSSGroupingRule, 'cssRules' | 'insertRule' | 'deleteRule'>

/** Replaces the slow rules in place, in layers and media queries too. Returns the undo. */
export function replaceSlowRules(sheets: Iterable<RuleList>): () => void {
  const undo: (() => void)[] = []
  const visit = (list: RuleList) => {
    for (let i = 0; i < list.cssRules.length; i++) {
      const rule = list.cssRules[i] as CSSRule & { selectorText?: string; style?: CSSStyleDeclaration }
      if (rule.selectorText === undefined) {
        if ('cssRules' in rule) visit(rule as unknown as RuleList)
        continue
      }
      const replacement = SLOW_RULES.get(rule.selectorText)
      if (replacement === undefined) continue
      const original = rule.cssText
      const body = replacement === null ? '' : (rule.style?.cssText ?? '')
      // An empty rule holds the place of a removed one, so the undo finds every rule by its index.
      list.deleteRule(i)
      list.insertRule(`${replacement ?? '.builder-no-rule'} { ${body} }`, i)
      const at = i
      undo.push(() => {
        list.deleteRule(at)
        list.insertRule(original, at)
      })
    }
  }
  for (const sheet of sheets) {
    try {
      visit(sheet)
    } catch {
      // A stylesheet from another origin: its rules cannot be read.
    }
  }
  return () => {
    for (const step of undo) step()
  }
}

/** Marks the page and replaces the slow rules. Returns the undo. */
export function openBuilderPage(): () => void {
  const restore = replaceSlowRules(document.styleSheets)
  document.documentElement.setAttribute(BUILDER_OPEN_ATTRIBUTE, '')
  return () => {
    document.documentElement.removeAttribute(BUILDER_OPEN_ATTRIBUTE)
    restore()
  }
}
