import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { focalPictureUrl } from './focalPicture'

const portrait = {
  url: '/media/portrait.jpg',
  width: 1200,
  height: 1800,
  thumbnailURL: '/media/portrait-300x300.jpg',
  sizes: {
    thumbnail: { url: '/media/portrait-300x300.jpg', width: 300, height: 300 },
    small: { url: '/media/portrait-200x300.jpg', width: 200, height: 300 },
    card: { url: '/media/portrait-400x600.jpg', width: 400, height: 600 },
    large: { url: '/media/portrait-800x1200.jpg', width: 800, height: 1200 },
  },
}

describe('focalPictureUrl', () => {
  it('takes the smallest copy of at least 320 px with the picture shape, never a cropped one', () => {
    assert.equal(focalPictureUrl(portrait), '/media/portrait-400x600.jpg')
  })

  it('takes the original when no copy has the picture shape or the sizes are unknown', () => {
    assert.equal(focalPictureUrl({ ...portrait, sizes: { thumbnail: portrait.sizes.thumbnail } }), '/media/portrait.jpg')
    assert.equal(focalPictureUrl({ url: '/media/a.jpg', thumbnailURL: '/media/a-300x300.jpg' }), '/media/a.jpg')
    assert.equal(focalPictureUrl({ ...portrait, sizes: { card: { url: null, width: 400, height: 600 } } }), '/media/portrait.jpg')
  })

  it('gives null without a document or a URL', () => {
    assert.equal(focalPictureUrl(null), null)
    assert.equal(focalPictureUrl({ width: 10, height: 10 }), null)
  })
})
