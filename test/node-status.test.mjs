import assert from 'node:assert/strict'
import {test} from 'node:test'
import {nodeStatus} from '../apps/ui/src/lib/node-status.ts'

test('the dashboard only reports an explicit boolean node status', () => {
	assert.equal(nodeStatus({running: true}, false), 'running')
	assert.equal(nodeStatus({running: false}, false), 'stopped')
	for (const status of [undefined, null, {}, {running: 'false'}, {running: 0}]) {
		assert.equal(nodeStatus(status, false), 'unavailable')
	}
})

test('failed or paused requests override cached status until a successful refresh', () => {
	for (const status of [undefined, {running: true}, {running: false}]) {
		assert.equal(nodeStatus(status, true), 'unavailable')
	}
	assert.equal(nodeStatus({running: true}, false), 'running')
})
