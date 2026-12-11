import {rpcClient} from '../bitcoind/rpc-client.js'
import {
	BuildPsbtBodySchema,
	CombinePsbtBodySchema,
	CreateWalletBodySchema,
	LabelBodySchema,
	LockUtxoBodySchema,
	PsbtStringSchema,
	RawTxBodySchema,
	RescanBodySchema,
	VerifyBip322BodySchema,
	createHttpError,
	detectAddressScriptType,
	detectScriptType,
	expandDescriptorSpecs,
	validateWalletName,
} from './validation.js'

import type {
	WalletAddressEntry,
	WalletBip322VerifyResponse,
	WalletFeeEstimates,
	WalletListResponse,
	WalletPsbtBroadcastResponse,
	WalletPsbtBuildResponse,
	WalletPsbtInspectResponse,
	WalletReceiveAddress,
	WalletSummary,
	WalletTransaction,
	WalletUtxo,
} from '#types'

type RawWalletInfo = {
	walletname: string
	txcount: number
	private_keys_enabled: boolean
	descriptors?: boolean
	scanning?: {duration: number; progress: number} | false
}

type RawBalances = {
	mine: {
		trusted: number
		untrusted_pending: number
		immature: number
	}
}

type RawDescriptorEntry = {
	desc: string
	active?: boolean
	internal?: boolean
}

type RawBlockchainInfo = {
	chain: string
	blocks: number
	pruned?: boolean
	pruneheight?: number
}

type RawTxEntry = {
	txid: string
	category: string
	amount: number
	fee?: number
	confirmations: number
	blockheight?: number
	time?: number
	timereceived?: number
	address?: string
	label?: string
	'bip125-replaceable'?: string
}

type RawUnspentEntry = {
	txid: string
	vout: number
	address?: string
	label?: string
	amount: number
	confirmations: number
	safe?: boolean
	desc?: string
}

type RawLockedOutpoint = {
	txid: string
	vout: number
}

type RawGetTransaction = {
	confirmations?: number
	decoded?: {
		vout?: {
			n: number
			value: number
			scriptPubKey?: {address?: string}
		}[]
	}
	details?: {
		address?: string
		vout?: number
		label?: string
		amount?: number
	}[]
}

const SATS_PER_BTC = 100_000_000

function btcToSat(btc: number): number {
	return Math.round(btc * SATS_PER_BTC)
}

function normalizeCategory(raw: string): 'receive' | 'send' | 'other' {
	if (raw === 'receive') return 'receive'
	if (raw === 'send') return 'send'
	return 'other'
}

export async function assertWatchOnlyWallet(rawName: string): Promise<{name: string; info: RawWalletInfo}> {
	const name = validateWalletName(rawName)
	const info = await rpcClient.walletCommand<RawWalletInfo>(name, 'getwalletinfo')
	if (info.private_keys_enabled) {
		throw createHttpError(
			403,
			`Wallet "${name}" has private keys enabled. Bitcoin Roots Umbrel Wallet only operates on watch-only wallets.`,
		)
	}
	return {name, info}
}

async function summarizeWatchOnlyWallet(name: string): Promise<WalletSummary | null> {
	try {
		const info = await rpcClient.walletCommand<RawWalletInfo>(name, 'getwalletinfo')
		if (info.private_keys_enabled) return null

		const [balances, descResult, unspent, locked] = await Promise.all([
			rpcClient.walletCommand<RawBalances>(name, 'getbalances'),
			rpcClient.walletCommand<{descriptors?: RawDescriptorEntry[]}>(name, 'listdescriptors', false).catch(() => ({
				descriptors: [],
			})),
			rpcClient.walletCommand<RawUnspentEntry[]>(name, 'listunspent', 0, 9_999_999, [], true).catch(() => []),
			rpcClient.walletCommand<RawLockedOutpoint[]>(name, 'listlockunspent').catch(() => []),
		])

		const descs = (descResult.descriptors ?? []).map((d) => d.desc)
		const primaryExternal =
			(descResult.descriptors ?? []).find((d) => d.active && !d.internal)?.desc ?? descs[0] ?? null

		return {
			name,
			watchOnly: true,
			descriptors: Boolean(info.descriptors),
			scriptType: detectScriptType(descs),
			balanceBtc: balances.mine?.trusted ?? 0,
			unconfirmedBalanceBtc: balances.mine?.untrusted_pending ?? 0,
			immatureBalanceBtc: balances.mine?.immature ?? 0,
			txCount: info.txcount ?? 0,
			utxoCount: unspent.length + locked.length,
			scanning: info.scanning ?? false,
			publicDescriptor: primaryExternal,
		}
	} catch {
		return null
	}
}

export async function listWallets(): Promise<WalletListResponse> {
	const [loadedNames, walletDir, chainInfo] = await Promise.all([
		rpcClient.command<string[]>('listwallets'),
		rpcClient.command<{wallets: {name: string}[]}>('listwalletdir').catch(() => ({wallets: []})),
		rpcClient.command<RawBlockchainInfo>('getblockchaininfo'),
	])

	const loadedSet = new Set(loadedNames)
	const summaries = (await Promise.all(loadedNames.map((n) => summarizeWatchOnlyWallet(n)))).filter(
		(w): w is WalletSummary => w !== null,
	)

	const unloadedWallets = walletDir.wallets.map((w) => w.name).filter((n) => n.length > 0 && !loadedSet.has(n))

	return {
		wallets: summaries,
		unloadedWallets,
		pruned: Boolean(chainInfo.pruned),
		pruneHeight: chainInfo.pruneheight ?? 0,
		chain: chainInfo.chain ?? 'main',
		tipHeight: chainInfo.blocks ?? 0,
	}
}

async function resolveImportTimestamp(
	rescanMode: 'now' | 'genesis' | 'height',
	rescanHeight: number | undefined,
): Promise<'now' | number> {
	if (rescanMode === 'now') return 'now'

	const chainInfo = await rpcClient.command<RawBlockchainInfo>('getblockchaininfo')
	const minHeight = chainInfo.pruned ? Math.max(0, chainInfo.pruneheight ?? 0) : 0
	const targetHeight =
		rescanMode === 'genesis' ? minHeight : Math.max(minHeight, Math.min(rescanHeight ?? 0, chainInfo.blocks))

	if (targetHeight === 0) return 0

	const hash = await rpcClient.command<string>('getblockhash', targetHeight)
	const header = await rpcClient.command<{time: number}>('getblockheader', hash)
	return Math.max(0, header.time - 7_200)
}

export async function createWatchOnlyWallet(body: unknown): Promise<WalletSummary> {
	const parsed = CreateWalletBodySchema.parse(body)
	const name = validateWalletName(parsed.name)
	const specs = expandDescriptorSpecs(parsed.descriptor)

	// Validate every descriptor with bitcoind BEFORE creating the wallet on disk
	const validatedDescriptors: {desc: string; internal: boolean; isRange: boolean}[] = []
	for (const spec of specs) {
		const info = await rpcClient.command<{
			descriptor: string
			isrange: boolean
			issolvable: boolean
			hasprivatekeys: boolean
		}>('getdescriptorinfo', spec.desc)

		if (info.hasprivatekeys) {
			throw createHttpError(
				400,
				'bitcoind detected private keys in descriptor. Only public watch-only descriptors are allowed.',
			)
		}
		validatedDescriptors.push({
			desc: info.descriptor,
			internal: spec.internal,
			isRange: info.isrange,
		})
	}

	const timestamp = await resolveImportTimestamp(parsed.rescanMode, parsed.rescanHeight)

	// Create blank watch-only descriptor wallet (disable_private_keys=true, blank=true, descriptors=true, load_on_startup=true)
	await rpcClient.command('createwallet', name, true, true, '', false, true, true)

	try {
		const importRequests = validatedDescriptors.map((item) => ({
			desc: item.desc,
			timestamp,
			active: item.isRange,
			internal: item.isRange ? item.internal : false,
			...(item.isRange ? {range: [0, 999]} : {}),
		}))

		// Import can trigger a rescan when timestamp !== 'now'; use a longer timeout and treat timeout as active background scan
		const results = await rpcClient
			.walletCommandWithTimeout<
				{success: boolean; error?: {message: string}}[]
			>(name, 120_000, 'importdescriptors', importRequests)
			.catch((err: unknown): {success: boolean; error?: {message: string}}[] => {
				if (err instanceof Error && err.name === 'TimeoutError') {
					return [{success: true}]
				}
				throw err
			})

		const failed = results.find((r) => !r.success)
		if (failed) {
			throw createHttpError(400, failed.error?.message ?? 'Failed to import descriptor into watch-only wallet.')
		}
	} catch (err) {
		await rpcClient.command('unloadwallet', name).catch(() => {})
		throw err
	}

	const summary = await summarizeWatchOnlyWallet(name)
	if (!summary) {
		throw createHttpError(500, 'Wallet was created but could not be summarized.')
	}
	return summary
}

export async function loadWatchOnlyWallet(rawName: string): Promise<WalletSummary> {
	const name = validateWalletName(rawName)
	await rpcClient.command('loadwallet', name, true)

	const info = await rpcClient.walletCommand<RawWalletInfo>(name, 'getwalletinfo')
	if (info.private_keys_enabled) {
		await rpcClient.command('unloadwallet', name).catch(() => {})
		throw createHttpError(
			403,
			`Wallet "${name}" contains private keys and was unloaded. Only watch-only wallets can be opened here.`,
		)
	}

	const summary = await summarizeWatchOnlyWallet(name)
	if (!summary) {
		throw createHttpError(500, 'Could not load wallet summary.')
	}
	return summary
}

export async function unloadWatchOnlyWallet(rawName: string): Promise<{unloaded: string}> {
	const {name} = await assertWatchOnlyWallet(rawName)
	await rpcClient.command('unloadwallet', name, false)
	return {unloaded: name}
}

export async function rescanWatchOnlyWallet(
	rawName: string,
	body: unknown,
): Promise<{started: boolean; startHeight: number}> {
	const {name} = await assertWatchOnlyWallet(rawName)
	const {startHeight} = RescanBodySchema.parse(body ?? {})
	const chainInfo = await rpcClient.command<RawBlockchainInfo>('getblockchaininfo')
	const minHeight = chainInfo.pruned ? Math.max(0, chainInfo.pruneheight ?? 0) : 0
	const safeStart = Math.max(minHeight, Math.min(startHeight, chainInfo.blocks))

	// Fire rescan in the background (bitcoind reports live progress via getwalletinfo().scanning)
	void rpcClient.walletCommandWithTimeout(name, 3_600_000, 'rescanblockchain', safeStart).catch(() => {})

	return {started: true, startHeight: safeStart}
}

export async function getWalletTransactions(rawName: string, count = 50, skip = 0): Promise<WalletTransaction[]> {
	const {name} = await assertWatchOnlyWallet(rawName)
	const safeCount = Math.max(1, Math.min(200, Math.floor(count)))
	const safeSkip = Math.max(0, Math.floor(skip))

	const raw = await rpcClient.walletCommand<RawTxEntry[]>(name, 'listtransactions', '*', safeCount, safeSkip, true)
	return raw
		.map((tx) => ({
			txid: tx.txid,
			category: normalizeCategory(tx.category),
			amountBtc: tx.amount,
			feeBtc: typeof tx.fee === 'number' ? Math.abs(tx.fee) : null,
			confirmations: tx.confirmations ?? 0,
			blockHeight: typeof tx.blockheight === 'number' ? tx.blockheight : null,
			time: tx.time ?? tx.timereceived ?? 0,
			address: tx.address ?? '',
			label: tx.label ?? '',
			replaceable: tx['bip125-replaceable'] === 'yes',
		}))
		.reverse()
}

export async function getWalletUtxos(rawName: string): Promise<WalletUtxo[]> {
	const {name} = await assertWatchOnlyWallet(rawName)
	const [unspent, lockedOutpoints] = await Promise.all([
		rpcClient.walletCommand<RawUnspentEntry[]>(name, 'listunspent', 0, 9_999_999, [], true),
		rpcClient.walletCommand<RawLockedOutpoint[]>(name, 'listlockunspent'),
	])

	// Deduplicate locked txids and fetch metadata concurrently instead of N sequential RPCs
	const uniqueLockedTxids = [...new Set(lockedOutpoints.map((o) => o.txid))]
	const lockedTxMap = new Map<string, RawGetTransaction | null>()
	await Promise.all(
		uniqueLockedTxids.map(async (txid) => {
			try {
				const tx = await rpcClient.walletCommand<RawGetTransaction>(name, 'gettransaction', txid, true, true)
				lockedTxMap.set(txid, tx)
			} catch {
				lockedTxMap.set(txid, null)
			}
		}),
	)

	const lockedEntries: WalletUtxo[] = lockedOutpoints.map((outpoint) => {
		const tx = lockedTxMap.get(outpoint.txid)
		if (!tx) {
			return {
				txid: outpoint.txid,
				vout: outpoint.vout,
				address: '',
				label: 'Locked UTXO',
				amountBtc: 0,
				amountSat: 0,
				confirmations: 0,
				safe: true,
				locked: true,
				reused: false,
				desc: '',
			}
		}
		const voutObj = tx.decoded?.vout?.find((v) => v.n === outpoint.vout)
		const detail = tx.details?.find((d) => d.vout === outpoint.vout)
		const amountBtc = voutObj?.value ?? Math.abs(detail?.amount ?? 0)
		const address = voutObj?.scriptPubKey?.address ?? detail?.address ?? ''
		return {
			txid: outpoint.txid,
			vout: outpoint.vout,
			address,
			label: detail?.label ?? '',
			amountBtc,
			amountSat: btcToSat(amountBtc),
			confirmations: tx.confirmations ?? 0,
			safe: true,
			locked: true,
			reused: false,
			desc: '',
		}
	})

	const combined: WalletUtxo[] = [
		...unspent.map((u) => ({
			txid: u.txid,
			vout: u.vout,
			address: u.address ?? '',
			label: u.label ?? '',
			amountBtc: u.amount,
			amountSat: btcToSat(u.amount),
			confirmations: u.confirmations,
			safe: u.safe !== false,
			locked: false,
			reused: false,
			desc: u.desc ?? '',
		})),
		...lockedEntries,
	]

	// Flag address reuse whenever multiple UTXOs share the same address
	const addressCounts = new Map<string, number>()
	for (const u of combined) {
		if (u.address) addressCounts.set(u.address, (addressCounts.get(u.address) ?? 0) + 1)
	}
	for (const u of combined) {
		if (u.address && (addressCounts.get(u.address) ?? 0) > 1) {
			u.reused = true
		}
	}

	return combined.sort((a, b) => b.amountSat - a.amountSat)
}

export async function setUtxoLock(
	rawName: string,
	body: unknown,
): Promise<{txid: string; vout: number; locked: boolean}> {
	const {name} = await assertWatchOnlyWallet(rawName)
	const {txid, vout, locked} = LockUtxoBodySchema.parse(body)
	// lockunspent(unlock, outputs): unlock=false locks, unlock=true unlocks
	await rpcClient.walletCommand<boolean>(name, 'lockunspent', !locked, [{txid, vout}])
	return {txid, vout, locked}
}

export async function setAddressLabel(rawName: string, body: unknown): Promise<{address: string; label: string}> {
	const {name} = await assertWatchOnlyWallet(rawName)
	const {address, label} = LabelBodySchema.parse(body)
	await rpcClient.walletCommand(name, 'setlabel', address, label)
	return {address, label}
}

async function resolveAddressType(name: string): Promise<'bech32m' | 'bech32' | 'p2sh-segwit' | 'legacy' | undefined> {
	const descResult = await rpcClient
		.walletCommand<{descriptors?: RawDescriptorEntry[]}>(name, 'listdescriptors', false)
		.catch(() => ({descriptors: []}))
	const external = (descResult.descriptors ?? []).find((d) => d.active && !d.internal)?.desc ?? ''
	if (/\btr\s*\(/.test(external)) return 'bech32m'
	if (/\b(?:wpkh|wsh)\s*\(/.test(external)) return 'bech32'
	if (/\bsh\s*\(\s*wpkh\s*\(/.test(external)) return 'p2sh-segwit'
	if (/\bpkh\s*\(/.test(external)) return 'legacy'
	return undefined
}

async function describeAddress(name: string, address: string): Promise<WalletReceiveAddress> {
	const info = await rpcClient
		.walletCommand<{labels?: string[]; desc?: string; hdkeypath?: string}>(name, 'getaddressinfo', address)
		.catch(() => ({labels: [], desc: '', hdkeypath: ''}))
	return {
		address,
		label: info.labels?.[0] ?? '',
		desc: info.desc ?? '',
		derivationPath: info.hdkeypath ?? '',
	}
}

export async function getReceiveAddress(rawName: string, forceNew = false): Promise<WalletReceiveAddress> {
	const {name} = await assertWatchOnlyWallet(rawName)

	if (!forceNew) {
		// Reuse an already-derived unused receive address if one exists so reloading doesn't burn gap limit
		const existing = await rpcClient
			.walletCommand<
				{address: string; amount: number; txids: string[]; label?: string}[]
			>(name, 'listreceivedbyaddress', 0, true, true)
			.catch(() => [])
		const unused = existing.find((e) => e.txids.length === 0)
		if (unused) {
			return describeAddress(name, unused.address)
		}
	}

	const addrType = await resolveAddressType(name)
	const address = addrType
		? await rpcClient.walletCommand<string>(name, 'getnewaddress', '', addrType)
		: await rpcClient.walletCommand<string>(name, 'getnewaddress')

	return describeAddress(name, address)
}

export async function getWalletAddresses(rawName: string): Promise<WalletAddressEntry[]> {
	const {name} = await assertWatchOnlyWallet(rawName)
	const list = await rpcClient.walletCommand<{address: string; amount: number; txids: string[]; label?: string}[]>(
		name,
		'listreceivedbyaddress',
		0,
		true,
		true,
	)

	return list.map((entry) => ({
		address: entry.address,
		label: entry.label ?? '',
		totalReceivedBtc: entry.amount,
		txCount: entry.txids.length,
		used: entry.txids.length > 0,
	}))
}

export async function getFeeEstimates(): Promise<WalletFeeEstimates> {
	const [fast, halfHour, hour, economy, mempool] = await Promise.all([
		rpcClient.command<{feerate?: number}>('estimatesmartfee', 1).catch(() => ({feerate: undefined})),
		rpcClient.command<{feerate?: number}>('estimatesmartfee', 3).catch(() => ({feerate: undefined})),
		rpcClient.command<{feerate?: number}>('estimatesmartfee', 6).catch(() => ({feerate: undefined})),
		rpcClient.command<{feerate?: number}>('estimatesmartfee', 24).catch(() => ({feerate: undefined})),
		rpcClient.command<{mempoolminfee?: number; minrelaytxfee?: number}>('getmempoolinfo').catch(() => ({
			mempoolminfee: 0.00001,
			minrelaytxfee: 0.00001,
		})),
	])

	const toSatVb = (btcPerKvB: number | undefined, fallback: number): number => {
		if (typeof btcPerKvB !== 'number' || !Number.isFinite(btcPerKvB) || btcPerKvB <= 0) return fallback
		return Math.max(1, Math.round(btcPerKvB * 100_000 * 10) / 10)
	}

	const minRelaySatVb = toSatVb(Math.max(mempool.mempoolminfee ?? 0.00001, mempool.minrelaytxfee ?? 0.00001), 1)
	const economySatVb = Math.max(minRelaySatVb, toSatVb(economy.feerate, Math.max(minRelaySatVb, 2)))
	const hourSatVb = Math.max(economySatVb, toSatVb(hour.feerate, Math.max(economySatVb, 4)))
	const halfHourSatVb = Math.max(hourSatVb, toSatVb(halfHour.feerate, Math.max(hourSatVb, 6)))
	const fastestSatVb = Math.max(halfHourSatVb, toSatVb(fast.feerate, Math.max(halfHourSatVb, 10)))

	return {
		fastestSatVb,
		halfHourSatVb,
		hourSatVb,
		economySatVb,
		minRelaySatVb,
	}
}

export async function buildPsbt(rawName: string, body: unknown): Promise<WalletPsbtBuildResponse> {
	const {name} = await assertWatchOnlyWallet(rawName)
	const req = BuildPsbtBodySchema.parse(body)

	const inputs = req.selectedInputs ?? []
	const outputs = req.recipients.map((r) => ({[r.address]: Number(r.amountBtc.toFixed(8))}))

	const options: Record<string, unknown> = {
		includeWatching: true,
		fee_rate: req.feeRateSatVb,
		replaceable: req.replaceable,
	}
	if (inputs.length > 0) {
		options['add_inputs'] = false
	}
	if (typeof req.subtractFeeFromOutput === 'number') {
		options['subtractFeeFromOutputs'] = [req.subtractFeeFromOutput]
	}

	const funded = await rpcClient.walletCommand<{psbt: string; fee: number; changepos: number}>(
		name,
		'walletcreatefundedpsbt',
		inputs,
		outputs,
		0,
		options,
		true,
		req.psbtVersion,
	)

	const decoded = await inspectPsbt({psbt: funded.psbt}).catch(() => null)
	const feeSat = btcToSat(funded.fee)
	const vsize = decoded?.vsize ?? null
	const effectiveRate = vsize && vsize > 0 ? Math.round((feeSat / vsize) * 10) / 10 : req.feeRateSatVb

	return {
		psbt: funded.psbt,
		feeBtc: funded.fee,
		feeSat,
		changePosition: funded.changepos,
		psbtVersion: req.psbtVersion,
		vsize,
		feeRateSatVb: effectiveRate,
		outputs: (decoded?.outputs ?? []).map((o, idx) => ({
			address: o.address ?? '',
			amountBtc: o.amountBtc,
			isChange: idx === funded.changepos,
		})),
	}
}

type RawDecodedPsbt = {
	tx: {
		txid: string
		vsize?: number
		vin: {txid: string; vout: number; sequence: number}[]
		vout: {value: number; scriptPubKey?: {address?: string; type?: string}}[]
	}
	psbt_version?: number
	fee?: number
	inputs?: {
		witness_utxo?: {amount: number; scriptPubKey?: {address?: string}}
		non_witness_utxo?: {vout?: {value: number; scriptPubKey?: {address?: string}}[]}
		partial_sigs?: Record<string, string>
		final_scriptwitness?: string[]
		final_scriptsig?: {hex?: string}
		taproot_key_path_sig?: string
		taproot_script_path_sigs?: unknown[]
	}[]
}

type RawAnalyzedPsbt = {
	estimated_vsize?: number
	estimated_feerate?: number
	fee?: number
	next?: string
	inputs?: {is_final?: boolean}[]
}

export async function inspectPsbt(body: unknown): Promise<WalletPsbtInspectResponse> {
	const {psbt} = PsbtStringSchema.parse(body)
	const [decoded, analyzed] = await Promise.all([
		rpcClient.command<RawDecodedPsbt>('decodepsbt', psbt.trim()),
		rpcClient.command<RawAnalyzedPsbt>('analyzepsbt', psbt.trim()).catch(() => ({}) as RawAnalyzedPsbt),
	])

	let signaturesCollected = 0
	const inputs = decoded.tx.vin.map((vin, idx) => {
		const meta = decoded.inputs?.[idx]
		const witnessAmount = meta?.witness_utxo?.amount
		const nonWitnessVout = meta?.non_witness_utxo?.vout?.[vin.vout]
		const amountBtc = typeof witnessAmount === 'number' ? witnessAmount : (nonWitnessVout?.value ?? null)
		const address = meta?.witness_utxo?.scriptPubKey?.address ?? nonWitnessVout?.scriptPubKey?.address ?? null

		const sigCount =
			Object.keys(meta?.partial_sigs ?? {}).length +
			(meta?.taproot_key_path_sig ? 1 : 0) +
			(meta?.taproot_script_path_sigs?.length ?? 0)
		const isFinal = Boolean(
			analyzed.inputs?.[idx]?.is_final || meta?.final_scriptwitness?.length || meta?.final_scriptsig?.hex,
		)
		const signed = isFinal || sigCount > 0
		signaturesCollected += isFinal && sigCount === 0 ? 1 : sigCount

		return {
			txid: vin.txid,
			vout: vin.vout,
			amountBtc,
			address,
			signed,
		}
	})

	const feeBtc = typeof decoded.fee === 'number' ? decoded.fee : analyzed.fee
	const feeSat = typeof feeBtc === 'number' ? btcToSat(feeBtc) : null
	const vsize = analyzed.estimated_vsize ?? decoded.tx.vsize ?? null
	const feeRateSatVb = feeSat !== null && vsize && vsize > 0 ? Math.round((feeSat / vsize) * 10) / 10 : null
	const rbf = decoded.tx.vin.some((vin) => vin.sequence < 0xfffffffe)
	const nextStep = analyzed.next ?? 'unknown'
	const complete = nextStep === 'extractor' || (inputs.length > 0 && inputs.every((i) => i.signed))

	return {
		txid: decoded.tx.txid,
		psbtVersion: decoded.psbt_version ?? 0,
		vsize,
		feeSat,
		feeRateSatVb,
		rbf,
		complete,
		nextStep,
		signaturesCollected,
		inputs,
		outputs: decoded.tx.vout.map((o) => ({
			address: o.scriptPubKey?.address ?? null,
			amountBtc: o.value,
			type: o.scriptPubKey?.type ?? 'unknown',
		})),
	}
}

export async function combinePsbts(body: unknown): Promise<{psbt: string; inspection: WalletPsbtInspectResponse}> {
	const {psbts} = CombinePsbtBodySchema.parse(body)
	const combined = await rpcClient.command<string>(
		'combinepsbt',
		psbts.map((p) => p.trim()),
	)
	const inspection = await inspectPsbt({psbt: combined})
	return {psbt: combined, inspection}
}

export async function broadcastPsbt(body: unknown): Promise<WalletPsbtBroadcastResponse> {
	const {psbt} = PsbtStringSchema.parse(body)
	const finalized = await rpcClient.command<{hex?: string; complete: boolean}>('finalizepsbt', psbt.trim(), true)
	if (!finalized.complete || !finalized.hex) {
		throw createHttpError(
			400,
			'PSBT is not completely signed yet. Collect all required signatures before broadcasting.',
		)
	}

	const [acceptance] = await rpcClient.command<
		{txid: string; allowed: boolean; 'reject-reason'?: string; vsize?: number; fees?: {base: number}}[]
	>('testmempoolaccept', [finalized.hex])

	if (!acceptance?.allowed) {
		throw createHttpError(
			400,
			`Transaction rejected by node mempool policy: ${acceptance?.['reject-reason'] ?? 'unknown reason'}`,
		)
	}

	const txid = await rpcClient.command<string>('sendrawtransaction', finalized.hex)
	return {
		txid,
		vsize: acceptance.vsize ?? null,
		feeSat: typeof acceptance.fees?.base === 'number' ? btcToSat(acceptance.fees.base) : null,
	}
}

export async function verifyBip322Message(body: unknown): Promise<WalletBip322VerifyResponse> {
	const {address, message, signature} = VerifyBip322BodySchema.parse(body)
	const scriptType = detectAddressScriptType(address)

	try {
		const valid = await rpcClient.command<boolean>('verifymessage', address.trim(), signature.trim(), message)
		return {
			valid,
			address: address.trim(),
			scriptType,
			note: valid
				? `Verified locally by Bitcoin Roots (${scriptType}). Note: a message proof does not prove a current balance.`
				: 'Signature did not verify for this address and message. Note: BIP322 simple proofs support native P2WPKH, P2WSH, and P2TR (plus legacy P2PKH compact).',
		}
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Verification failed'
		throw createHttpError(400, msg)
	}
}

export async function previewRawTransaction(body: unknown) {
	const {hex} = RawTxBodySchema.parse(body)
	const trimmed = hex.trim()
	const [decoded, acceptanceList] = await Promise.all([
		rpcClient.command<{
			txid: string
			vsize: number
			weight: number
			vout: {value: number; scriptPubKey?: {address?: string}}[]
		}>('decoderawtransaction', trimmed),
		rpcClient.command<
			{txid: string; allowed: boolean; 'reject-reason'?: string; vsize?: number; fees?: {base: number}}[]
		>('testmempoolaccept', [trimmed]),
	])

	const acceptance = acceptanceList[0]
	return {
		txid: decoded.txid,
		vsize: decoded.vsize,
		weight: decoded.weight,
		allowed: Boolean(acceptance?.allowed),
		rejectReason: acceptance?.['reject-reason'] ?? null,
		feeSat: typeof acceptance?.fees?.base === 'number' ? btcToSat(acceptance.fees.base) : null,
		outputs: decoded.vout.map((o) => ({
			address: o.scriptPubKey?.address ?? null,
			amountBtc: o.value,
		})),
	}
}

export async function broadcastRawTransaction(body: unknown): Promise<WalletPsbtBroadcastResponse> {
	const {hex} = RawTxBodySchema.parse(body)
	const trimmed = hex.trim()
	const [acceptance] = await rpcClient.command<
		{txid: string; allowed: boolean; 'reject-reason'?: string; vsize?: number; fees?: {base: number}}[]
	>('testmempoolaccept', [trimmed])

	if (!acceptance?.allowed) {
		throw createHttpError(
			400,
			`Transaction rejected by node mempool policy: ${acceptance?.['reject-reason'] ?? 'unknown reason'}`,
		)
	}

	const txid = await rpcClient.command<string>('sendrawtransaction', trimmed)
	return {
		txid,
		vsize: acceptance.vsize ?? null,
		feeSat: typeof acceptance.fees?.base === 'number' ? btcToSat(acceptance.fees.base) : null,
	}
}
