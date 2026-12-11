import assert from 'node:assert/strict'
import {test} from 'node:test'

import {
	assertPublicOnlyDescriptor,
	detectAddressScriptType,
	detectScriptType,
	expandDescriptorSpecs,
	validateWalletName,
} from '../dist/modules/wallet/validation.js'
import {isLoopbackAddress} from '../dist/modules/wallet/notify.js'

const SAMPLE_XPUB =
	'xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UkDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ'

test('assertPublicOnlyDescriptor rejects xprv, zprv, and WIF private keys', () => {
	const xprv =
		'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi'
	assert.throws(() => assertPublicOnlyDescriptor(`wpkh(${xprv}/0/*)`), /watch-only/i)
	assert.throws(() => assertPublicOnlyDescriptor('KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'), /watch-only/i)
	assert.doesNotThrow(() => assertPublicOnlyDescriptor(`tr([73c5da0a/86h/0h/0h]${SAMPLE_XPUB}/<0;1>/*)`))
})

test('expandDescriptorSpecs expands multipath and auto-derives change descriptor', () => {
	const multi = expandDescriptorSpecs(`tr([73c5da0a/86h/0h/0h]${SAMPLE_XPUB}/<0;1>/*)#abcdefgh`)
	assert.equal(multi.length, 2)
	assert.equal(multi[0].internal, false)
	assert.ok(multi[0].desc.endsWith('/0/*)'))
	assert.equal(multi[1].internal, true)
	assert.ok(multi[1].desc.endsWith('/1/*)'))

	const singleReceive = expandDescriptorSpecs(`wpkh([73c5da0a/84h/0h/0h]${SAMPLE_XPUB}/0/*)`)
	assert.equal(singleReceive.length, 2)
	assert.equal(singleReceive[0].internal, false)
	assert.equal(singleReceive[1].internal, true)
	assert.ok(singleReceive[1].desc.endsWith('/1/*)'))
})

test('validateWalletName rejects path traversal and invalid names', () => {
	assert.equal(validateWalletName('Cold Vault'), 'Cold Vault')
	assert.equal(validateWalletName('jade_taproot-1'), 'jade_taproot-1')
	assert.throws(() => validateWalletName('../etc'), /Wallet name/)
	assert.throws(() => validateWalletName('foo/bar'), /Wallet name/)
	assert.throws(() => validateWalletName(''), /Wallet name/)
})

test('script detection and loopback guard work accurately', () => {
	assert.equal(detectScriptType([`tr(${SAMPLE_XPUB}/0/*)`]), 'taproot')
	assert.equal(detectScriptType([`wpkh(${SAMPLE_XPUB}/0/*)`]), 'segwit')
	assert.equal(detectScriptType([`wsh(sortedmulti(2,${SAMPLE_XPUB}/0/*,${SAMPLE_XPUB}/0/*))`]), 'multisig')
	assert.equal(
		detectAddressScriptType('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr'),
		'P2TR (Taproot)',
	)
	assert.equal(detectAddressScriptType('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'), 'P2WPKH (Native SegWit)')

	assert.equal(isLoopbackAddress('127.0.0.1'), true)
	assert.equal(isLoopbackAddress('::1'), true)
	assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true)
	assert.equal(isLoopbackAddress('10.21.120.8'), false)
	assert.equal(isLoopbackAddress('192.168.1.10'), false)
})
