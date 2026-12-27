import {EventEmitter} from 'node:events'
import {isIPv4} from 'node:net'
import type WebSocket from 'ws'

import {rpcClient} from '../bitcoind/rpc-client.js'
import {assertWatchOnlyWallet} from './wallet.js'

import type {WalletNotifyEvent} from '#types'

const walletEvents = new EventEmitter()
walletEvents.setMaxListeners(64)

// Keep a bounded dedupe cache of `(wallet:txid:confirmed)` so repeated walletnotify triggers
// for the same mempool/confirmed state do not spam duplicate toast notifications.
const MAX_SEEN_KEYS = 256
const seenNotifications = new Set<string>()

function markSeen(key: string): boolean {
	if (seenNotifications.has(key)) return false
	if (seenNotifications.size >= MAX_SEEN_KEYS) {
		const oldest = seenNotifications.values().next().value
		if (oldest !== undefined) seenNotifications.delete(oldest)
	}
	seenNotifications.add(key)
	return true
}

export function isLoopbackAddress(ip: string | undefined): boolean {
	if (!ip) return false
	const normalized = ip.startsWith('::ffff:') ? ip.slice(7) : ip
	if (normalized === '::1') return true
	return isIPv4(normalized) && normalized.startsWith('127.')
}

type RawGetTx = {
	txid: string
	amount: number
	confirmations?: number
	blockheight?: number
	time?: number
	timereceived?: number
	details?: {category?: string; amount?: number}[]
}

export async function handleWalletNotify(walletName: string, txid: string): Promise<{emitted: boolean}> {
	if (!walletName || !/^[0-9a-f]{64}$/i.test(txid)) return {emitted: false}

	try {
		const {name} = await assertWatchOnlyWallet(walletName)
		const tx = await rpcClient.walletCommand<RawGetTx>(name, 'gettransaction', txid, true)
		const confirmations = tx.confirmations ?? 0
		const stateTag = confirmations > 0 ? 'confirmed' : 'mempool'

		if (!markSeen(`${name}:${txid}:${stateTag}`)) {
			return {emitted: false}
		}

		// Determine primary direction (receive vs send) from amount or details
		let category: 'receive' | 'send' | 'other' = 'other'
		if (tx.amount > 0) {
			category = 'receive'
		} else if (tx.amount < 0) {
			category = 'send'
		} else if (tx.details?.some((d) => d.category === 'send')) {
			category = 'send'
		} else if (tx.details?.some((d) => d.category === 'receive')) {
			category = 'receive'
		}

		const event: WalletNotifyEvent = {
			type: 'tx',
			wallet: name,
			txid,
			category,
			amountBtc: tx.amount,
			confirmations,
			blockHeight: typeof tx.blockheight === 'number' ? tx.blockheight : null,
			time: tx.time ?? tx.timereceived ?? Math.floor(Date.now() / 1000),
		}

		walletEvents.emit('tx', event)
		return {emitted: true}
	} catch {
		// Wallet may be a non-watch-only wallet or unloaded during shutdown
		return {emitted: false}
	}
}

export function wsStream(socket: WebSocket) {
	const onTx = (event: WalletNotifyEvent) => {
		if (socket.readyState === socket.OPEN) {
			socket.send(JSON.stringify(event))
		}
	}

	walletEvents.on('tx', onTx)
	socket.on('close', () => {
		walletEvents.off('tx', onTx)
	})
}
