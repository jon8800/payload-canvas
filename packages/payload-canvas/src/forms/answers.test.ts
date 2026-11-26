import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { formAnswerProblem, formProblemWithLabel, isDateText, isPhoneNumber, isWebAddress } from './answers'
import { acceptPatterns, fileProblem, fileTypeAllowed, maxFileBytes } from './files'
import { applyFormConditions } from './submission'

/** The message of a required field left empty. */
const missing = (blockType: string, label: string, name = 'field') => formAnswerProblem({ blockType, name, label, required: true }, '')

describe('formAnswerProblem', () => {
  it('checks required fields by type', () => {
    assert.equal(formAnswerProblem({ blockType: 'text', name: 'name', label: 'Name', required: true }, '  '), 'Enter your name.')
    assert.equal(formAnswerProblem({ blockType: 'radio', name: 'size', label: 'Size', required: true }, ''), 'Choose an option.')
    assert.equal(formAnswerProblem({ blockType: 'file', name: 'cv', label: 'CV', required: true }, undefined), 'Choose a file.')
    assert.equal(formAnswerProblem({ blockType: 'consent', name: 'privacy', required: true }, false), 'Tick this box to continue.')
    assert.equal(formAnswerProblem({ blockType: 'consent', name: 'privacy', required: true }, true), '')
    assert.equal(formAnswerProblem({ blockType: 'phone', name: 'phone' }, ''), '')
  })

  it('reads well for questions, plural nouns and long labels', () => {
    // The three labels a live site showed badly ("Choose a tattoos.", "Enter your how did you find our shop?.").
    assert.equal(missing('radio', 'Tattoos'), 'Choose an option.')
    assert.equal(missing('radio', 'Have you worked in retail before?'), 'Choose an option.')
    assert.equal(missing('text', 'How did you find our shop?'), 'Please answer this question.')
    assert.equal(missing('select', 'How did you hear about us?'), 'Choose an option.')
    assert.equal(missing('textarea', 'Tell us about yourself'), 'Please fill in this field.')
    assert.equal(missing('text', 'The name on your card'), 'Please fill in this field.')
    assert.equal(missing('text', 'Name of your business, if any'), 'Please fill in this field.')
    // Plain noun phrases keep the friendly message. Title case goes, acronyms stay, "Your" is not doubled.
    assert.equal(missing('text', 'First Name'), 'Enter your first name.')
    assert.equal(missing('text', 'first name'), 'Enter your first name.')
    assert.equal(missing('text', 'Your email'), 'Enter your email.')
    assert.equal(missing('text', 'ABN'), 'Enter your ABN.')
    assert.equal(missing('text', 'Name *'), 'Enter your name.')
    assert.equal(missing('country', 'Where do you live?'), 'Choose a country.')
    assert.equal(missing('state', 'State'), 'Choose a state.')
    // No label: the name in words.
    assert.equal(formAnswerProblem({ blockType: 'text', name: 'first_name', required: true }, ''), 'Enter your first name.')
    assert.equal(formAnswerProblem({ blockType: 'text', name: 'phoneNumber', required: true }, ''), 'Enter your phone number.')
    // Never a period after a question mark, never "a" or "your" in front of a question.
    for (const blockType of ['text', 'textarea', 'email', 'number', 'select', 'radio', 'date', 'file', 'phone', 'url']) {
      const message = missing(blockType, 'Have you worked in retail before?')
      assert.doesNotMatch(message, /\?\.|\b(a|your) have\b/i, `${blockType}: ${message}`)
    }
    assert.equal(formAnswerProblem({ blockType: 'number', name: 'n', label: 'How many guests?' }, 'lots'), 'Enter a number.')
    const options = [{ value: 'yes' }, { value: 'no' }]
    assert.equal(formAnswerProblem({ blockType: 'radio', name: 'worked', label: 'Worked before?', options }, 'maybe'), 'Choose one of the options.')
  })

  it('uses the field\'s own error message for a missing answer only', () => {
    const field = { blockType: 'radio', name: 'tattoos', label: 'Tattoos', required: true, errorMessage: ' Tell us if you have tattoos. ', options: [{ value: 'yes' }] }
    assert.equal(formAnswerProblem(field, ''), 'Tell us if you have tattoos.')
    assert.equal(formAnswerProblem(field, 'yes'), '')
    // A wrong format keeps its own message.
    assert.equal(formAnswerProblem(field, 'many'), 'Choose one of the options for tattoos.')
    assert.equal(formAnswerProblem({ blockType: 'consent', name: 'terms', required: true, errorMessage: 'Accept the terms to apply.' }, false), 'Accept the terms to apply.')
    // Empty or spaces: the message from the type.
    assert.equal(formAnswerProblem({ ...field, errorMessage: '  ' }, ''), 'Choose an option.')
    assert.equal(formAnswerProblem({ ...field, errorMessage: null }, ''), 'Choose an option.')
    // Not required: no message, also with an error message.
    assert.equal(formAnswerProblem({ ...field, required: false }, ''), '')
  })

  it('puts the field in front of a message for a list of problems', () => {
    assert.equal(formProblemWithLabel({ label: 'Tattoos' }, 'Choose an option.'), 'Tattoos: Choose an option.')
    assert.equal(formProblemWithLabel({ label: 'Have you worked in retail before?' }, 'Choose an option.'), 'Have you worked in retail before? Choose an option.')
    assert.equal(formProblemWithLabel({ label: 'Email:' }, 'Enter your email.'), 'Email: Enter your email.')
    assert.equal(formProblemWithLabel({ name: 'company' }, 'Enter your company.'), 'company: Enter your company.')
    assert.equal(formProblemWithLabel({}, 'Enter your company.'), 'Enter your company.')
  })

  it('checks the format of phone, web address, date, email and number answers', () => {
    assert.equal(formAnswerProblem({ blockType: 'phone', name: 'phone' }, '+1 (555) 123-4567'), '')
    assert.match(formAnswerProblem({ blockType: 'phone', name: 'phone' }, 'call me'), /phone number/)
    assert.equal(formAnswerProblem({ blockType: 'url', name: 'site' }, 'example.com/page'), '')
    assert.match(formAnswerProblem({ blockType: 'url', name: 'site' }, 'javascript:alert(1)'), /web address/)
    assert.equal(formAnswerProblem({ blockType: 'date', name: 'day' }, '2026-02-28'), '')
    assert.equal(formAnswerProblem({ blockType: 'date', name: 'day' }, '2026-02-30'), 'Enter a date.')
    assert.match(formAnswerProblem({ blockType: 'email', name: 'email' }, 'ann@'), /email address/)
    assert.equal(formAnswerProblem({ blockType: 'number', name: 'n', label: 'Guests' }, '2x'), 'Enter a number for guests.')
    assert.equal(formAnswerProblem({ blockType: 'hidden', name: 'campaign' }, 'anything'), '')
  })

  it('accepts only the options of a radio or select field', () => {
    const field = { blockType: 'radio', name: 'size', label: 'Size', options: [{ value: 's' }, { value: 'm' }] }
    assert.equal(formAnswerProblem(field, 'm'), '')
    assert.equal(formAnswerProblem(field, 'xl'), 'Choose one of the options for size.')
  })

  it('has helpers that agree with the checks', () => {
    assert.equal(isPhoneNumber('12345'), false)
    assert.equal(isPhoneNumber('1234567890123456'), false)
    assert.equal(isWebAddress('localhost'), false)
    assert.equal(isWebAddress('ftp://example.com'), false)
    assert.equal(isDateText('2024-02-29'), true)
    assert.equal(isDateText('2023-02-29'), false)
  })
})

describe('file checks', () => {
  it('matches types, wildcards and name endings', () => {
    assert.deepEqual(acceptPatterns(' image/*, .PDF ,'), ['image/*', '.pdf'])
    assert.equal(fileTypeAllowed({ name: 'a.png', mimetype: 'image/png' }, 'image/*'), true)
    assert.equal(fileTypeAllowed({ name: 'cv.PDF', mimetype: 'application/octet-stream' }, '.pdf'), true)
    assert.equal(fileTypeAllowed({ name: 'a.exe', mimetype: 'application/x-msdownload' }, 'image/*, application/pdf'), false)
    // Empty: the safe default list, never any type.
    assert.equal(fileTypeAllowed({ name: 'a.exe', mimetype: 'application/x-msdownload' }, ''), false)
    assert.equal(fileTypeAllowed({ name: 'cv.pdf', mimetype: 'application/pdf' }, ''), true)
    assert.equal(fileTypeAllowed({ name: 'photo.JPG', mimetype: 'image/jpeg' }, null), true)
  })

  it('never takes HTML, SVG, scripts or XML, by ending or by MIME type', () => {
    for (const accept of ['', 'image/*', '.svg, .html, text/html, image/svg+xml', 'text/*']) {
      assert.equal(fileTypeAllowed({ name: 'logo.svg', mimetype: 'image/svg+xml' }, accept), false, accept)
      assert.equal(fileTypeAllowed({ name: 'page.html', mimetype: 'text/html' }, accept), false, accept)
      assert.equal(fileTypeAllowed({ name: 'a.png', mimetype: 'image/svg+xml' }, accept), false, accept)
      assert.equal(fileTypeAllowed({ name: 'x.mjs', mimetype: 'text/plain' }, accept), false, accept)
      assert.equal(fileTypeAllowed({ name: 'feed.xml', mimetype: 'application/octet-stream' }, accept), false, accept)
    }
  })

  it('checks the file ending against MIME patterns, not only the type the browser claims', () => {
    // A script sent as "image/png" under another ending does not pass as an image.
    assert.equal(fileTypeAllowed({ name: 'page.php', mimetype: 'image/png' }, 'image/*'), false)
    assert.equal(fileTypeAllowed({ name: 'noending', mimetype: 'application/pdf' }, 'application/pdf'), false)
    assert.equal(fileTypeAllowed({ name: 'cv.pdf', mimetype: 'application/pdf' }, 'application/pdf'), true)
    assert.equal(fileTypeAllowed({ name: 'cv.pdf', mimetype: 'image/png' }, 'image/*'), false)
  })

  it('limits the size to the field, at most the upper limit', () => {
    assert.equal(maxFileBytes({ maxSize: 2 }), 2 * 1024 * 1024)
    assert.equal(maxFileBytes({ maxSize: 500 }), 10 * 1024 * 1024)
    assert.equal(maxFileBytes({}, 3), 3 * 1024 * 1024)
    assert.equal(fileProblem({ name: 'a.pdf', mimetype: 'application/pdf', size: 3 * 1024 * 1024 }, { accept: '.pdf', maxSize: 2 }), 'The file is too large. The limit is 2 MB.')
    assert.equal(fileProblem({ name: 'a.pdf', mimetype: 'application/pdf', size: 1000 }, { accept: '.pdf', maxSize: 2 }), '')
    assert.match(fileProblem({ name: 'a.txt', mimetype: 'text/plain', size: 1 }, { accept: '.pdf' }), /Allowed: \.pdf/)
  })
})

describe('applyFormConditions with the new field types', () => {
  const fields = [
    { blockType: 'radio', name: 'contact', label: 'Contact by', required: true, options: [{ value: 'phone' }, { value: 'email' }] },
    { blockType: 'phone', name: 'phone', label: 'Phone', required: true, conditions: { rules: [{ field: 'contact', operator: 'equals' as const, value: 'phone' }] } },
    { blockType: 'url', name: 'site', label: 'Site' },
    { blockType: 'consent', name: 'privacy', label: 'Privacy', required: true },
    { blockType: 'hidden', name: 'campaign' },
  ]

  it('reports wrong formats of shown fields only', () => {
    const result = applyFormConditions(fields, [
      { field: 'contact', value: 'email' },
      { field: 'phone', value: 'nope' },
      { field: 'site', value: 'not a site' },
      { field: 'privacy', value: 'true' },
      { field: 'campaign', value: 'spring' },
    ])
    assert.deepEqual(result.missing, [])
    assert.deepEqual(
      result.invalid.map((i) => i.field.name),
      ['site'],
    )
    assert.deepEqual(
      result.rows.map((r) => r.field),
      ['contact', 'site', 'privacy', 'campaign'],
    )
  })

  it('needs a ticked consent and a shown phone', () => {
    const result = applyFormConditions(fields, [
      { field: 'contact', value: 'phone' },
      { field: 'privacy', value: 'false' },
    ])
    assert.deepEqual(
      result.missing.map((f) => f.name),
      ['phone', 'privacy'],
    )
  })
})
