import {rpcCredentials} from '../bitcoind/credentials.js'
import type {ConnectionDetails} from '#types'
import {readFile} from 'node:fs/promises'

// Read on every request: Tor creates these files asynchronously on first boot.
async function onionHost(kind: 'P2P' | 'RPC'): Promise<string> {
	const file = process.env[`${kind}_HIDDEN_SERVICE_FILE`]
	if (file) {
		try {
			const hostname = (await readFile(file, 'utf8')).trim()
			if (/^[a-z2-7]{56}\.onion$/.test(hostname)) return hostname
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
		}
		return 'notyetset.onion'
	}
	return process.env[`${kind}_HIDDEN_SERVICE`] ?? 'notyetset.onion'
}

export async function getConnectionDetails(incoming: readonly string[] = []): Promise<ConnectionDetails> {
	const localHost = process.env['DEVICE_DOMAIN_NAME'] ?? '127.0.0.1'

	// P2P
	const p2pPort = process.env['P2P_PORT'] ?? '8333'
	const p2pTorHost = await onionHost('P2P')

	// RPC
	const rpcPort = process.env['RPC_PORT'] ?? '8332'
	const rpcTorHost = await onionHost('RPC')

	return {
		p2p: {
			tor: {
				enabled: incoming.includes('tor'),
				host: p2pTorHost,
				port: p2pPort,
				uri: `${p2pTorHost}:${p2pPort}`,
			},
			local: {
				enabled: incoming.includes('clearnet'),
				host: localHost,
				port: p2pPort,
				uri: `${localHost}:${p2pPort}`,
			},
		},

		rpc: {tor: {host: rpcTorHost, port: rpcPort}, local: {host: localHost, port: rpcPort}},
	}
}

export function getRpcCredentials() {
	return rpcCredentials()
}
