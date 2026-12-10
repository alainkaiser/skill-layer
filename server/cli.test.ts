import assert from 'node:assert/strict'
import { test } from 'node:test'
import { browserCommand } from './cli.js'

test('Windows opens the browser with rundll32 from the system folder, never the current one', () => {
  const url = 'http://127.0.0.1:4173/'
  assert.deepEqual(browserCommand(url, 'win32', 'C:\\Windows'), [
    'C:\\Windows\\System32\\rundll32.exe',
    ['url.dll,FileProtocolHandler', url],
  ])
  assert.throws(() => browserCommand(url, 'win32', undefined), /SystemRoot/)
  assert.deepEqual(browserCommand(url, 'darwin'), ['open', [url]])
  assert.deepEqual(browserCommand(url, 'linux'), ['xdg-open', [url]])
})
