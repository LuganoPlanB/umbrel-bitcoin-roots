// Bitcoin mainnet historical cumulative transaction curve (block height -> cumulative txs).
// Anchored at the top to live `getchaintxstats` so progress and ETA reflect real indexing work
// rather than block count (blocks 0..300k contain ~3% of all transactions, while blocks 300k..tip
// contain ~97%).
const MAINNET_TX_CURVE: ReadonlyArray<readonly [height: number, txCount: number]> = [
	[0, 1],
	[100_000, 232_000],
	[150_000, 1_570_000],
	[200_000, 7_250_000],
	[250_000, 21_700_000],
	[300_000, 38_400_000],
	[350_000, 64_500_000],
	[400_000, 114_500_000],
	[450_000, 191_000_000],
	[500_000, 283_500_000],
	[550_000, 357_000_000],
	[600_000, 465_000_000],
	[650_000, 571_000_000],
	[700_000, 670_000_000],
	[750_000, 756_000_000],
	[800_000, 868_000_000],
	[850_000, 1_030_000_000],
	[900_000, 1_195_000_000],
]

const AVG_TX_PER_MODERN_BLOCK = 2_400
const ETA_WINDOW_MS = 15 * 60_000 // 15-minute sliding window smooths out LevelDB compactions
const ETA_MIN_SPAN_MS = 30_000 // wait 30s of real samples before displaying an ETA
const MAX_ETA_SECONDS = 30 * 24 * 3600 // cap sanity bound at 30 days

export function cumulativeWorkAtHeight(height: number, tipHeight: number, chain: string, tipTxCount?: number): number {
	const clamped = Math.max(0, Math.min(height, Math.max(tipHeight, height)))
	if (chain !== 'main' || tipHeight <= 0) return clamped

	const lastPoint = MAINNET_TX_CURVE.at(-1)
	if (!lastPoint) return clamped
	const [lastHeight, lastTx] = lastPoint
	const effectiveTipTx =
		typeof tipTxCount === 'number' && tipTxCount > lastTx
			? tipTxCount
			: lastTx + Math.max(0, tipHeight - lastHeight) * AVG_TX_PER_MODERN_BLOCK

	if (clamped >= lastHeight) {
		if (tipHeight <= lastHeight) return lastTx
		const frac = Math.min(1, (clamped - lastHeight) / (tipHeight - lastHeight))
		return lastTx + frac * (effectiveTipTx - lastTx)
	}

	for (let i = 1; i < MAINNET_TX_CURVE.length; i++) {
		const prev = MAINNET_TX_CURVE[i - 1]
		const next = MAINNET_TX_CURVE[i]
		if (!prev || !next) continue
		const [h0, tx0] = prev
		const [h1, tx1] = next
		if (clamped <= h1) {
			const frac = (clamped - h0) / (h1 - h0)
			return tx0 + frac * (tx1 - tx0)
		}
	}

	return effectiveTipTx
}

export function workProgress(
	height: number,
	tipHeight: number,
	synced: boolean,
	chain: string,
	tipTxCount?: number,
): number {
	if (synced) return 1
	if (tipHeight <= 0 || height <= 0) return 0
	const totalWork = cumulativeWorkAtHeight(tipHeight, tipHeight, chain, tipTxCount)
	if (totalWork <= 0) return 0
	const doneWork = cumulativeWorkAtHeight(height, tipHeight, chain, tipTxCount)
	return Math.min(0.999, Math.max(0, doneWork / totalWork))
}

type Sample = {ts: number; work: number}

export class IndexEtaTracker {
	private readonly samples = new Map<string, Sample[]>()

	reset(): void {
		this.samples.clear()
	}

	record(name: string, work: number, totalWork: number, synced: boolean, now = Date.now()): number | null {
		if (synced || totalWork <= 0 || work >= totalWork) {
			this.samples.delete(name)
			return null
		}

		let list = this.samples.get(name) ?? []
		const last = list.at(-1)
		if (last && work < last.work) {
			list = []
		}

		const cutoff = now - ETA_WINDOW_MS
		list = list.filter((s) => s.ts >= cutoff)

		if (!last || now - last.ts >= 4_500 || work > last.work) {
			list.push({ts: now, work})
		}
		this.samples.set(name, list)

		const oldest = list[0]
		if (!oldest) return null
		const elapsedMs = now - oldest.ts
		const deltaWork = work - oldest.work
		if (elapsedMs < ETA_MIN_SPAN_MS || deltaWork <= 0) return null

		const workPerSec = deltaWork / (elapsedMs / 1000)
		const remainingSeconds = Math.round((totalWork - work) / workPerSec)
		return Math.min(MAX_ETA_SECONDS, Math.max(1, remainingSeconds))
	}
}
