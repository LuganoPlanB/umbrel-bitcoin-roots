import path from 'node:path'
import {readdir, rm, stat} from 'node:fs/promises'

import type {ElectrumIndexStatus, ElectrumStatus} from '#types'
import {BITCOIN_DIR} from '../../lib/paths.js'
import {rpcClient} from '../bitcoind/rpc-client.js'
import {getSettings} from '../config/config.js'

type RawIndexEntry = {synced?: boolean; best_block_height?: number}
type RawIndexInfo = Record<string, RawIndexEntry>
type RawBlockchainInfo = {blocks?: number; headers?: number; initialblockdownload?: boolean}

const REMOVABLE_ELECTRUM_INDEXES = ['txoscriptindex', 'txospenderindex'] as const
const SIZE_CACHE_TTL_MS = 60_000
const ETA_WINDOW_MS = 180_000
const ETA_MIN_SPAN_MS = 4_000

type SizeSnapshot = {totalBytes: number; removableBytes: number}
let cachedSize: {chain: string; snapshot: SizeSnapshot; expiresAt: number} | undefined
let pendingSize: Promise<SizeSnapshot> | undefined
let progressSamples: Array<{ts: number; blockHeight: number}> = []

function estimateEtaSeconds(blockHeight: number, tipHeight: number, now = Date.now()): number | null {
	if (tipHeight <= 0 || blockHeight >= tipHeight) {
		progressSamples = []
		return null
	}

	const last = progressSamples.at(-1)
	if (last && blockHeight < last.blockHeight) {
		progressSamples = []
	}

	const cutoff = now - ETA_WINDOW_MS
	progressSamples = progressSamples.filter((s) => s.ts >= cutoff)

	if (!last || now - last.ts >= 2_500 || blockHeight > last.blockHeight) {
		progressSamples.push({ts: now, blockHeight})
	}

	const oldest = progressSamples[0]
	if (!oldest) return null
	const elapsedMs = now - oldest.ts
	const deltaBlocks = blockHeight - oldest.blockHeight
	if (elapsedMs < ETA_MIN_SPAN_MS || deltaBlocks <= 0) return null

	const blocksPerSec = deltaBlocks / (elapsedMs / 1000)
	return Math.max(1, Math.round((tipHeight - blockHeight) / blocksPerSec))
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
	progressSamples = []
	return {deletedBytes}
}

function toIndexStatus(entry: RawIndexEntry | undefined): ElectrumIndexStatus | null {
	if (!entry) return null
	return {
		synced: Boolean(entry.synced),
		bestBlockHeight: typeof entry.best_block_height === 'number' ? entry.best_block_height : 0,
	}
}

export async function getElectrumStatus(): Promise<ElectrumStatus> {
	const settings = await getSettings()
	const enabled = Boolean(settings['electrum'])
	const chain = typeof settings['chain'] === 'string' ? settings['chain'] : 'main'

	if (!enabled) {
		progressSamples = []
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

	const [indexInfo, chainInfo, sizes] = await Promise.all([
		rpcClient.command<RawIndexInfo>('getindexinfo').catch(() => ({}) as RawIndexInfo),
		rpcClient.command<RawBlockchainInfo>('getblockchaininfo').catch(() => ({}) as RawBlockchainInfo),
		getElectrumIndexSizes(chain),
	])

	const txindex = toIndexStatus(indexInfo['txindex'])
	const txoscriptindex = toIndexStatus(indexInfo['txoscriptindex'])
	const txospenderindex = toIndexStatus(indexInfo['txospenderindex'])

	const tipHeight = Math.max(chainInfo.blocks ?? 0, chainInfo.headers ?? 0)
	const heights = [txindex, txoscriptindex, txospenderindex].map((idx) => idx?.bestBlockHeight ?? 0)
	const blockHeight = Math.min(...heights)
	const allIndexesSynced = Boolean(txindex?.synced && txoscriptindex?.synced && txospenderindex?.synced)
	const synced = allIndexesSynced && !chainInfo.initialblockdownload

	let progress = 0
	if (synced) {
		progress = 1
		progressSamples = []
	} else if (tipHeight > 0) {
		progress = Math.min(0.999, Math.max(0, blockHeight / tipHeight))
	}

	const etaSeconds = synced ? null : estimateEtaSeconds(blockHeight, tipHeight)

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
