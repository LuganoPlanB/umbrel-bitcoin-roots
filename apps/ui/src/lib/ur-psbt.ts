// Zero-dependency Blockchain Commons BCR-2020-005 / BCR-2020-006 / BCR-2020-012
// encoder and decoder for `UR:CRYPTO-PSBT` (compatible with Blockstream Jade,
// SeedSigner, Foundation Passport, Keystone, Krux, Coldcard Q, and Sparrow).

const BYTEWORDS_MINIMAL_HEX =
	'aeadaoaxaaahamatayasbkbdbnbtbabsbebybgbwbbbzcmchcscfcycwcecackct' +
	'cxclcpcndkdadsdidedtdrdndwdpdmdldyeheyeoeeecenemetesftfrfnfsfmfh' +
	'fzfp' +
	'fwfx' +
	'fyfefgflfdgagegrgsgtglgwgdgygmgughgohfhghdhkhthphhhlhyhehnhsidia' +
	'ieihiyioisinimjejzjnjtjljojsjpjkjykpkoktkskkknkgkekikblblalylfls' +
	'lrlplnltloldlelulklgmnmymhmemomumwmdmtmsmknlnyndnsntnnnenboyoeot' +
	'oxonolospdptpkpypspmplpepfpaprqdqzrerprlrorhrdrkrfryrnrsrtsesasr' +
	'ssskswstspsosgsbsfsntotktitttdtetytltbtstptatnuyuoutueurvtvyvovl' +
	'vevwvavdvswlwdwmwpwewywswtwnwzwfwkykynylyaytzszoztzczezm'

const MINIMAL_PAIRS: string[] = (() => {
	const pairs: string[] = []
	for (let i = 0; i < BYTEWORDS_MINIMAL_HEX.length; i += 2) {
		pairs.push(BYTEWORDS_MINIMAL_HEX.slice(i, i + 2))
	}
	return pairs
})()

const MINIMAL_TO_BYTE = new Map<string, number>(MINIMAL_PAIRS.map((p, idx) => [p, idx]))

const CRC32_TABLE = (() => {
	const table = new Uint32Array(256)
	for (let i = 0; i < 256; i++) {
		let c = i
		for (let k = 0; k < 8; k++) {
			c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
		}
		table[i] = c >>> 0
	}
	return table
})()

export function crc32(bytes: Uint8Array): number {
	let crc = 0xffffffff
	for (const b of bytes) {
		crc = CRC32_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8)
	}
	return (crc ^ 0xffffffff) >>> 0
}

function appendCrc32(bytes: Uint8Array): Uint8Array {
	const sum = crc32(bytes)
	const out = new Uint8Array(bytes.length + 4)
	out.set(bytes, 0)
	out[bytes.length] = (sum >>> 24) & 0xff
	out[bytes.length + 1] = (sum >>> 16) & 0xff
	out[bytes.length + 2] = (sum >>> 8) & 0xff
	out[bytes.length + 3] = sum & 0xff
	return out
}

function encodeBytewordsMinimal(payload: Uint8Array): string {
	const withCrc = appendCrc32(payload)
	let out = ''
	for (const b of withCrc) {
		out += MINIMAL_PAIRS[b]
	}
	return out
}

function decodeBytewordsMinimal(encoded: string): Uint8Array {
	const lower = encoded.trim().toLowerCase()
	if (lower.length < 8 || lower.length % 2 !== 0) {
		throw new Error('Invalid Bytewords length')
	}
	const out = new Uint8Array(lower.length / 2)
	for (let i = 0; i < out.length; i++) {
		const pair = lower.slice(i * 2, i * 2 + 2)
		const val = MINIMAL_TO_BYTE.get(pair)
		if (val === undefined) throw new Error(`Invalid Bytewords pair: ${pair}`)
		out[i] = val
	}
	const body = out.slice(0, out.length - 4)
	const expected =
		((out[out.length - 4] << 24) | (out[out.length - 3] << 16) | (out[out.length - 2] << 8) | out[out.length - 1]) >>> 0
	if (crc32(body) !== expected) {
		throw new Error('Invalid Bytewords CRC32 checksum')
	}
	return body
}

function cborUint(n: number): number[] {
	if (n < 24) return [n]
	if (n <= 0xff) return [0x18, n]
	if (n <= 0xffff) return [0x19, (n >>> 8) & 0xff, n & 0xff]
	return [0x1a, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
}

function cborBytes(data: Uint8Array): Uint8Array {
	const len = data.length
	let header: number[]
	if (len < 24) {
		header = [0x40 | len]
	} else if (len <= 0xff) {
		header = [0x58, len]
	} else if (len <= 0xffff) {
		header = [0x59, (len >>> 8) & 0xff, len & 0xff]
	} else {
		header = [0x5a, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff]
	}
	const out = new Uint8Array(header.length + len)
	out.set(header, 0)
	out.set(data, header.length)
	return out
}

function readCborHeader(buf: Uint8Array, offset: number): {major: number; value: number; next: number} {
	if (offset >= buf.length) throw new Error('Unexpected end of CBOR data')
	const initial = buf[offset]
	const major = initial >>> 5
	const additional = initial & 0x1f
	if (additional < 24) return {major, value: additional, next: offset + 1}
	if (additional === 24) return {major, value: buf[offset + 1], next: offset + 2}
	if (additional === 25) return {major, value: (buf[offset + 1] << 8) | buf[offset + 2], next: offset + 3}
	if (additional === 26) {
		const value = ((buf[offset + 1] << 24) | (buf[offset + 2] << 16) | (buf[offset + 3] << 8) | buf[offset + 4]) >>> 0
		return {major, value, next: offset + 5}
	}
	throw new Error('Unsupported CBOR integer size')
}

function decodeCborBytes(buf: Uint8Array): Uint8Array {
	const {major, value, next} = readCborHeader(buf, 0)
	if (major !== 2 || next + value > buf.length) {
		throw new Error('Expected CBOR byte string')
	}
	return buf.slice(next, next + value)
}

export function base64ToBytes(base64: string): Uint8Array {
	const cleaned = base64.replace(/\s+/g, '')
	if (typeof Buffer !== 'undefined') {
		return new Uint8Array(Buffer.from(cleaned, 'base64'))
	}
	const binary = atob(cleaned)
	const bytes = new Uint8Array(binary.length)
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i)
	}
	return bytes
}

export function bytesToBase64(bytes: Uint8Array): string {
	if (typeof Buffer !== 'undefined') {
		return Buffer.from(bytes).toString('base64')
	}
	let binary = ''
	for (const b of bytes) {
		binary += String.fromCharCode(b)
	}
	return btoa(binary)
}

// Encode a Base64 PSBT into 1 or more uppercase `UR:CRYPTO-PSBT/...` QR frames.
// Default maxFragmentLen=110 produces crisp, low-density QR frames that Blockstream Jade,
// SeedSigner, Passport, Keystone, Krux, and Coldcard Q cameras scan effortlessly.
export function encodePsbtToUrFrames(psbtBase64: string, maxFragmentLen = 110): string[] {
	const rawPsbt = base64ToBytes(psbtBase64)
	const cborMessage = cborBytes(rawPsbt)

	if (cborMessage.length <= maxFragmentLen) {
		return [`UR:CRYPTO-PSBT/${encodeBytewordsMinimal(cborMessage).toUpperCase()}`]
	}

	const seqLen = Math.ceil(cborMessage.length / maxFragmentLen)
	const fragmentLen = Math.ceil(cborMessage.length / seqLen)
	const messageChecksum = crc32(cborMessage)
	const frames: string[] = []

	for (let i = 0; i < seqLen; i++) {
		const seqNum = i + 1
		const chunk = new Uint8Array(fragmentLen)
		const slice = cborMessage.slice(i * fragmentLen, Math.min((i + 1) * fragmentLen, cborMessage.length))
		chunk.set(slice, 0)

		const headerBytes = [
			0x85, // CBOR 5-element array
			...cborUint(seqNum),
			...cborUint(seqLen),
			...cborUint(cborMessage.length),
			...cborUint(messageChecksum),
		]
		const chunkCbor = cborBytes(chunk)
		const partCbor = new Uint8Array(headerBytes.length + chunkCbor.length)
		partCbor.set(headerBytes, 0)
		partCbor.set(chunkCbor, headerBytes.length)

		frames.push(`UR:CRYPTO-PSBT/${seqNum}-${seqLen}/${encodeBytewordsMinimal(partCbor).toUpperCase()}`)
	}

	return frames
}

export class UrPsbtCollector {
	private seqLen: number | null = null
	private messageLen: number | null = null
	private expectedChecksum: number | null = null
	private readonly parts = new Map<number, Uint8Array>()
	private completePsbtBase64: string | null = null

	get progress(): {received: number; total: number; complete: boolean} {
		if (this.completePsbtBase64) {
			return {received: this.seqLen ?? 1, total: this.seqLen ?? 1, complete: true}
		}
		return {received: this.parts.size, total: this.seqLen ?? 0, complete: false}
	}

	get result(): string | null {
		return this.completePsbtBase64
	}

	receiveFrame(frame: string): {complete: boolean; psbtBase64: string | null; received: number; total: number} {
		const normalized = frame.trim().toLowerCase()
		if (!normalized.startsWith('ur:crypto-psbt/')) {
			throw new Error('Not a UR:CRYPTO-PSBT QR frame')
		}

		const rest = normalized.slice('ur:crypto-psbt/'.length)
		const segments = rest.split('/')

		if (segments.length === 1) {
			const cborMessage = decodeBytewordsMinimal(segments[0])
			const psbtBytes = decodeCborBytes(cborMessage)
			this.completePsbtBase64 = bytesToBase64(psbtBytes)
			this.seqLen = 1
			return {complete: true, psbtBase64: this.completePsbtBase64, received: 1, total: 1}
		}

		if (segments.length !== 2) {
			throw new Error('Malformed multi-part UR frame')
		}

		const partCbor = decodeBytewordsMinimal(segments[1])
		let cursor = 0
		const arr = readCborHeader(partCbor, cursor)
		if (arr.major !== 4 || arr.value !== 5) throw new Error('Expected 5-element UR part CBOR array')
		cursor = arr.next

		const seqNumHdr = readCborHeader(partCbor, cursor)
		cursor = seqNumHdr.next
		const seqLenHdr = readCborHeader(partCbor, cursor)
		cursor = seqLenHdr.next
		const msgLenHdr = readCborHeader(partCbor, cursor)
		cursor = msgLenHdr.next
		const checksumHdr = readCborHeader(partCbor, cursor)
		cursor = checksumHdr.next
		const dataHdr = readCborHeader(partCbor, cursor)
		if (dataHdr.major !== 2) throw new Error('Expected CBOR byte string fragment')
		const fragment = partCbor.slice(dataHdr.next, dataHdr.next + dataHdr.value)

		// Only collect direct sequential parts (1..seqLen)
		if (seqNumHdr.value < 1 || seqNumHdr.value > seqLenHdr.value) {
			return {complete: false, psbtBase64: null, received: this.parts.size, total: seqLenHdr.value}
		}

		if (this.expectedChecksum !== null && this.expectedChecksum !== checksumHdr.value) {
			// New UR message started; reset collector
			this.parts.clear()
		}

		this.seqLen = seqLenHdr.value
		this.messageLen = msgLenHdr.value
		this.expectedChecksum = checksumHdr.value
		this.parts.set(seqNumHdr.value, fragment)

		if (this.parts.size === this.seqLen && this.messageLen !== null) {
			const combined = new Uint8Array(this.messageLen)
			let writeOffset = 0
			for (let idx = 1; idx <= this.seqLen; idx++) {
				const part = this.parts.get(idx)
				if (!part) throw new Error(`Missing UR part ${idx}`)
				const remaining = this.messageLen - writeOffset
				const toCopy = Math.min(part.length, remaining)
				combined.set(part.subarray(0, toCopy), writeOffset)
				writeOffset += toCopy
			}
			if (crc32(combined) !== this.expectedChecksum) {
				throw new Error('Reassembled UR message failed CRC32 verification')
			}
			const psbtBytes = decodeCborBytes(combined)
			this.completePsbtBase64 = bytesToBase64(psbtBytes)
			return {complete: true, psbtBase64: this.completePsbtBase64, received: this.seqLen, total: this.seqLen}
		}

		return {complete: false, psbtBase64: null, received: this.parts.size, total: this.seqLen}
	}
}
