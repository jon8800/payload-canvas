// The requests integrations make. Server only. An editor types webhook addresses, so every request
// is checked: https only, no private, loopback, link-local or cloud metadata address, also after
// the name is looked up (the socket connects to the checked address, so a name cannot change
// between the check and the connection) and after every redirect. With a time limit and a size limit.

import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'

import { FormIntegrationError, type IntegrationFetch } from './types'

const blocked4 = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked4.addSubnet(address, prefix, 'ipv4')
}
/** Global unicast only (2000::/3), without the ranges that carry or stand for other addresses. */
const public6 = new BlockList()
public6.addSubnet('2000::', 3, 'ipv6')
const blocked6 = new BlockList()
for (const [address, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  blocked6.addSubnet(address, prefix, 'ipv6')
}

/** True for an address on the public internet. Everything else is refused, also what is not an address. */
export function isPublicAddress(address: string): boolean {
  const plain = address.replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  const version = isIP(plain)
  if (version === 4) return !blocked4.check(plain, 'ipv4')
  // An IPv4 address inside IPv6 (::ffff:10.0.0.1) is outside 2000::/3, so it is refused too.
  return version === 6 && public6.check(plain, 'ipv6') && !blocked6.check(plain, 'ipv6')
}

/** `true`: every address. A list: these host names (exact) may be private and use http. */
export type PrivateNetworkOption = boolean | readonly string[]

const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()

const allowsPrivate = (host: string, option: PrivateNetworkOption | undefined) =>
  option === true || (Array.isArray(option) && option.some((name) => name.toLowerCase() === host))

const privateMessage = (host: string) => `${host} is an address inside a private network. Use a public web address.`

/** Why an address may not be called, or null. The looked-up address is checked again when connecting. */
export function urlProblem(value: string | URL, allowPrivate?: PrivateNetworkOption): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return 'This is not a web address. It starts with https://.'
  }
  const host = hostOf(url)
  const free = allowsPrivate(host, allowPrivate)
  if (url.protocol !== 'https:' && !(free && url.protocol === 'http:')) return 'Use an address that starts with https://.'
  if (url.username || url.password) return 'Leave the user name and password out of the address.'
  if (free) return null
  if (isIP(host)) return isPublicAddress(host) ? null : privateMessage(host)
  if (host === 'localhost' || /\.(localhost|local|internal|home\.arpa)$/.test(host) || !host.includes('.')) return privateMessage(host)
  return null
}

type Lookup = (host: string, options: { all: true }, done: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void

/** A DNS lookup for the socket that fails when any answer is not public. */
function guardedLookup(free: boolean, lookup: Lookup): LookupFunction {
  return (host, options, done) => {
    lookup(host, { all: true }, (error, addresses) => {
      const answer = done as (error: Error | null, address?: string | LookupAddress[], family?: number) => void
      if (error) return answer(error)
      if (!free && (addresses.length === 0 || addresses.some((item) => !isPublicAddress(item.address)))) {
        return answer(new FormIntegrationError(privateMessage(host), { retry: false }))
      }
      if (options.all) return answer(null, addresses)
      return answer(null, addresses[0]!.address, addresses[0]!.family)
    })
  }
}

export type GuardedFetchOptions = {
  allowPrivate?: PrivateNetworkOption
  /** Longest time for one request, with its redirects. Default 10 seconds. */
  timeoutMs?: number
  signal?: AbortSignal
  /** For tests. */
  lookup?: Lookup
}

const MAX_BODY = 2 * 1024 * 1024
const MAX_REDIRECTS = 3
const REDIRECTS = new Set([301, 302, 303, 307, 308])

type Answer = { status: number; headers: Headers; body: Buffer }

function requestOnce(url: URL, init: { method: string; headers: Headers; body: Buffer | null; signal: AbortSignal }, options: GuardedFetchOptions): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'http:' ? http : https
    const headers = Object.fromEntries(init.headers)
    if (init.body) headers['content-length'] = String(init.body.byteLength)
    const request = client.request(
      url,
      {
        method: init.method,
        headers: { 'user-agent': 'payload-canvas', accept: '*/*', ...headers, 'accept-encoding': 'identity' },
        lookup: guardedLookup(allowsPrivate(hostOf(url), options.allowPrivate), options.lookup ?? (dnsLookup as Lookup)),
        // A connection of its own: a kept one was not checked for this request.
        agent: false,
        signal: init.signal,
      },
      (response) => {
        const chunks: Buffer[] = []
        let size = 0
        const finish = () => {
          const out = new Headers()
          for (const [name, value] of Object.entries(response.headers)) for (const item of Array.isArray(value) ? value : [value]) if (item !== undefined) out.append(name, item)
          resolve({ status: response.statusCode ?? 0, headers: out, body: Buffer.concat(chunks) })
        }
        response.on('data', (chunk: Buffer) => {
          size += chunk.byteLength
          if (size <= MAX_BODY) return void chunks.push(chunk)
          // Enough to read an error; nobody needs a longer answer.
          response.destroy()
          finish()
        })
        response.on('end', finish)
        response.on('error', reject)
      },
    )
    request.on('error', reject)
    request.end(init.body ?? undefined)
  })
}

const NETWORK_TEXT: Record<string, string> = {
  ENOTFOUND: 'the address does not exist',
  EAI_AGAIN: 'the address could not be looked up',
  ECONNREFUSED: 'the connection was refused',
  ECONNRESET: 'the connection was closed',
  EPIPE: 'the connection was closed',
  ETIMEDOUT: 'it did not answer in time',
  EHOSTUNREACH: 'it cannot be reached',
  ENETUNREACH: 'it cannot be reached',
}

/** A connection problem in plain words. Never holds the path or query of the address (they can be secret). */
function networkError(error: unknown, host: string, timedOut: boolean, timeoutMs: number): FormIntegrationError {
  if (error instanceof FormIntegrationError) return error
  if (timedOut) return new FormIntegrationError(`${host} did not answer within ${Math.round(timeoutMs / 1000)} seconds.`, { retry: true })
  const codes = error instanceof AggregateError ? error.errors : [error]
  const code = codes.map((item) => (item as NodeJS.ErrnoException | null)?.code).find(Boolean) ?? ''
  return new FormIntegrationError(`Could not connect to ${host}: ${NETWORK_TEXT[code] ?? 'the connection failed'}${code ? ` (${code})` : ''}.`, { retry: true })
}

/** The checked `fetch`. Follows up to 3 redirects; another host gets only the content type, never keys or signatures. */
export function guardedFetch(options: GuardedFetchOptions = {}): IntegrationFetch {
  const timeoutMs = options.timeoutMs ?? 10_000
  return async (input, init = {}) => {
    const first = new Request(input, { ...init, signal: undefined })
    let url = new URL(input)
    let method = first.method
    let headers = new Headers(first.headers)
    let body = init.body === undefined || init.body === null ? null : Buffer.from(await first.arrayBuffer())
    const timeout = AbortSignal.timeout(timeoutMs)
    const signal = AbortSignal.any([timeout, ...(options.signal ? [options.signal] : []), ...(init.signal ? [init.signal] : [])])
    for (let hop = 0; ; hop++) {
      const problem = urlProblem(url, options.allowPrivate)
      if (problem) throw new FormIntegrationError(hop === 0 ? problem : `The address sends to another one that is not allowed. ${problem}`, { retry: false })
      let answer: Answer
      try {
        answer = await requestOnce(url, { method, headers, body, signal }, options)
      } catch (error) {
        throw networkError(error, hostOf(url), signal.aborted, timeoutMs)
      }
      const location = answer.headers.get('location')
      if (REDIRECTS.has(answer.status) && location) {
        if (hop >= MAX_REDIRECTS) throw new FormIntegrationError(`${hostOf(url)} redirects too many times.`, { retry: false })
        const next = URL.canParse(location, url) ? new URL(location, url) : null
        if (!next) throw new FormIntegrationError(`${hostOf(url)} redirects to an address that is not valid.`, { retry: false })
        if (next.origin !== url.origin) {
          const type = headers.get('content-type')
          headers = new Headers(type ? { 'content-type': type } : {})
        }
        if (answer.status === 303 || ((answer.status === 301 || answer.status === 302) && method === 'POST')) {
          method = 'GET'
          body = null
          headers.delete('content-type')
        }
        url = next
        continue
      }
      const empty = answer.status === 204 || answer.status === 205 || answer.status === 304
      return new Response(empty ? null : new Uint8Array(answer.body), { status: answer.status, headers: answer.headers })
    }
  }
}

/** The text with every secret value replaced. Also the parts of a secret address (its path). */
export function redact(text: string, secrets: Iterable<string>): string {
  const parts = new Set<string>()
  for (const secret of secrets) {
    if (secret.length < 6) continue
    parts.add(secret)
    if (/^https?:/i.test(secret) && URL.canParse(secret)) {
      const { pathname, search } = new URL(secret)
      if (pathname.length > 6) parts.add(pathname)
      for (const piece of pathname.split('/')) if (piece.length >= 16) parts.add(piece)
      if (search.length > 6) parts.add(search)
    }
    for (const line of secret.split(/\r?\n/)) {
      const value = line.slice(line.indexOf(':') + 1).trim()
      if (value.length >= 6) parts.add(value)
      // "Bearer <token>": the token alone too.
      const last = value.split(/\s+/).at(-1)!
      if (last.length >= 8) parts.add(last)
    }
  }
  let out = text
  for (const part of [...parts].toSorted((a, b) => b.length - a.length)) out = out.replaceAll(part, '•••')
  return out
}
