// Colour maths for the contrast check: WCAG contrast and the nearest colour that passes. Pure.

/** sRGB 0 to 255 and alpha 0 to 1. */
export type Rgba = { r: number; g: number; b: number; a: number }

const channel = (value: number) => {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

const luminance = ({ r, g, b }: Rgba) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)

/** The WCAG contrast ratio of two opaque colours, 1 to 21. */
export function contrast(a: Rgba, b: Rgba): number {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** `top` painted over the opaque colour `under`. */
export function over(top: Rgba, under: Rgba): Rgba {
  const mix = (x: number, y: number) => x * top.a + y * (1 - top.a)
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1 }
}

type Lab = { l: number; a: number; b: number }

function toLab(color: Rgba): Lab {
  const [r, g, b] = [channel(color.r), channel(color.g), channel(color.b)]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s }
}

const gamma = (value: number) => {
  const c = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, c)) * 255)
}

function fromLab({ l, a, b }: Lab): Rgba {
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return {
    r: gamma(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    g: gamma(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    b: gamma(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
    a: 1,
  }
}

/** How different two colours look (distance in Oklab). About 0.02 is just visible. */
export function distance(a: Rgba, b: Rgba): number {
  const [x, y] = [toLab(a), toLab(b)]
  return Math.hypot(x.l - y.l, x.a - y.a, x.b - y.b)
}

export const hex = ({ r, g, b }: Rgba): string => `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

/** The closest shade of `color` that reaches `ratio` on `background`: the same hue, darker or lighter. */
export function shadeWithContrast(color: Rgba, background: Rgba, ratio: number): Rgba | null {
  const lab = toLab(color)
  let best: { step: number; color: Rgba } | null = null
  for (const target of [0, 1]) {
    for (let step = 1; step <= 50; step++) {
      const t = step / 50
      // The colour fades out with the lightness, or a very light shade would leave the sRGB range.
      const candidate = fromLab({ l: lab.l + (target - lab.l) * t, a: lab.a * (1 - t), b: lab.b * (1 - t) })
      if (contrast(candidate, background) < ratio) continue
      const size = Math.abs(target - lab.l) * t
      if (!best || size < best.step) best = { step: size, color: candidate }
      break
    }
  }
  return best?.color ?? null
}

/**
 * How far a replacement is from the text's colour. A correction makes the text lighter or darker;
 * another tint changes the design (teal instead of grey), so it counts three times.
 */
function shift(from: Rgba, to: Rgba): number {
  const [x, y] = [toLab(from), toLab(to)]
  return Math.hypot(x.l - y.l, 3 * (x.a - y.a), 3 * (x.b - y.b))
}

/** Further than this, a theme colour no longer looks like a small correction of the text's colour. */
const NEAR = 0.3

/**
 * The colour to use instead: the theme colour that passes and looks closest, else a shade of the
 * same colour. `name` is the token, or a hex value.
 */
export function readableColor(color: Rgba, background: Rgba, ratio: number, tokens: readonly { name: string; color: Rgba }[]): { name: string; color: Rgba; token: boolean } | null {
  const passing = tokens
    .filter((t) => t.color.a === 1 && contrast(t.color, background) >= ratio)
    .map((t) => ({ ...t, distance: shift(color, t.color) }))
    .toSorted((a, b) => a.distance - b.distance)[0]
  if (passing && passing.distance <= NEAR) return { name: passing.name, color: passing.color, token: true }
  const shade = shadeWithContrast(color, background, ratio)
  if (shade) return { name: hex(shade), color: shade, token: false }
  return passing ? { name: passing.name, color: passing.color, token: true } : null
}
