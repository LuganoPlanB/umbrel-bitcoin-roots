import assert from 'node:assert/strict'
import {test} from 'node:test'
import Fastify from 'fastify'
import {registerAccess} from '../dist/lib/access.js'
import {getConnectionDetails, getRpcCredentials} from '../dist/modules/connect/connect.js'

test('management requests require a trusted peer and protect browser mutations', async (t) => {
	const app = Fastify()
	t.after(() => app.close())
	const proxy = '10.21.120.11'
	registerAccess(app, proxy)
	const url = '/api/connect/rpc-credentials'
	app.post(url, async () => getRpcCredentials())
	app.get('/api/connect/details', async () => getConnectionDetails(['tor']))
	app.get('/api/widget/sync', async () => ({ok: true}))
	const remoteAddress = '10.21.120.12'
	process.env.RPC_PASS = 'test-only-credential'
	const headers = {'x-roots-request': '1', origin: 'http://umbrel.local:2111', host: 'umbrel.local:2111'}
	const request = {method: 'POST', url, headers, remoteAddress: proxy}
	const reveal = await app.inject(request)
	assert.equal(reveal.statusCode, 200)
	assert.equal(reveal.json().password, process.env.RPC_PASS)
	assert.equal(reveal.headers['cache-control'], 'no-store')
	const details = await app.inject({url: '/api/connect/details', remoteAddress: proxy})
	assert.equal(details.statusCode, 200)
	assert.equal(details.body.includes(process.env.RPC_PASS), false)
	const endpoints = details.json().rpc
	assert.deepEqual(new Set(Object.keys(endpoints)), new Set(['local', 'tor']))
	for (const endpoint of Object.values(endpoints)) {
		assert.deepEqual(new Set(Object.keys(endpoint)), new Set(['host', 'port']))
	}
	assert.equal(details.json().p2p.tor.enabled, true)
	assert.equal(details.json().p2p.local.enabled, false)
	const forwarded = {...headers, host: 'app:3000', 'x-forwarded-host': headers.host, origin: 'https://' + headers.host}
	assert.equal((await app.inject({...request, headers: forwarded})).statusCode, 200)
	for (const origin of [
		'null',
		'file://umbrel.local:2111',
		'https://umbrel.local:2111/path',
		'https://user@umbrel.local:2111',
		'https://umbrel.local:2112',
	]) {
		assert.equal((await app.inject({...request, headers: {...forwarded, origin}})).statusCode, 403)
	}
	for (const overrides of [
		{headers: {}},
		{headers: {...headers, origin: 'https://other.invalid'}},
		{remoteAddress, headers: {...headers, 'x-forwarded-for': proxy}},
		{headers: {...headers, 'sec-fetch-site': 'cross-site'}},
	]) {
		assert.equal((await app.inject({...request, ...overrides})).statusCode, 403)
	}
	assert.equal((await app.inject({url: '/api/widget/sync', remoteAddress})).statusCode, 200)
})

test('upgrades require matching origin and management fails closed without a proxy', async (t) => {
	const app = Fastify()
	t.after(() => app.close())
	registerAccess(app, '')
	const url = '/api/ws/test'
	app.get(url, async () => ({ok: true}))
	const headers = {host: 'umbrel.local:2111', upgrade: 'websocket'}
	const request = {url, remoteAddress: '127.0.0.1', headers}
	assert.equal((await app.inject(request)).statusCode, 403)
	assert.equal(
		(await app.inject({...request, headers: {...headers, origin: 'http://umbrel.local:2111'}})).statusCode,
		200,
	)
	for (const remoteAddress of ['::1', '::ffff:127.0.0.1']) {
		assert.equal((await app.inject({url, remoteAddress})).statusCode, 200)
	}
	for (const remoteAddress of ['10.21.120.12', '::ffff:10.21.120.12', '127.0.0.2']) {
		assert.equal((await app.inject({url, remoteAddress})).statusCode, 403)
	}
})
