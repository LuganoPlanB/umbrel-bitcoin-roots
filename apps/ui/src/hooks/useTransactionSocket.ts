import {useEffect, useRef} from 'react'

import {subscribeWebSocket} from '../lib/websocket.js'

// Callback-based WebSocket subscription so 30 Hz transaction pings never trigger React re-renders.
export function useTransactionSocket(onTxPing: (count: number) => void): void {
	const onTxPingRef = useRef(onTxPing)
	onTxPingRef.current = onTxPing

	useEffect(() => {
		return subscribeWebSocket('transactions', {
			onMessage: (e) => {
				if (document.hidden) return
				try {
					// The backend sends one “txPing” frame every 33 ms, with
					// `count` = number of transactions in that slice.
					const {type, count = 1} = JSON.parse(e.data)
					if (type === 'txPing' && count > 0) onTxPingRef.current(count)
				} catch {
					// fallback for unexpected payloads
					onTxPingRef.current(1)
				}
			},
		})
	}, [])
}
