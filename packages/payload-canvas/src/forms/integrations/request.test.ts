// The guarded fetch against a real local server, with a DNS lookup of the test's own.

import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, describe, it } from 'node:test'

import { guardedFetch, isPublicAddress, redact, urlProblem, type GuardedFetchOptions } from './request'
import { FormIntegrationError, integrationError, retryAfterMs } from './types'

let server: http.Server
let port: number
const seen: Array<{ method?: string; url?: string; headers: http.IncomingHttpHeaders; body: string }> = []

before(async () => {
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body })
      const to = (status: number, location: string) => res.writeHead(status, { location }).end()
      if (req.url === '/slow') return
      if (req.url === '/to-metadata') return to(302, 'http://169.254.169.254/latest/meta-data/')
      if (req.url === '/to-other') return to(307, `http://other.test:${port}/end`)
      if (req.url === '/to-get') return to(302, '/end')
      if (req.url === '/loop') return to(307, '/loop')
      if (req.url === '/none') return void res.writeHead(204).end()
      if (req.url === '/big') return void res.end(Buffer.alloc(3 * 1024 * 1024, 97))
      res.end('ok')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})
after(() => {
  server.closeAllConnections()
  server.close()
})

const lookup: GuardedFetchOptions['lookup'] = (_host, _options, done) => done(null, [{ address: '127.0.0.1', family: 4 }])
const open = (options: GuardedFetchOptions = {}) => guardedFetch({ allowPrivate: ['one.test', 'other.test'], lookup, ...options })
const fails = async (promise: Promise<unknown>, message: RegExp, retry: boolean) => {
  await assert.rejects(promise, (error: FormIntegrationError) => {
    assert.match(error.message, message)
    assert.equal(error.retry, retry)
    return true
  })
}

describe('addresses', () => {
  it('tells public addresses from private ones', () => {
    for (const ip of ['1.1.1.1', '93.184.216.34', '2606:4700::1111']) assert.equal(isPublicAddress(ip), true, ip)
    for (const ip of [
      '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.100.100.200', '0.0.0.0', '224.0.0.1', '255.255.255.255',
      '::', '::1', 'fe80::1', 'fd00:ec2::254', '::ffff:10.0.0.1', '::ffff:8.8.8.8', '64:ff9b::a00:1', '2002:a00:1::', '2001::1', 'ff02::1', 'nonsense', '',
    ]) assert.equal(isPublicAddress(ip), false, ip)
  })

  it('refuses private addresses in every spelling, http and passwords', () => {
    for (const url of [
      'https://localhost/x', 'https://127.0.0.1', 'https://2130706433/', 'https://0x7f.1/', 'https://017700000001/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/',
      'https://169.254.169.254/latest', 'https://metadata.google.internal/', 'https://intranet/', 'https://printer.local/', 'https://localhost./', 'http://example.com/', 'https://user:pass@example.com/', 'file:///etc/passwd', 'nonsense',
    ]) assert.ok(urlProblem(url), url)
    assert.equal(urlProblem('https://hooks.zapier.com/hooks/catch/1/abc'), null)
    assert.equal(urlProblem('http://crm.internal:8080/x', ['crm.internal']), null)
    assert.ok(urlProblem('http://other.internal/x', ['crm.internal']))
    assert.equal(urlProblem('http://localhost:3000/', true), null)
    assert.ok(urlProblem('ftp://localhost/', true))
  })
})

describe('guardedFetch', () => {
  it('refuses a public name that leads to a private address', async () => {
    const calls = seen.length
    await fails(guardedFetch({ lookup })('https://looks-public.test/'), /private network/, false)
    await fails(guardedFetch({ lookup: (_h, _o, done) => done(null, [{ address: '1.1.1.1', family: 4 }, { address: '10.0.0.1', family: 4 }]) })('https://looks-public.test/'), /private network/, false)
    assert.equal(seen.length, calls)
  })

  it('checks every redirect', async () => {
    await fails(open()(`http://one.test:${port}/to-metadata`), /sends to another one that is not allowed/, false)
    await fails(open()(`http://one.test:${port}/loop`), /too many times/, false)
  })

  it('keeps the body on 307, never gives headers to another host, and turns 302 into GET', async () => {
    const init = { method: 'POST', body: '{"a":1}', headers: { 'content-type': 'application/json', authorization: 'Bearer key', 'webhook-signature': 'v1,x' } }
    assert.equal((await open()(`http://one.test:${port}/to-other`, init)).status, 200)
    const moved = seen.at(-1)!
    assert.deepEqual([moved.method, moved.body, moved.headers.authorization, moved.headers['webhook-signature'], moved.headers['content-type']], ['POST', '{"a":1}', undefined, undefined, 'application/json'])
    await open()(`http://one.test:${port}/to-get`, init)
    assert.deepEqual([seen.at(-1)!.method, seen.at(-1)!.body, seen.at(-1)!.headers.authorization], ['GET', '', 'Bearer key'])
  })

  it('gives up in time and says so without the path', async () => {
    const started = Date.now()
    await fails(open({ timeoutMs: 1000 })(`http://one.test:${port}/slow`), /^one\.test did not answer within 1 seconds\.$/, true)
    assert.ok(Date.now() - started < 4000)
    await fails(open()('http://one.test:1/secret-path'), /^Could not connect to one\.test: the connection was refused \(ECONNREFUSED\)\.$/, true)
  })

  it('reads empty and very long answers', async () => {
    assert.equal((await open()(`http://one.test:${port}/none`)).status, 204)
    assert.ok((await (await open()(`http://one.test:${port}/big`)).text()).length <= 2 * 1024 * 1024)
  })
})

describe('errors', () => {
  it('takes the service’s own words and decides about another try', async () => {
    const error = await integrationError('Mailchimp', new Response(JSON.stringify({ title: 'Invalid Resource', detail: 'Bad address.', errors: [{ field: 'FNAME', message: 'Too long' }] }), { status: 400 }))
    assert.equal(error.message, 'Mailchimp answered 400: Bad address. FNAME: Too long')
    assert.equal(error.retry, false)
    const busy = await integrationError('Slack', new Response('<html><body>Try later</body></html>', { status: 429, headers: { 'retry-after': '30' } }))
    assert.deepEqual([busy.message, busy.retry, busy.retryAfterMs], ['Slack answered 429: Try later', true, 30_000])
    for (const [status, retry] of [[401, false], [404, false], [408, true], [500, true], [503, true]] as const) assert.equal((await integrationError('X', new Response('', { status }))).retry, retry)
    assert.equal(retryAfterMs(new Headers({ 'x-sib-ratelimit-reset': '7' })), 7000)
  })

  it('takes secrets out of a text', () => {
    const url = 'https://hooks.slack.com/services/T000/B000/abcdefghijklmnopqrst'
    assert.equal(redact(`Bad ${url} and /services/T000/B000/abcdefghijklmnopqrst or abcdefghijklmnopqrst`, [url]), 'Bad ••• and ••• or •••')
    assert.equal(redact('Key Bearer tok_123456 refused', ['Authorization: Bearer tok_123456']), 'Key ••• refused')
  })
})
