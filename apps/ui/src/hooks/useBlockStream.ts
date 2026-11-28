import {useEffect} from 'react'
import {useQueryClient} from '@tanstack/react-query'

import {subscribeWebSocket} from '../lib/websocket.js'
import {useSyncStageWithError} from './useSyncStatus'
import {blockStreamHandlers} from '../lib/block-stream.js'

// Single global WebSocket for real-time block updates.
// Call once in the app shell (Layout). On new block, updates every
// ['rpc', 'blocks', *] query cache so all consumers (home page cubes,
// insights charts) stay in sync without their own WebSocket connections.

export function useBlockStream() {
	const qc = useQueryClient()
	const {stage, isError} = useSyncStageWithError()

	useEffect(() => {
		// A restarted backend can accept sockets before Bitcoin Roots' RPC is ready.
		// Reconnect and catch up when the polled RPC query recovers.
		if (stage !== 'synced' || isError) return

		return subscribeWebSocket('blocks', blockStreamHandlers(qc))
	}, [stage, isError, qc])
}
