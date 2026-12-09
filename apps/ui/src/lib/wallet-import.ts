// Client-side watch-only descriptor import helpers, SLIP-132 xpub normalization,
// Sparrow / Coldcard / Jade / Passport / Keystone JSON parsing, and amount formatting.

const PRIVATE_KEY_RE =
	/\b[xyzuvt]prv[1-9A-HJ-NP-Za-km-z]{20,}\b|\b(?:5[HJK][1-9A-HJ-NP-Za-km-z]{49}|[KLc9][1-9A-HJ-NP-Za-km-z]{50,51})\b/i

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const BASE58_MAP = new Map<string, number>([...BASE58_ALPHABET].map((ch, idx) => [ch, idx]))

const XPUB_VERSION = new Uint8Array([0x04, 0x88, 0xb2, 0x1e])
const TPUB_VERSION = new Uint8Array([0x04, 0x35, 0x87, 0xcf])

export function containsPrivateKeyMaterial(text: string): boolean {
	return PRIVATE_KEY_RE.test(text)
}

function base58Decode(str: string): Uint8Array {
	let leadingZeros = 0
	while (leadingZeros < str.length && str[leadingZeros] === '1') leadingZeros++

	const size = Math.ceil((str.length * 733) / 1000) + 1
	const bytes = new Uint8Array(size)
	let length = 0

	for (let i = leadingZeros; i < str.length; i++) {
		let carry = BASE58_MAP.get(str[i])
		if (carry === undefined) throw new Error('Invalid Base58 character')
		let j = 0
		for (let k = size - 1; (carry !== 0 || j < length) && k >= 0; k--, j++) {
			carry += 58 * bytes[k]
			bytes[k] = carry % 256
			carry = Math.floor(carry / 256)
		}
		length = j
	}

	let start = size - length
	while (start < size && bytes[start] === 0) start++

	const result = new Uint8Array(leadingZeros + (size - start))
	result.set(bytes.subarray(start), leadingZeros)
	return result
}

function base58Encode(bytes: Uint8Array): string {
	let leadingZeros = 0
	while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) leadingZeros++

	const size = Math.ceil((bytes.length * 138) / 100) + 1
	const digits = new Uint8Array(size)
	let length = 0

	for (let i = leadingZeros; i < bytes.length; i++) {
		let carry = bytes[i]
		let j = 0
		for (let k = size - 1; (carry !== 0 || j < length) && k >= 0; k--, j++) {
			carry += 256 * digits[k]
			digits[k] = carry % 58
			carry = Math.floor(carry / 58)
		}
		length = j
	}

	let start = size - length
	while (start < size && digits[start] === 0) start++

	let out = '1'.repeat(leadingZeros)
	for (let i = start; i < size; i++) {
		out += BASE58_ALPHABET[digits[i]]
	}
	return out
}

async function doubleSha256(data: Uint8Array): Promise<Uint8Array> {
	const copy = new Uint8Array(data)
	const first = new Uint8Array(await crypto.subtle.digest('SHA-256', copy))
	return new Uint8Array(await crypto.subtle.digest('SHA-256', first))
}

// Convert SLIP-132 zpub/ypub (or testnet vpub/upub) to canonical xpub/tpub for bitcoind descriptors.
export async function normalizeExtendedPubKey(key: string): Promise<{
	xpub: string
	inferredScript: 'wpkh' | 'tr' | 'sh-wpkh'
}> {
	const trimmed = key.trim()
	if (containsPrivateKeyMaterial(trimmed)) {
		throw new Error('Private extended keys (xprv/yprv/zprv) are not allowed. Paste a public key instead.')
	}

	if (trimmed.startsWith('xpub') || trimmed.startsWith('tpub')) {
		return {xpub: trimmed, inferredScript: 'wpkh'}
	}

	const isMainnetSlip132 = trimmed.startsWith('zpub') || trimmed.startsWith('ypub')
	const isTestnetSlip132 = trimmed.startsWith('vpub') || trimmed.startsWith('upub')
	if (!isMainnetSlip132 && !isTestnetSlip132) {
		throw new Error('Expected an extended public key starting with xpub, ypub, zpub, tpub, upub, or vpub.')
	}

	const decoded = base58Decode(trimmed)
	if (decoded.length !== 82) {
		throw new Error('Extended public key has invalid length.')
	}
	const payload = decoded.slice(0, 78)
	const checksum = decoded.slice(78)
	const hash = await doubleSha256(payload)
	for (let i = 0; i < 4; i++) {
		if (checksum[i] !== hash[i]) throw new Error('Extended public key failed checksum verification.')
	}

	const converted = new Uint8Array(78)
	converted.set(isMainnetSlip132 ? XPUB_VERSION : TPUB_VERSION, 0)
	converted.set(payload.slice(4), 4)
	const newHash = await doubleSha256(converted)

	const finalBytes = new Uint8Array(82)
	finalBytes.set(converted, 0)
	finalBytes.set(newHash.slice(0, 4), 78)

	const inferredScript = trimmed.startsWith('ypub') || trimmed.startsWith('upub') ? 'sh-wpkh' : 'wpkh'
	return {xpub: base58Encode(finalBytes), inferredScript}
}

export async function buildDescriptorFromXpub(opts: {
	key: string
	scriptType: 'wpkh' | 'tr' | 'sh-wpkh'
	fingerprint?: string
	derivationPath?: string
}): Promise<string> {
	const {xpub} = await normalizeExtendedPubKey(opts.key)
	const mfp = (opts.fingerprint ?? '').trim().toLowerCase()
	const rawPath = (opts.derivationPath ?? '').trim().replace(/^m\/?/, '').replaceAll("'", 'h')

	let origin = ''
	if (/^[0-9a-f]{8}$/.test(mfp) && rawPath) {
		origin = `[${mfp}/${rawPath}]`
	} else if (/^[0-9a-f]{8}$/.test(mfp)) {
		origin = `[${mfp}]`
	}

	const keyExpr = `${origin}${xpub}/<0;1>/*`
	if (opts.scriptType === 'tr') return `tr(${keyExpr})`
	if (opts.scriptType === 'sh-wpkh') return `sh(wpkh(${keyExpr}))`
	return `wpkh(${keyExpr})`
}

export type ParsedHardwareExport = {
	suggestedName: string
	descriptor: string
	sourceLabel: string
}

// Parse watch-only exports from Sparrow, Coldcard, Blockstream Jade, Foundation Passport, Keystone, or plain text.
export async function parseWatchOnlyExportText(rawText: string, fileName = ''): Promise<ParsedHardwareExport> {
	const trimmed = rawText.trim()
	if (!trimmed) throw new Error('Empty import file.')
	if (containsPrivateKeyMaterial(trimmed)) {
		throw new Error('This file contains private keys and was rejected. Export a watch-only / public file instead.')
	}

	const fallbackName =
		fileName
			.replace(/\.(json|txt|bsms)$/i, '')
			.replace(/[^a-zA-Z0-9 _.-]/g, '')
			.trim() || 'Cold Vault'

	// Plain output descriptor text
	if (!trimmed.startsWith('{')) {
		return {
			suggestedName: fallbackName,
			descriptor: trimmed,
			sourceLabel: 'Output Descriptor',
		}
	}

	const data = JSON.parse(trimmed) as Record<string, unknown>

	// 1. Direct descriptor field (Sparrow / Jade / Bitcoin Core JSON export)
	if (typeof data['descriptor'] === 'string' && data['descriptor'].trim().length > 0) {
		const name = typeof data['label'] === 'string' && data['label'].trim() ? data['label'].trim() : fallbackName
		return {suggestedName: name, descriptor: data['descriptor'].trim(), sourceLabel: 'JSON Descriptor Export'}
	}

	// 2. Coldcard generic JSON (`bip86` or `bip84` or `bip49` + `xfp`)
	const xfp = typeof data['xfp'] === 'string' ? data['xfp'].toLowerCase() : ''
	for (const [section, scriptType] of [
		['bip86', 'tr'],
		['bip84', 'wpkh'],
		['bip49', 'sh-wpkh'],
	] as const) {
		const entry = data[section] as Record<string, unknown> | undefined
		if (entry && typeof entry['xpub'] === 'string') {
			const deriv = typeof entry['deriv'] === 'string' ? entry['deriv'] : undefined
			const descriptor = await buildDescriptorFromXpub({
				key: entry['xpub'],
				scriptType,
				fingerprint: xfp,
				derivationPath: deriv,
			})
			return {
				suggestedName: fallbackName,
				descriptor,
				sourceLabel: `Coldcard / Hardware JSON (${section.toUpperCase()})`,
			}
		}
	}

	// 3. Flat xpub + xfp/fingerprint + deriv/derivation (Passport, Keystone, Jade)
	const flatKey =
		(typeof data['xpub'] === 'string' && data['xpub']) ||
		(typeof data['zpub'] === 'string' && data['zpub']) ||
		(typeof data['ypub'] === 'string' && data['ypub'])
	if (flatKey) {
		const deriv =
			(typeof data['deriv'] === 'string' && data['deriv']) ||
			(typeof data['derivation'] === 'string' && data['derivation']) ||
			(typeof data['path'] === 'string' && data['path']) ||
			undefined
		const fp =
			xfp ||
			(typeof data['fingerprint'] === 'string' ? data['fingerprint'].toLowerCase() : '') ||
			(typeof data['master_fingerprint'] === 'string' ? data['master_fingerprint'].toLowerCase() : '')
		let scriptType: 'wpkh' | 'tr' | 'sh-wpkh' = 'wpkh'
		if (deriv?.includes('86')) {
			scriptType = 'tr'
		} else if (flatKey.startsWith('ypub') || deriv?.includes('49')) {
			scriptType = 'sh-wpkh'
		}
		const descriptor = await buildDescriptorFromXpub({
			key: flatKey,
			scriptType,
			fingerprint: fp,
			derivationPath: deriv,
		})
		return {suggestedName: fallbackName, descriptor, sourceLabel: 'Hardware JSON Export'}
	}

	throw new Error('Could not find a public descriptor or xpub in this JSON file.')
}

function signPrefix(n: number): string {
	if (n > 0) return '+'
	if (n < 0) return '-'
	return ''
}

export function formatBtc(btc: number, opts?: {signed?: boolean; hide?: boolean}): string {
	if (opts?.hide) return '••••••••'
	const abs = Math.abs(btc).toFixed(8)
	if (opts?.signed) {
		return `${signPrefix(btc)}${abs} BTC`
	}
	return `${btc < 0 ? '-' : ''}${abs} BTC`
}

export function formatSats(btc: number, opts?: {signed?: boolean; hide?: boolean}): string {
	if (opts?.hide) return '••••••••'
	const sats = Math.round(btc * 100_000_000)
	const abs = Math.abs(sats).toLocaleString()
	if (opts?.signed) {
		return `${signPrefix(sats)}${abs} sats`
	}
	return `${sats < 0 ? '-' : ''}${abs} sats`
}

export function formatDisplayAmount(
	btc: number,
	unit: 'btc' | 'sats',
	opts?: {signed?: boolean; hide?: boolean},
): string {
	return unit === 'sats' ? formatSats(btc, opts) : formatBtc(btc, opts)
}

export function truncateMiddle(str: string, head = 8, tail = 6): string {
	if (!str || str.length <= head + tail + 3) return str
	return `${str.slice(0, head)}...${str.slice(-tail)}`
}
