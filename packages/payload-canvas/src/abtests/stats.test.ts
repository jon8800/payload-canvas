import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { AB_MIN_CONVERSIONS, AB_MIN_VISITORS, abResults, chancesToBeBest, chanceText, changeText, percentText, roundAbout, visitorsNeeded } from './stats'

const test = (...pairs: Array<[number, number]>) => pairs.map(([visitors, conversions], i) => ({ id: `v${i}`, label: `Version ${'ABCD'[i]}`, visitors, conversions }))
const near = (actual: number, expected: number, by = 0.002) => assert.ok(Math.abs(actual - expected) < by, `${actual} is not near ${expected}`)

/** A small seeded generator, so the simulations give the same answer on every run. */
function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** ln of (n - 1)! */
function lnGamma(n: number): number {
  let sum = 0
  for (let i = 2; i < n; i++) sum += Math.log(i)
  return sum
}

const lnBeta = (x: number, y: number) => lnGamma(x) + lnGamma(y) - lnGamma(x + y)

/** The exact chance that Beta(a2,b2) > Beta(a1,b1) for whole numbers (Evan Miller's sum), as a check. */
function exactChance(a: [number, number], b: [number, number]): number {
  const [a1, b1] = [a[1] + 1, a[0] - a[1] + 1]
  const [a2, b2] = [b[1] + 1, b[0] - b[1] + 1]
  let total = 0
  for (let i = 0; i < a2; i++) total += Math.exp(lnBeta(a1 + i, b2 + b1) - Math.log(b2 + i) - lnBeta(1 + i, b2) - lnBeta(a1, b1))
  return total
}

describe('chancesToBeBest', () => {
  it('matches the exact formula for two versions', () => {
    for (const [a, b] of [
      [[1000, 100], [1000, 120]],
      [[50, 3], [60, 9]],
      [[20000, 60], [20000, 85]],
      [[10, 0], [10, 10]],
    ] as Array<[[number, number], [number, number]]>) {
      near(chancesToBeBest(test(a, b))[1]!, exactChance(a, b))
    }
  })
  it('is even without data and always adds up to 1', () => {
    for (const chance of chancesToBeBest(test([0, 0], [0, 0], [0, 0]))) near(chance, 1 / 3)
    near(chancesToBeBest(test([500, 20], [400, 30], [450, 18], [470, 25])).reduce((a, b) => a + b, 0), 1, 1e-9)
  })
  it('handles huge counts', () => {
    const [a, b] = chancesToBeBest(test([5_000_000, 100_000], [5_000_000, 101_500]))
    assert.ok(b! > 0.999 && a! < 0.001)
  })
})

describe('abResults', () => {
  it('says nothing about a winner without enough data', () => {
    assert.equal(abResults(test([0, 0], [0, 0])).verdict, 'none')
    // 0 of 20 against 9 of 20 looks like a landslide. It is not data.
    const early = abResults(test([20, 0], [20, 9]))
    assert.equal(early.verdict, 'early')
    assert.equal(early.leader, null)
    assert.match(early.sentence, /too early.*about \d+ more visitors/)
    assert.equal(abResults(test([AB_MIN_VISITORS - 1, 1], [5000, 900])).verdict, 'early')
    assert.equal(abResults(test([400, 1], [400, AB_MIN_CONVERSIONS - 2])).verdict, 'early')
  })
  it('points at the goal when nobody converts', () => {
    assert.match(abResults(test([500, 0], [500, 0])).sentence, /Check that the goal is right/)
  })
  it('names the leader and how long to wait', () => {
    const result = abResults(test([600, 48], [600, 66]))
    assert.equal(result.verdict, 'leading')
    assert.equal(result.leader, 'v1')
    assert.match(result.sentence, /^Version B is winning, but wait for about [\d,]+ more visitors\.$/)
  })
  it('names a winner with enough data, but not in the first week', () => {
    const counts = test([4000, 200], [4000, 280])
    assert.equal(abResults(counts, { days: 14 }).verdict, 'winner')
    assert.equal(abResults(counts, { days: 14 }).sentence, 'Version B wins: 7% of its visitors reach the goal, against 5% for Version A.')
    const young = abResults(counts, { days: 2.5 })
    assert.equal(young.verdict, 'leading')
    assert.match(young.sentence, /full week: 5 more days/)
  })
  it('says when there is no difference', () => {
    assert.equal(abResults(test([9000, 450], [9000, 452])).verdict, 'same')
    assert.equal(abResults(test([9000, 450], [9000, 450])).verdict, 'same')
  })
  it('gives the change against version A and never counts more conversions than visitors', () => {
    const { versions } = abResults(test([100, 10], [100, 15], [100, 300]))
    assert.equal(versions[0]!.change, null)
    near(versions[1]!.change!, 0.5)
    assert.equal(versions[2]!.rate, 1)
  })
  it('rarely names a winner between equal versions, checked every day for four weeks', () => {
    const random = seeded(42)
    let wrong = 0
    const runs = 400
    for (let run = 0; run < runs; run++) {
      const counts = test([0, 0], [0, 0])
      for (let day = 1; day <= 28; day++) {
        for (const count of counts) {
          for (let i = 0; i < 150; i++) {
            count.visitors++
            if (random() < 0.05) count.conversions++
          }
        }
        if (abResults(counts, { days: day }).verdict === 'winner') {
          wrong++
          break
        }
      }
    }
    assert.ok(wrong / runs < 0.1, `${wrong} of ${runs} equal tests named a winner`)
  })
  it('finds a real difference', () => {
    const random = seeded(7)
    let right = 0
    for (let run = 0; run < 100; run++) {
      const counts = test([0, 0], [0, 0])
      for (const [i, rate] of [0.05, 0.08].entries()) {
        for (let n = 0; n < 4000; n++) {
          counts[i]!.visitors++
          if (random() < rate) counts[i]!.conversions++
        }
      }
      const result = abResults(counts, { days: 28 })
      if (result.verdict === 'winner' && result.leader === 'v1') right++
    }
    assert.ok(right >= 95, `${right} of 100`)
  })
})

describe('texts', () => {
  it('rounds for people', () => {
    assert.deepEqual([3, 37, 412, 1260, 23_400].map(roundAbout), [10, 40, 400, 1300, 23_000])
    assert.equal(percentText(0.0514), '5.1%')
    assert.equal(percentText(0.05), '5%')
    assert.equal(changeText(0.204), '+20%')
    assert.equal(changeText(-0.1), '\u221210%')
    assert.equal(chanceText(0.9999), 'over 99%')
    assert.equal(chanceText(0), 'under 1%')
    assert.equal(chanceText(0.5), '50%')
    assert.equal(visitorsNeeded(0.05, 0.05), Infinity)
    near(visitorsNeeded(0.05, 0.07), 2210, 10)
  })
})
