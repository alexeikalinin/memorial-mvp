import test from 'node:test'
import assert from 'node:assert/strict'
import { afterAuth } from '../src/utils/authReturn.js'

test('first registration opens creation while login and deep links keep their destination', () => {
  for (const value of ['/', null, '//example.org']) {
    assert.equal(afterAuth(value, true), '/memorials/new?welcome=1')
    assert.equal(afterAuth(value, false), '/')
  }
  for (const value of ['/m/7#chat', '/contribute/example', '/memorials/7']) {
    assert.equal(afterAuth(value, true), value)
    assert.equal(afterAuth(value, false), value)
  }
})
