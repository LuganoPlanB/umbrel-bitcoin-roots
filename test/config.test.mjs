import assert from 'node:assert/strict'
import {after, test} from 'node:test'
import {mkdtemp, mkdir, writeFile, readFile, rm, stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'

const directory = await mkdtemp(path.join(tmpdir(), 'roots-config-'))
Object.assign(process.env, {
	BITCOIN_DIR: path.join(directory, 'bitcoin'),
	APP_STATE_DIR: path.join(directory, 'app'),
	RPC_PASS: 'regtest-only',
	BITCOIND_BIN: '/bin/true',
	BITCOIND_IP: '10.21.120.8',
	TOR_HOST: '10.21.120.9',
	TOR_SOCKS_PORT: '9050',
	TOR_CONTROL_PORT: '9051',
	TOR_CONTROL_PASSWORD: 'testpassword',
	I2P_HOST: '10.21.120.10',
	I2P_SAM_PORT: '7656',
})
await mkdir(process.env.APP_STATE_DIR)
const {ensureConfig} = await import('../dist/modules/config/config.js')
after(() => rm(directory, {recursive: true, force: true}))

async function configure(settings) {
	await writeFile(path.join(process.env.APP_STATE_DIR, 'settings.json'), JSON.stringify(settings))
	await ensureConfig()
	return (await readFile(path.join(process.env.BITCOIN_DIR, 'umbrel-bitcoin.conf'), 'utf8')).split('\n')
}

test('default outgoing Tor uses the packaged SOCKS endpoint', async () => {
	const lines = await configure({})
	assert.ok(lines.includes('onlynet=onion'))
	assert.ok(lines.includes('onion=10.21.120.9:9050'))
	assert.ok(lines.includes('listenonion=0'))
	assert.ok(!lines.some((line) => line.startsWith('torpassword=')))
	assert.ok(!lines.some((line) => line.includes('undefined')))
})

test('incoming Tor configures control authentication and the onion listener', async () => {
	const lines = await configure({listen: ['tor']})
	for (const line of [
		'listenonion=1',
		'torcontrol=10.21.120.9:9051',
		'torpassword=testpassword',
		'bind=10.21.120.8:8334=onion',
	]) {
		assert.ok(lines.includes(line), line)
	}
})

test('clearnet proxy is opt-in and removed when Tor is disabled', async () => {
	let lines = await configure({proxy: true})
	assert.ok(lines.includes('proxy=10.21.120.9:9050'))
	lines = await configure({onlynet: ['clearnet'], listen: [], proxy: true})
	assert.ok(!lines.some((line) => /^(proxy|onion|torcontrol|torpassword)=/.test(line)))
	assert.ok(lines.includes('listenonion=0'))
})

test('RPC network access is optional and restricted to private subnets', async () => {
	const previous = process.env.APPS_SUBNET
	try {
		delete process.env.APPS_SUBNET
		assert.deepEqual(
			(await configure({})).filter((line) => line.startsWith('rpcallowip=')),
			['rpcallowip=127.0.0.1'],
		)
		process.env.APPS_SUBNET = '10.21.0.0/16'
		assert.ok((await configure({})).includes('rpcallowip=10.21.0.0/16'))
		for (const invalid of ['0.0.0.0/0', '10.21.0.1/16', '192.168.0.0/8', '10.0.0.0/33']) {
			process.env.APPS_SUBNET = invalid
			await assert.rejects(ensureConfig(), /APPS_SUBNET/)
		}
	} finally {
		if (previous === undefined) delete process.env.APPS_SUBNET
		else process.env.APPS_SUBNET = previous
	}
})

test('provider and public peer listeners follow independent incoming settings', async () => {
	process.env.P2P_INGRESS_PORT = '38333'
	try {
		for (const listen of [[], ['tor'], ['clearnet'], ['i2p'], ['tor', 'clearnet'], []]) {
			const lines = await configure({listen})
			assert.ok(lines.includes('bind=10.21.120.8:8333'))
			assert.equal(lines.includes('bind=0.0.0.0:38333'), listen.includes('clearnet'))
			assert.equal(lines.includes('bind=10.21.120.8:8334=onion'), listen.includes('tor'))
			assert.equal(lines.includes('i2pacceptincoming=1'), listen.includes('i2p'))
		}
	} finally {
		delete process.env.P2P_INGRESS_PORT
	}
})

test('missing RPC credentials stop configuration before any writes', async () => {
	const previous = process.env.RPC_PASS
	const file = path.join(process.env.BITCOIN_DIR, 'umbrel-bitcoin.conf')
	await configure({})
	const before = await readFile(file, 'utf8')
	try {
		for (const value of [undefined, '', '  ']) {
			if (value === undefined) delete process.env.RPC_PASS
			else process.env.RPC_PASS = value
			await assert.rejects(ensureConfig(), /RPC_PASS/)
			assert.equal(await readFile(file, 'utf8'), before)
		}
	} finally {
		process.env.RPC_PASS = previous
	}
})

test('private config backups survive a settings parse error', async () => {
	await configure({listen: ['tor']})
	await ensureConfig()
	const settings = path.join(process.env.APP_STATE_DIR, 'settings.json')
	for (const file of [
		settings,
		path.join(process.env.BITCOIN_DIR, 'umbrel-bitcoin.conf'),
		path.join(process.env.BITCOIN_DIR, 'bitcoin.conf'),
	]) {
		for (const suffix of ['', '.bak']) assert.equal((await stat(file + suffix)).mode & 0o777, 0o600)
	}
	const backup = await readFile(settings + '.bak', 'utf8')
	await writeFile(settings, '{')
	await assert.rejects(ensureConfig(), /Cannot read settings/)
	assert.equal(await readFile(settings, 'utf8'), '{')
	assert.equal(await readFile(settings + '.bak', 'utf8'), backup)
	await rm(settings)
	await assert.rejects(ensureConfig(), /Cannot read settings/)
	assert.equal(await readFile(settings + '.bak', 'utf8'), backup)
})
