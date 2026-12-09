import {z} from 'zod'

export const WALLET_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,63}$/

// Reject any private extended key prefix (mainnet & testnet) or Base58 WIF private key material
const PRIVATE_EXTENDED_KEY_RE = /\b[xyzuvt]prv[1-9A-HJ-NP-Za-km-z]{20,}\b/i
const WIF_KEY_RE = /\b(?:5[HJK][1-9A-HJ-NP-Za-km-z]{49}|[KLc9][1-9A-HJ-NP-Za-km-z]{50,51})\b/
const HEX_PRIVKEY_RE = /\b[0-9a-f]{64}\b/i

export function createHttpError(statusCode: number, message: string): Error & {statusCode: number} {
	const err = new Error(message) as Error & {statusCode: number}
	err.statusCode = statusCode
	return err
}

export function validateWalletName(name: string): string {
	const trimmed = name.trim()
	if (!WALLET_NAME_RE.test(trimmed) || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
		throw createHttpError(
			400,
			'Wallet name must be 1 to 64 characters using letters, numbers, spaces, hyphens, dots, or underscores.',
		)
	}
	return trimmed
}

function stripBracketedOrigins(input: string): string {
	let out = ''
	let depth = 0
	for (const ch of input) {
		if (ch === '[') depth++
		else if (ch === ']' && depth > 0) depth--
		else if (depth === 0) out += ch
	}
	return out
}

export function assertPublicOnlyDescriptor(raw: string): void {
	if (PRIVATE_EXTENDED_KEY_RE.test(raw) || WIF_KEY_RE.test(raw)) {
		throw createHttpError(
			400,
			'Private keys detected. Bitcoin Roots Umbrel Wallet is strictly watch-only and refuses xprv/zprv/WIF keys.',
		)
	}
	// Strip checksums (#xxxxxxxx) and bracketed key origins ([8hex/...]) before checking for raw 64-hex private keys
	const stripped = stripBracketedOrigins(raw).replaceAll(/#[a-z0-9]{8}/gi, '')
	if (HEX_PRIVKEY_RE.test(stripped) && !/\b(?:02|03)[0-9a-f]{64}\b/i.test(stripped)) {
		// 64-hex inside tr(...) is an x-only Taproot pubkey, which is valid public key material
		if (!/\btr\s*\(/.test(raw)) {
			throw createHttpError(400, 'Possible raw private key material detected. Only public descriptors are allowed.')
		}
	}
}

export type ParsedDescriptorSpec = {
	desc: string
	internal: boolean
}

// Expand multipath `<0;1>` descriptors or split multi-line receive/change descriptors.
// Strips any stale `#checksum` so bitcoind's `getdescriptorinfo` computes the canonical checksum.
export function expandDescriptorSpecs(input: string): ParsedDescriptorSpec[] {
	const lines = input
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l.length > 0 && !l.startsWith('#'))

	if (lines.length === 0) {
		throw createHttpError(400, 'Provide at least one public output descriptor.')
	}

	const specs: ParsedDescriptorSpec[] = []
	for (const line of lines) {
		assertPublicOnlyDescriptor(line)
		const withoutChecksum = line.replace(/#[a-z0-9]{8}$/i, '').trim()

		// Handle BIP 389 multipath `<0;1>` (or `<0;1>/*`)
		if (withoutChecksum.includes('<0;1>')) {
			specs.push({desc: withoutChecksum.replaceAll('<0;1>', '0'), internal: false})
			specs.push({desc: withoutChecksum.replaceAll('<0;1>', '1'), internal: true})
			continue
		}

		const isInternal = /\/1\/\*\)?$/.test(withoutChecksum)
		specs.push({desc: withoutChecksum, internal: isInternal})
	}

	// If the user supplied a single external `/0/*` descriptor, automatically derive the matching `/1/*` change descriptor
	// so PSBT change outputs work seamlessly without manual setup.
	if (specs.length === 1 && !specs[0].internal && /\/0\/\*(\)+)$/.test(specs[0].desc)) {
		const changeDesc = specs[0].desc.replace(/\/0\/\*(\)+)$/, '/1/*$1')
		specs.push({desc: changeDesc, internal: true})
	}

	return specs
}

export function detectScriptType(
	descriptors: string[],
): 'taproot' | 'segwit' | 'nested-segwit' | 'multisig' | 'descriptor' {
	const joined = descriptors.join('\n')
	if (/\b(?:multi|sortedmulti|wsh)\s*\(/.test(joined)) return 'multisig'
	if (/\btr\s*\(/.test(joined)) return 'taproot'
	if (/\bsh\s*\(\s*wpkh\s*\(/.test(joined)) return 'nested-segwit'
	if (/\bwpkh\s*\(/.test(joined)) return 'segwit'
	return 'descriptor'
}

export function detectAddressScriptType(address: string): string {
	const lower = address.trim().toLowerCase()
	if (lower.startsWith('bc1p') || lower.startsWith('tb1p') || lower.startsWith('bcrt1p')) return 'P2TR (Taproot)'
	if (lower.startsWith('bc1q') || lower.startsWith('tb1q') || lower.startsWith('bcrt1q')) {
		return lower.length > 46 ? 'P2WSH (Native SegWit Script)' : 'P2WPKH (Native SegWit)'
	}
	if (address.startsWith('1') || address.startsWith('m') || address.startsWith('n')) return 'P2PKH (Legacy)'
	if (address.startsWith('3') || address.startsWith('2')) return 'P2SH (Wrapped / Script)'
	return 'Unknown'
}

export const CreateWalletBodySchema = z.object({
	name: z.string().min(1).max(64),
	descriptor: z.string().min(10).max(16_384),
	rescanMode: z.enum(['now', 'genesis', 'height']).default('now'),
	rescanHeight: z.number().int().min(0).optional(),
})

export const RescanBodySchema = z.object({
	startHeight: z.number().int().min(0).default(0),
})

export const LockUtxoBodySchema = z.object({
	txid: z.string().regex(/^[0-9a-f]{64}$/i, 'Invalid txid'),
	vout: z.number().int().min(0),
	locked: z.boolean(),
})

export const LabelBodySchema = z.object({
	address: z.string().min(14).max(120),
	label: z.string().max(120),
})

export const BuildPsbtBodySchema = z.object({
	recipients: z
		.array(
			z.object({
				address: z.string().min(14).max(120),
				amountBtc: z.number().positive().max(21_000_000),
			}),
		)
		.min(1)
		.max(25),
	feeRateSatVb: z.number().positive().max(10_000),
	replaceable: z.boolean().default(true),
	psbtVersion: z.union([z.literal(0), z.literal(2)]).default(0),
	selectedInputs: z
		.array(
			z.object({
				txid: z.string().regex(/^[0-9a-f]{64}$/i),
				vout: z.number().int().min(0),
			}),
		)
		.optional(),
	subtractFeeFromOutput: z.number().int().min(0).nullable().optional(),
})

export const PsbtStringSchema = z.object({
	psbt: z.string().min(16).max(500_000),
})

export const CombinePsbtBodySchema = z.object({
	psbts: z.array(z.string().min(16).max(500_000)).min(2).max(16),
})

export const VerifyBip322BodySchema = z.object({
	address: z.string().min(14).max(120),
	message: z.string().max(65_536),
	signature: z.string().min(1).max(65_536),
})

export const RawTxBodySchema = z.object({
	hex: z
		.string()
		.regex(/^[0-9a-f]+$/i, 'Raw transaction must be valid hexadecimal')
		.min(20)
		.max(800_000),
})
