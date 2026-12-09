import assert from 'node:assert/strict'
import {test} from 'node:test'

import {bytesToBase64, encodePsbtToUrFrames, UrPsbtCollector} from '../apps/ui/src/lib/ur-psbt.ts'
import {
	buildDescriptorFromXpub,
	containsPrivateKeyMaterial,
	normalizeExtendedPubKey,
	parseWatchOnlyExportText,
} from '../apps/ui/src/lib/wallet-import.ts'

test('UR:CRYPTO-PSBT single-part round-trip preserves PSBT bytes exactly', () => {
	const sampleBytes = new Uint8Array([0x70, 0x73, 0x62, 0x74, 0xff, 0x01, 0x00, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e])
	const psbtBase64 = bytesToBase64(sampleBytes)

	const frames = encodePsbtToUrFrames(psbtBase64, 100)
	assert.equal(frames.length, 1)
	assert.ok(frames[0].startsWith('UR:CRYPTO-PSBT/'))

	const collector = new UrPsbtCollector()
	const decoded = collector.receiveFrame(frames[0])
	assert.equal(decoded.complete, true)
	assert.equal(decoded.psbtBase64, psbtBase64)
})

test('UR:CRYPTO-PSBT multi-part round-trip reassembles out-of-order frames and verifies CRC32', () => {
	const raw = new Uint8Array(420)
	raw.set([0x70, 0x73, 0x62, 0x74, 0xff], 0)
	for (let i = 5; i < raw.length; i++) raw[i] = (i * 37) & 0xff
	const psbtBase64 = bytesToBase64(raw)

	const frames = encodePsbtToUrFrames(psbtBase64, 100)
	assert.ok(frames.length >= 4, `expected >= 4 frames, got ${frames.length}`)

	// Feed frames out-of-order (simulating real camera scan on Blockstream Jade / SeedSigner)
	const shuffled = [...frames].reverse()
	const collector = new UrPsbtCollector()
	let lastResult = null
	for (const frame of shuffled) {
		lastResult = collector.receiveFrame(frame)
	}
	assert.equal(lastResult.complete, true)
	assert.equal(lastResult.psbtBase64, psbtBase64)

	// Corrupting a frame payload must fail CRC32
	const corrupted = frames[0].slice(0, -2) + (frames[0].endsWith('AE') ? 'ZM' : 'AE')
	assert.throws(() => new UrPsbtCollector().receiveFrame(corrupted), /checksum/i)
})

test('watch-only importer normalizes SLIP-132 zpub, parses Coldcard JSON, and blocks private keys', async () => {
	// Standard BIP84 test vector zpub
	const zpub =
		'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs'
	const normalized = await normalizeExtendedPubKey(zpub)
	assert.ok(normalized.xpub.startsWith('xpub'))
	assert.equal(normalized.inferredScript, 'wpkh')

	const desc = await buildDescriptorFromXpub({
		key: zpub,
		scriptType: 'wpkh',
		fingerprint: '73c5da0a',
		derivationPath: "m/84'/0'/0'",
	})
	assert.ok(desc.startsWith('wpkh([73c5da0a/84h/0h/0h]xpub'))
	assert.ok(desc.endsWith('/<0;1>/*)'))

	const coldcardJson = JSON.stringify({
		xfp: '73C5DA0A',
		bip86: {
			deriv: "m/86'/0'/0'",
			xpub: normalized.xpub,
		},
	})
	const parsed = await parseWatchOnlyExportText(coldcardJson, 'coldcard-export.json')
	assert.ok(parsed.descriptor.startsWith('tr([73c5da0a/86h/0h/0h]xpub'))
	assert.equal(parsed.suggestedName, 'coldcard-export')

	assert.equal(
		containsPrivateKeyMaterial(
			'zprvAdG4iTXWBoARxkkzNpNh8r6Qag3irQB8PzEMkAFeTRXxHpbF9z4QgEvBRmfvqWvGp42t42nvgGpNgYSJA9iefm1yYNZKEm7z6qUWCroSQnE',
		),
		true,
	)
})
