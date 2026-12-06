import net from 'node:net'
import {startElectrumProgressSampler, stopElectrumProgressSampler} from './status.js'

// Bitcoin Roots binds its built-in Electrum server strictly to IPv4 loopback (127.0.0.1:50001).
// This lightweight TCP forwarder bridges the container interface (0.0.0.0:50003) and our Tor
// hidden service to bitcoind's loopback Electrum listener with zero extra containers or binaries.
const IDLE_TIMEOUT_MS = 600_000 // matches Roots' 10-minute Electrum idle timeout

let server: net.Server | undefined
let listeningPort: number | undefined
const activeSockets = new Set<net.Socket>()

function parsePort(value: string | undefined, fallback: number): number {
	const parsed = Number.parseInt(value ?? '', 10)
	return Number.isInteger(parsed) && parsed > 0 && parsed <= 65_535 ? parsed : fallback
}

function attachSocket(client: net.Socket, targetPort: number): void {
	const upstream = net.connect({host: '127.0.0.1', port: targetPort})
	client.setNoDelay(true)
	upstream.setNoDelay(true)
	client.setTimeout(IDLE_TIMEOUT_MS)
	upstream.setTimeout(IDLE_TIMEOUT_MS)

	activeSockets.add(client)
	activeSockets.add(upstream)

	let cleaned = false
	const cleanup = () => {
		if (cleaned) return
		cleaned = true
		activeSockets.delete(client)
		activeSockets.delete(upstream)
		if (!client.destroyed) client.destroy()
		if (!upstream.destroyed) upstream.destroy()
	}

	client.on('error', cleanup)
	client.on('timeout', cleanup)
	client.on('close', cleanup)
	upstream.on('error', cleanup)
	upstream.on('timeout', cleanup)
	upstream.on('close', cleanup)

	client.pipe(upstream)
	upstream.pipe(client)
}

export async function startElectrumProxy(
	listenPort = parsePort(process.env['ELECTRUM_PORT'], 50003),
	targetPort = parsePort(process.env['ELECTRUM_INTERNAL_PORT'], 50001),
): Promise<number> {
	if (server && listeningPort === listenPort) return listenPort
	if (server) await stopElectrumProxy()

	const nextServer = net.createServer((client) => attachSocket(client, targetPort))
	nextServer.on('error', (err) => {
		console.error('[electrum-proxy] server error:', err.message)
	})

	await new Promise<void>((resolve, reject) => {
		nextServer.once('error', reject)
		nextServer.listen(listenPort, '0.0.0.0', () => {
			nextServer.off('error', reject)
			resolve()
		})
	})

	const address = nextServer.address()
	const boundPort = typeof address === 'object' && address ? address.port : listenPort
	server = nextServer
	listeningPort = boundPort
	return boundPort
}

export async function stopElectrumProxy(): Promise<void> {
	const current = server
	server = undefined
	listeningPort = undefined

	for (const socket of activeSockets) {
		socket.destroy()
	}
	activeSockets.clear()

	if (!current) return
	await new Promise<void>((resolve) => {
		current.close(() => resolve())
	})
}

export async function syncElectrumProxy(enabled: boolean): Promise<void> {
	if (enabled) {
		await startElectrumProxy()
		startElectrumProgressSampler()
	} else {
		stopElectrumProgressSampler()
		await stopElectrumProxy()
	}
}
