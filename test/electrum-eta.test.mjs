import assert from 'node:assert/strict'
import {test} from 'node:test'
import {cumulativeWorkAtHeight, IndexEtaTracker, workProgress} from '../dist/modules/electrum/eta.js'

test('mainnet work progress weights early sparse blocks realistically by transaction volume', () => {
	const tipHeight = 980_000
	const tipTxCount = 1_380_000_000

	const p300k = workProgress(300_000, tipHeight, false, 'main', tipTxCount)
	const p700k = workProgress(700_000, tipHeight, false, 'main', tipTxCount)
	const pSynced = workProgress(tipHeight, tipHeight, true, 'main', tipTxCount)

	// Blocks 0..300k hold ~2.8% of total transactions, not 30.6%
	assert.ok(p300k > 0.02 && p300k < 0.04, `expected ~2.8% at 300k, got ${p300k}`)
	// Block 700k is roughly halfway through total transactions (~48.5%)
	assert.ok(p700k > 0.45 && p700k < 0.55, `expected ~48.5% at 700k, got ${p700k}`)
	assert.equal(pSynced, 1)
})

test('IndexEtaTracker waits for warmup window and computes stable remaining seconds', () => {
	const tracker = new IndexEtaTracker()
	const tip = 980_000
	const total = cumulativeWorkAtHeight(tip, tip, 'main', 1_380_000_000)

	// First sample + <30s elapsed -> still estimating
	assert.equal(tracker.record('txoscriptindex', 100_000_000, total, false, 0), null)
	assert.equal(tracker.record('txoscriptindex', 101_000_000, total, false, 15_000), null)

	// After 60s at 100,000 tx/s -> remaining (1,380M - 106M) = 1,274M txs -> 12,740s
	const eta = tracker.record('txoscriptindex', 106_000_000, total, false, 60_000)
	assert.equal(eta, 12_740)

	// Synced clears history and returns null
	assert.equal(tracker.record('txoscriptindex', total, total, true, 70_000), null)
})
