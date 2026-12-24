import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { formDataHash } from '../pageSync'
import { formSettingsView } from '../settings'
import { connectionOf, integrationProblems, normalizeIntegrations } from './config'
import { filesOfAnswer, sampleRows, submissionContent } from './content'
import { builtInFormIntegrations } from './providers'
import { integrationInfo, type FormIntegrationConfig } from './types'

const infos = builtInFormIntegrations().map(integrationInfo)
const info = (type: string) => infos.find((item) => item.type === type)!
const list = (value: unknown): FormIntegrationConfig[] => {
  const result = normalizeIntegrations(value, infos)
  assert.ok(result.ok, result.ok ? '' : result.error)
  return result.list
}
const FIELDS = [
  { name: 'name', label: 'Name', blockType: 'text' },
  { name: 'email', label: 'Email', blockType: 'email' },
]

describe('normalizeIntegrations', () => {
  it('keeps known options and drops everything else, a key too', () => {
    assert.deepEqual(list([{ id: 'a', type: 'mailchimp', apiKey: 'secret-us19', options: { audience: 'x', tags: [' A ', 'A', ''], apiKey: 'secret-us19', doubleOptIn: false }, enabled: true, onlyIf: '' }]), [
      { id: 'a', type: 'mailchimp', options: { audience: 'x', tags: ['A'], doubleOptIn: false } },
    ])
  })

  it('gives missing ids that stay the same, and makes ids unique', () => {
    const value = [{ type: 'slack' }, { type: 'slack' }, { id: 'x', type: 'webhook' }, { id: 'x', type: 'webhook' }]
    assert.deepEqual(list(value).map((item) => item.id), ['slack-1', 'slack-2', 'x', 'x-2'])
    assert.deepEqual(list(value), list(value))
    assert.deepEqual(list(list(value)), list(value))
  })

  it('refuses a wrong shape in plain words', () => {
    assert.match((normalizeIntegrations({}, infos) as { error: string }).error, /must be a list/)
    assert.match((normalizeIntegrations([{ type: 'slack', options: { answers: 'yes' } }], infos) as { error: string }).error, /Slack: Show every answer must be true or false/)
    assert.deepEqual(list(null), [])
  })

  it('keeps an integration whose service is gone', () => {
    assert.deepEqual(list([{ id: 'a', type: 'crm', options: { list: 1 } }]), [{ id: 'a', type: 'crm', options: { list: 1 } }])
  })
})

const problems = (config: Partial<FormIntegrationConfig>, connections: Array<{ id: string; type: string; name: string; ready: boolean }> = []) =>
  integrationProblems({ id: 'a', type: 'mailchimp', ...config }, info(config.type ?? 'mailchimp'), connections, FIELDS).map((problem) => problem.code)

describe('integrationProblems', () => {
  const one = { id: 'c1', type: 'mailchimp', name: 'Main', ready: true }

  it('asks for a connection, a choice, then the required options', () => {
    assert.deepEqual(problems({ options: { audience: 'x' } }), ['connect'])
    assert.deepEqual(problems({}, [one]), ['option'])
    assert.deepEqual(problems({ options: { audience: 'x' } }, [one]), [])
    assert.deepEqual(problems({ options: { audience: 'x' } }, [one, { ...one, id: 'c2' }]), ['choose'])
    assert.deepEqual(problems({ options: { audience: 'x' }, connection: 'gone' }, [one]), ['choose'])
    assert.deepEqual(problems({ options: { audience: 'x' } }, [{ ...one, ready: false }]), ['connect'])
  })

  it('says when the mapping or the tick box is broken', () => {
    assert.deepEqual(problems({ options: { audience: 'x' }, mapping: { email: false } }, [one]), ['mapping'])
    assert.deepEqual(problems({ options: { audience: 'x' }, mapping: { FNAME: 'old' }, onlyIf: 'gone' }, [one]), ['mapping', 'mapping'])
  })

  it('a text field in the place of the tick box is not consent', () => {
    const settings = { id: 'a', type: 'mailchimp', options: { audience: 'x' }, onlyIf: 'news' }
    for (const [blockType, expected] of [['checkbox', []], ['text', ['"News" is not a tick box any more. Choose the box that must be ticked.']]] as const) {
      const found = integrationProblems(settings, info('mailchimp'), [one], [...FIELDS, { name: 'news', label: 'News', blockType }])
      assert.deepEqual(found.map((problem) => problem.message), expected)
    }
  })

  it('a webhook needs an address or a saved webhook, and never takes a saved one by itself', () => {
    const saved = { id: 'w', type: 'webhook', name: 'CRM', ready: true }
    assert.deepEqual(problems({ type: 'webhook' }), ['option'])
    assert.deepEqual(problems({ type: 'webhook' }, [saved]), ['option'])
    assert.deepEqual(problems({ type: 'webhook', connection: 'w' }, [saved]), [])
    assert.equal(connectionOf({ type: 'webhook' }, info('webhook'), [saved]), null)
  })
})

const data = (mapping?: Record<string, string | false>) => ({ title: 'x', integrations: [{ id: 'a', type: 'mailchimp', ...(mapping ? { mapping } : {}) }] })

describe('integrations in the form settings', () => {
  it('a change from "matched" to "do not send" is a change for the page sync', () => {
    assert.notEqual(formDataHash(data()), formDataHash(data({ FNAME: false })))
  })

  it('agents see the ids, which name the delivery log', () => {
    assert.deepEqual(formSettingsView({ integrations: [{ id: 'a', type: 'slack' }] }, ['integrations']), { integrations: [{ id: 'a', type: 'slack' }] })
  })
})

describe('submission content', () => {
  it('reads files as links with the site’s address', () => {
    assert.deepEqual(filesOfAnswer('cv', 'my cv (1).pdf (/api/form-files/file/cv.pdf), b.png (https://x.test/b.png)', 'https://site.test'), [
      { field: 'cv', name: 'my cv (1).pdf', url: 'https://site.test/api/form-files/file/cv.pdf' },
      { field: 'cv', name: 'b.png', url: 'https://x.test/b.png' },
    ])
    assert.deepEqual(filesOfAnswer('cv', 'a.pdf (javascript:alert(1))', 'https://site.test'), [])
  })

  it('gives tick boxes as true and false, and as words', () => {
    const { answers } = submissionContent([{ blockType: 'consent', name: 'ok', label: 'Terms' }], [{ field: 'ok', value: 'true' }], null)
    assert.deepEqual(answers, [{ name: 'ok', label: 'Terms', type: 'consent', value: 'Yes', raw: true }])
  })

  it('makes sample answers with the chosen email address', () => {
    const rows = sampleRows([{ blockType: 'email', name: 'email' }, { blockType: 'text', name: 'phone' }, { blockType: 'message' }, { blockType: 'select', name: 'topic', options: [{ label: 'Sales', value: 's' }] }], 'me@site.test')
    assert.deepEqual(rows, [
      { field: 'email', value: 'me@site.test' },
      { field: 'phone', value: '+61 2 5550 1234' },
      { field: 'topic', value: 'Sales' },
    ])
  })
})
