// The numbers of an A/B test in plain words. Pure, tested. Bayesian: each version's conversion rate
// has a Beta posterior (uniform prior), and "the chance that it is the best" is the chance that its
// rate is above every other version's. Integrated on a grid, so the same counts give the same answer.

export type AbCount = { id: string; label: string; visitors: number; conversions: number }

export type AbVersionResult = AbCount & {
  /** Conversions per visitor, 0 to 1. Null without visitors. */
  rate: number | null
  /** Change of the rate against the first version (0.2 = 20% more). Null for the first and without data. */
  change: number | null
  /** Chance that this version has the highest rate, 0 to 1. */
  best: number
}

/** `none`: no visitors. `early`: too little data. `leading`: one is ahead, not sure yet. `winner`. `same`: no real difference. */
export type AbVerdict = 'none' | 'early' | 'leading' | 'winner' | 'same'

export type AbResults = {
  versions: AbVersionResult[]
  visitors: number
  verdict: AbVerdict
  /** The version ahead, or null. */
  leader: string | null
  /** About how many more visitors the test needs in total. Null when that is not known or not useful. */
  moreVisitors: number | null
  /** One plain sentence for people. */
  sentence: string
}

/** No verdict below these: each version's visitors, and the conversions of all versions together. */
export const AB_MIN_VISITORS = 100
export const AB_MIN_CONVERSIONS = 20
/** A winner needs at least this chance to be the best, and the planned number of visitors. */
export const AB_WINNER_CHANCE = 0.95
/** A test shorter than this never has a winner: weekdays and weekends differ. */
export const AB_MIN_DAYS = 7
/** Above this many visitors per version, a difference that needs far more counts as none. */
const SAME_AFTER = 1000
const SAME_FACTOR = 8

const GRID = 2000

/** ln Γ(x), Lanczos. */
function logGamma(x: number): number {
  const g = [76.1800917294715, -86.5053203294168, 24.0140982408309, -1.23173957245015, 0.00120865097386, -0.000005395239384]
  let sum = 1.000000000190015
  for (let i = 0; i < g.length; i++) sum += g[i]! / (x + i + 1)
  const t = x + 5.5
  return (x + 0.5) * Math.log(t) - t + Math.log((Math.sqrt(2 * Math.PI) * sum) / x)
}

/** Chance per version that its rate is the highest. */
export function chancesToBeBest(counts: ReadonlyArray<Pick<AbCount, 'visitors' | 'conversions'>>): number[] {
  if (counts.length === 0) return []
  if (counts.length === 1) return [1]
  const betas = counts.map(({ visitors, conversions }) => {
    const won = Math.min(Math.max(0, conversions), Math.max(0, visitors))
    const a = 1 + won
    const b = 1 + Math.max(0, visitors) - won
    const mean = a / (a + b)
    return { a, b, mean, sd: Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1))), log: logGamma(a + b) - logGamma(a) - logGamma(b) }
  })
  // The grid covers only where the curves are: a rate of 0.3% needs a fine grid near 0.
  const from = Math.max(0, Math.min(...betas.map((beta) => beta.mean - 9 * beta.sd)))
  const to = Math.min(1, Math.max(...betas.map((beta) => beta.mean + 9 * beta.sd)))
  const step = (to - from) / GRID
  // Midpoints, so neither 0 nor 1 is evaluated.
  const curves = betas.map(({ a, b, log }) => {
    const mass = Array.from({ length: GRID }, (_, i) => {
      const x = from + (i + 0.5) * step
      return Math.exp(log + (a - 1) * Math.log(x) + (b - 1) * Math.log1p(-x))
    })
    const total = mass.reduce((sum, value) => sum + value, 0)
    return mass.map((value) => value / total)
  })
  const below = curves.map((curve) => {
    let sum = 0
    return curve.map((value) => {
      const at = sum + value / 2
      sum += value
      return at
    })
  })
  const chances = curves.map((curve, i) => curve.reduce((sum, value, x) => sum + value * below.reduce((all, other, j) => (j === i ? all : all * other[x]!), 1), 0))
  const total = chances.reduce((sum, chance) => sum + chance, 0)
  return chances.map((chance) => chance / total)
}

/** Visitors each version needs to show a difference between two rates (95% confidence, 80% power). */
export function visitorsNeeded(p1: number, p2: number): number {
  if (p1 === p2) return Infinity
  const z = 1.96 + 0.8416
  return Math.ceil((z ** 2 * (p1 * (1 - p1) + p2 * (1 - p2))) / (p1 - p2) ** 2)
}

/** A round number people read as "about": 37 → 40, 412 → 400, 1260 → 1300. */
export function roundAbout(value: number): number {
  if (value <= 10) return 10
  const unit = 10 ** Math.max(1, Math.floor(Math.log10(value)) - 1 + (value < 1000 ? 1 : 0))
  return Math.max(unit, Math.round(value / unit) * unit)
}

const number = (value: number) => value.toLocaleString('en-AU')

/** 0.0514 → "5.1%". */
export const percentText = (value: number, digits = 1): string => `${(value * 100).toFixed(digits).replace(/\.0+$/, '')}%`

/** 0.2 → "+20%". */
export const changeText = (value: number): string => {
  const rounded = Math.round(value * 100)
  return rounded === 0 ? '0%' : `${rounded > 0 ? '+' : '\u2212'}${number(Math.abs(rounded))}%`
}

/** The chance as people should read it: never 0% or 100%. */
export const chanceText = (value: number): string => (value > 0.99 ? 'over 99%' : value < 0.01 ? 'under 1%' : `${Math.round(value * 100)}%`)

/** The version's name at the start of a sentence, and inside one ("version A"). */
const name = (version: Pick<AbCount, 'label'>) => version.label
const nameInside = (version: Pick<AbCount, 'label'>) => version.label.replace(/^Version (?=[A-D]$)/, 'version ')

/**
 * The results of a test. `days`: how long it has run (null: not known, then the week is not
 * checked). Conversions never count above the visitors.
 */
export function abResults(counts: readonly AbCount[], options: { days?: number | null } = {}): AbResults {
  const clean = counts.map((count) => {
    const visitors = Math.max(0, Math.round(count.visitors))
    return { ...count, visitors, conversions: Math.min(visitors, Math.max(0, Math.round(count.conversions))) }
  })
  const chances = chancesToBeBest(clean)
  const rates = clean.map((count) => (count.visitors > 0 ? count.conversions / count.visitors : null))
  const base = rates[0] ?? null
  const versions = clean.map((count, i): AbVersionResult => {
    const rate = rates[i]!
    return { ...count, rate, change: i === 0 || rate === null || !base ? null : rate / base - 1, best: chances[i]! }
  })
  const visitors = versions.reduce((sum, version) => sum + version.visitors, 0)
  const conversions = versions.reduce((sum, version) => sum + version.conversions, 0)
  const result = (verdict: AbVerdict, sentence: string, extra: Partial<Pick<AbResults, 'leader' | 'moreVisitors'>> = {}): AbResults => ({
    versions,
    visitors,
    verdict,
    leader: null,
    moreVisitors: null,
    sentence,
    ...extra,
  })

  if (visitors === 0) return result('none', 'No visitors yet. The first numbers show soon after someone sees the test.')

  // Too little data: how many more until the smallest version and the conversions reach the minimum.
  const smallest = Math.min(...versions.map((version) => version.visitors))
  const share = Math.max(smallest / visitors, 0.5 / versions.length)
  if (smallest < AB_MIN_VISITORS || conversions < AB_MIN_CONVERSIONS) {
    const forVisitors = Math.max(0, AB_MIN_VISITORS - smallest) / share
    const forConversions = conversions > 0 ? Math.max(0, AB_MIN_CONVERSIONS - conversions) / (conversions / visitors) : 0
    const more = roundAbout(Math.max(forVisitors, forConversions))
    if (conversions === 0 && smallest >= AB_MIN_VISITORS) {
      return result('early', 'Nobody has reached the goal yet. Check that the goal is right, or wait for more visitors.')
    }
    return result('early', `It is too early to say. Wait for about ${number(more)} more visitors.`, { moreVisitors: more })
  }

  const order = versions.toSorted((a, b) => b.best - a.best)
  const [leader, second] = [order[0]!, order[1]]
  if (!second) return result('none', 'The test needs two versions.')
  const needed = visitorsNeeded(leader.rate!, second.rate!)
  const have = Math.min(leader.visitors, second.visitors)
  // More versions, more ways to win by luck: each comparison with the leader needs its own proof.
  const wanted = 1 - (1 - AB_WINNER_CHANCE) / (versions.length - 1)
  const enough = have >= needed
  if (have >= SAME_AFTER && (needed > have * SAME_FACTOR || !Number.isFinite(needed))) {
    return result('same', 'The versions do about the same. Keep the one you like best.', { leader: null })
  }
  const more = enough ? null : roundAbout((needed - have) / share)
  if (enough && leader.best >= wanted) {
    const days = options.days
    if (days !== undefined && days !== null && days < AB_MIN_DAYS) {
      const left = Math.max(1, Math.ceil(AB_MIN_DAYS - days))
      return result('leading', `${name(leader)} is winning, but let the test run for a full week: ${left} more ${left === 1 ? 'day' : 'days'}.`, { leader: leader.id })
    }
    return result('winner', `${name(leader)} wins: ${percentText(leader.rate!)} of its visitors reach the goal, against ${percentText(second.rate!)} for ${nameInside(second)}.`, {
      leader: leader.id,
    })
  }
  if (leader.best < 0.7) {
    return result('leading', `No version is clearly ahead yet.${more === null ? '' : ` Wait for about ${number(more)} more visitors.`}`, { moreVisitors: more })
  }
  return result('leading', `${name(leader)} is winning, but wait for ${more === null ? 'more' : `about ${number(more)} more`} visitors.`, { leader: leader.id, moreVisitors: more })
}
