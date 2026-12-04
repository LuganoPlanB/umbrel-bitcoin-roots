import assert from 'node:assert/strict'
import {after, test} from 'node:test'
import {access, mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'

const directory = await mkdtemp(path.join(tmpdir(), 'roots-electrum-idx-'))
Object.assign(process.env, {
	BITCOIN_DIR: path.join(directory, 'bitcoin'),
	APP_STATE_DIR: path.join(directory, 'app'),
	BITCOIND_BIN: '/bin/true',
	BITCOIND_IP: '127.0.0.1',
	RPC_PORT: '1', // unreachable port so getindexinfo safely falls back to empty
})
await mkdir(process.env.APP_STATE_DIR, {recursive: true})
const {ensureConfig} = await import('../dist/modules/config/config.js')
const {getElectrumStatus, purgeElectrumIndexes, invalidateElectrumIndexSizeCache} = await import(
	'../dist/modules/electrum/status.js'
)
after(() => rm(directory, {recursive: true, force: true}))

async function exists(p) {
	try {
		await access(p)
		return true
	} catch {
		return false
	}
}

test('purgeElectrumIndexes deletes only txoscriptindex and txospenderindex when Electrum is off', async () => {
	const indexesDir = path.join(process.env.BITCOIN_DIR, 'indexes')
	await mkdir(path.join(indexesDir, 'txindex'), {recursive: true})
	await mkdir(path.join(indexesDir, 'txoscriptindex'), {recursive: true})
	await mkdir(path.join(indexesDir, 'txospenderindex', 'db'), {recursive: true})
	await writeFile(path.join(indexesDir, 'txindex', 'keep.ldb'), Buffer.alloc(1024))
	await writeFile(path.join(indexesDir, 'txoscriptindex', 'script.ldb'), Buffer.alloc(2048))
	await writeFile(path.join(indexesDir, 'txospenderindex', 'db', 'spender.ldb'), Buffer.alloc(4096))

	await writeFile(path.join(process.env.APP_STATE_DIR, 'settings.json'), JSON.stringify({electrum: false}))
	await ensureConfig()
	invalidateElectrumIndexSizeCache()

	const before = await getElectrumStatus()
	assert.equal(before.enabled, false)
	assert.equal(before.removableIndexSizeBytes, 6144)

	const res = await purgeElectrumIndexes()
	assert.equal(res.deletedBytes, 6144)
	assert.equal(await exists(path.join(indexesDir, 'txindex', 'keep.ldb')), true)
	assert.equal(await exists(path.join(indexesDir, 'txoscriptindex')), false)
	assert.equal(await exists(path.join(indexesDir, 'txospenderindex')), false)

	const afterPurge = await getElectrumStatus()
	assert.equal(afterPurge.removableIndexSizeBytes, 0)
})
