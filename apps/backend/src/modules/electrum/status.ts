import path from 'node:path'
import {readdir, rm, stat} from 'node:fs/promises'

import type {ElectrumIndexStatus, ElectrumStatus} from '#types'
import {BITCOIN_DIR} from '../../lib/paths.js'
import {rpcClient} from '../bitcoind/rpc-client.js'
import {getSettings} from '../config/config.js'
import {cumulativeWorkAtHeight, IndexEtaTracker, workProgress} from './eta.js'

type RawIndexEntry = {synced?: boolean; best_block_height?: number}
type RawIndexInfo = Record<string, RawIndexEntry>
type RawBlockchainInfo = {blocks?: number; headers?: number; initialblockdownload?: boolean}
type RawChainTxStats = {txcount?: number}

const REMOVABLE_ELECTRUM_INDEXES = ['txoscriptindex', 'txospenderindex'] as const
const SIZE_CACHE_TTL_MS = 60_000
const SAMPLER_INTERVAL_MS = 30_000

type SizeSnapshot = {totalBytes: number; removableBytes: number}
let cachedSize: {chain: string; snapshot: SizeSnapshot; expiresAt: number} | undefined
let pendingSize: Promise<SizeSnapshot> | undefined
const etaTracker = new IndexEtaTracker()
let samplerTimer: ReturnType<typeof setInterval> | undefined

export function stopElectrumProgressSampler(): void {
	if (samplerTimer) {
		clearInterval(samplerTimer)
		samplerTimer = undefined
	}
}

export function startElectrumProgressSampler(): void {
	if (samplerTimer) return
	samplerTimer = setInterval(() => {
		void getElectrumStatus()
			.then((status) => {
				if (!status.enabled || status.synced) stopElectrumProgressSampler()
			})
			.catch(() => {
				// bitcoind may still be starting up; retry on next interval
			})
	}, SAMPLER_INTERVAL_MS)
	samplerTimer.unref()
}

function chainSubdir(chain: string | undefined): string {
	switch (chain) {
		case 'test':
			return 'testnet3'
		case 'testnet4':
			return 'testnet4'
		case 'signet':
			return 'signet'
		case 'regtest':
			return 'regtest'
		default:
			return ''
	}
}

async function directorySizeBytes(rootPath: string): Promise<number> {
	let total = 0
	const stack = [rootPath]

	while (stack.length > 0) {
		const current = stack.pop()
		if (!current) continue
		let entries
		try {
			entries = await readdir(current, {withFileTypes: true})
		} catch {
			// Index directory may not exist yet before bitcoind creates it
			continue
		}

		for (const entry of entries) {
			const fullPath = path.join(current, entry.name)
			if (entry.isDirectory()) {
				stack.push(fullPath)
			} else if (entry.isFile()) {
				try {
					const info = await stat(fullPath)
					total += info.size
				} catch {
					// LevelDB compaction can remove SST files mid-scan; skip vanished entries
				}
			}
		}
	}

	return total
}

async function getElectrumIndexSizes(chain: string): Promise<SizeSnapshot> {
	const now = Date.now()
	if (cachedSize && cachedSize.chain === chain && cachedSize.expiresAt > now) {
		return cachedSize.snapshot
	}
	if (pendingSize) return pendingSize

	const indexesRoot = path.join(BITCOIN_DIR, chainSubdir(chain), 'indexes')
	pendingSize = Promise.all([
		directorySizeBytes(path.join(indexesRoot, 'txindex')),
		directorySizeBytes(path.join(indexesRoot, 'txoscriptindex')),
		directorySizeBytes(path.join(indexesRoot, 'txospenderindex')),
	])
		.then(([txBytes, scriptBytes, spenderBytes]) => {
			const removableBytes = scriptBytes + spenderBytes
			const snapshot: SizeSnapshot = {totalBytes: txBytes + removableBytes, removableBytes}
			cachedSize = {chain, snapshot, expiresAt: Date.now() + SIZE_CACHE_TTL_MS}
			return snapshot
		})
		.finally(() => {
			pendingSize = undefined
		})

	return pendingSize
}

export function invalidateElectrumIndexSizeCache(): void {
	cachedSize = undefined
}

function conflictError(message: string): Error & {statusCode: number} {
	const err = new Error(message) as Error & {statusCode: number}
	err.statusCode = 409
	return err
}

export async function purgeElectrumIndexes(): Promise<{deletedBytes: number}> {
	const settings = await getSettings()
	if (settings['electrum']) {
		throw conflictError('Disable Built-in Electrum Server before deleting its index files.')
	}

	// Refuse deletion if bitcoind still has either Electrum-specific index loaded (e.g., via custom bitcoin.conf).
	const activeIndexes = await rpcClient.command<RawIndexInfo>('getindexinfo').catch(() => ({}) as RawIndexInfo)
	if (activeIndexes['txoscriptindex'] || activeIndexes['txospenderindex']) {
		throw conflictError('Electrum indexes are still active in bitcoind; disable custom index flags before deleting.')
	}

	const chain = typeof settings['chain'] === 'string' ? settings['chain'] : 'main'
	const indexesRoot = path.join(BITCOIN_DIR, chainSubdir(chain), 'indexes')
	const sizes = await Promise.all(
		REMOVABLE_ELECTRUM_INDEXES.map((name) => directorySizeBytes(path.join(indexesRoot, name))),
	)
	const deletedBytes = sizes.reduce((sum, n) => sum + n, 0)

	await Promise.all(
		REMOVABLE_ELECTRUM_INDEXES.map((name) => rm(path.join(indexesRoot, name), {recursive: true, force: true})),
	)

	invalidateElectrumIndexSizeCache()
	etaTracker.reset()
	return {deletedBytes}
}

function toIndexStatus(
	entry: RawIndexEntry | undefined,
	tipHeight: number,
	chain: string,
	tipTxCount?: number,
): ElectrumIndexStatus | null {
	if (!entry) return null
	const synced = Boolean(entry.synced)
	const bestBlockHeight = typeof entry.best_block_height === 'number' ? entry.best_block_height : 0
	return {
		synced,
		bestBlockHeight,
		progress: workProgress(bestBlockHeight, tipHeight, synced, chain, tipTxCount),
	}
}

function computeBottleneckEta(
	entries: Array<[string, ElectrumIndexStatus | null]>,
	tipHeight: number,
	chain: string,
	tipTxCount?: number,
): number | null {
	const totalWork = cumulativeWorkAtHeight(tipHeight, tipHeight, chain, tipTxCount)
	let maxEta: number | null = null
	for (const [name, idx] of entries) {
		if (!idx || idx.synced) continue
		const work = cumulativeWorkAtHeight(idx.bestBlockHeight, tipHeight, chain, tipTxCount)
		const eta = etaTracker.record(name, work, totalWork, false)
		if (eta === null) return null
		if (maxEta === null || eta > maxEta) maxEta = eta
	}
	return maxEta
}

export async function getElectrumStatus(): Promise<ElectrumStatus> {
	const settings = await getSettings()
	const enabled = Boolean(settings['electrum'])
	const chain = typeof settings['chain'] === 'string' ? settings['chain'] : 'main'

	if (!enabled) {
		etaTracker.reset()
		stopElectrumProgressSampler()
		const sizes = await getElectrumIndexSizes(chain)
		return {
			enabled: false,
			synced: false,
			progress: 0,
			blockHeight: 0,
			tipHeight: 0,
			etaSeconds: null,
			indexSizeBytes: 0,
			removableIndexSizeBytes: sizes.removableBytes,
			indexes: {txindex: null, txoscriptindex: null, txospenderindex: null},
		}
	}

	const [indexInfo, chainInfo, txStats, sizes] = await Promise.all([
		rpcClient.command<RawIndexInfo>('getindexinfo').catch(() => ({}) as RawIndexInfo),
		rpcClient.command<RawBlockchainInfo>('getblockchaininfo').catch(() => ({}) as RawBlockchainInfo),
		chain === 'main'
			? rpcClient.command<RawChainTxStats>('getchaintxstats', 1).catch(() => ({}) as RawChainTxStats)
			: Promise.resolve({} as RawChainTxStats),
		getElectrumIndexSizes(chain),
	])

	const tipHeight = Math.max(chainInfo.blocks ?? 0, chainInfo.headers ?? 0)
	const tipTxCount = typeof txStats.txcount === 'number' ? txStats.txcount : undefined

	const txindex = toIndexStatus(indexInfo['txindex'], tipHeight, chain, tipTxCount)
	const txoscriptindex = toIndexStatus(indexInfo['txoscriptindex'], tipHeight, chain, tipTxCount)
	const txospenderindex = toIndexStatus(indexInfo['txospenderindex'], tipHeight, chain, tipTxCount)

	const entries: Array<[string, ElectrumIndexStatus | null]> = [
		['txindex', txindex],
		['txoscriptindex', txoscriptindex],
		['txospenderindex', txospenderindex],
	]
	const blockHeight = Math.min(...entries.map(([, idx]) => idx?.bestBlockHeight ?? 0))
	const allIndexesSynced = Boolean(txindex?.synced && txoscriptindex?.synced && txospenderindex?.synced)
	const synced = allIndexesSynced && !chainInfo.initialblockdownload
	const progress = synced ? 1 : Math.min(...entries.map(([, idx]) => idx?.progress ?? 0))

	let etaSeconds: number | null = null
	if (synced) {
		etaTracker.reset()
		stopElectrumProgressSampler()
	} else if (tipHeight > 0) {
		startElectrumProgressSampler()
		etaSeconds = computeBottleneckEta(entries, tipHeight, chain, tipTxCount)
	}

	return {
		enabled: true,
		synced,
		progress,
		blockHeight: synced ? tipHeight : blockHeight,
		tipHeight,
		etaSeconds,
		indexSizeBytes: sizes.totalBytes,
		removableIndexSizeBytes: sizes.removableBytes,
		indexes: {txindex, txoscriptindex, txospenderindex},
	}
}
