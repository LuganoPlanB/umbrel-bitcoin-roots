import assert from 'node:assert/strict'
import {test} from 'node:test'

import {calcSyncPercent, isSyncingStage, syncStage} from '../apps/ui/src/lib/sync-progress.ts'

test('syncStage distinguishes initial loading from IBD and synced stages', () => {
	assert.equal(syncStage(undefined), 'loading')
	assert.equal(isSyncingStage('loading'), false)

	assert.equal(
		syncStage({blockHeight: 0, validatedHeaderHeight: 0, syncProgress: 1, isInitialBlockDownload: true}),
		'pre-headers',
	)
	assert.equal(isSyncingStage('pre-headers'), true)

	assert.equal(
		syncStage({blockHeight: 0, validatedHeaderHeight: 1000, syncProgress: 0, isInitialBlockDownload: true}),
		'headers',
	)
	assert.equal(isSyncingStage('headers'), true)

	assert.equal(
		syncStage({blockHeight: 500, validatedHeaderHeight: 1000, syncProgress: 0.5, isInitialBlockDownload: true}),
		'IBD',
	)
	assert.equal(isSyncingStage('IBD'), true)

	assert.equal(
		syncStage({blockHeight: 1000, validatedHeaderHeight: 1000, syncProgress: 0.9999, isInitialBlockDownload: false}),
		'synced',
	)
	assert.equal(isSyncingStage('synced'), false)
	assert.equal(
		calcSyncPercent({
			blockHeight: 1000,
			validatedHeaderHeight: 1000,
			syncProgress: 0.9999,
			isInitialBlockDownload: false,
		}),
		100,
	)
})
