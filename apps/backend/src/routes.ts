import {randomBytes} from 'node:crypto'

import fp from 'fastify-plugin'
import type {FastifyError, FastifyInstance} from 'fastify'
import PQueue from 'p-queue'
import {ZodError} from 'zod'

import * as bitcoind from './modules/bitcoind/bitcoind.js'
import * as peers from './modules/peers/peers.js'
import * as blocks from './modules/blocks/blocks.js'
import * as transactions from './modules/transactions/transactions.js'
import * as sync from './modules/sync/sync.js'
import * as stats from './modules/stats/stats.js'
import * as connect from './modules/connect/connect.js'
import * as wallet from './modules/wallet/wallet.js'
import * as walletNotify from './modules/wallet/notify.js'
import * as config from './modules/config/config.js'
import * as widgets from './modules/widgets/widgets.js'

import {type SettingsSchema} from '#settings'

const WS_TOKEN = randomBytes(16).toString('hex')

// Config mutations write shared files and restart Bitcoin Core, so run each complete operation sequentially.
const configMutationQueue = new PQueue({concurrency: 1})

// We attach a global error handler for all routes (see bottom of this file)
export default fp(async (app: FastifyInstance) => {
	const BASE = '/api'

	// bitcoind manager routes
	const bitcoindBase = `${BASE}/bitcoind`

	app.get(`${bitcoindBase}/version`, bitcoind.version)
	app.get(`${bitcoindBase}/status`, bitcoind.status)
	// app.post(`${bitcoindBase}/start`, bitcoind.start)
	// app.post(`${bitcoindBase}/stop`, bitcoind.stop)
	// app.post(`${bitcoindBase}/restart`, bitcoind.restart)
	app.get(`${bitcoindBase}/exit-info`, bitcoind.exitInfo)

	// rpc routes
	const rpcBase = `${BASE}/rpc`

	app.get(`${rpcBase}/sync`, sync.syncStatus)

	app.get(`${rpcBase}/stats`, stats.summary)

	app.get(`${rpcBase}/peers/info`, peers.peerInfo)
	app.get(`${rpcBase}/peers/count`, peers.peerCount)
	app.get(`${rpcBase}/peers/locations`, peers.peerLocations)

	app.get<{Querystring: {limit?: number}}>(
		`${rpcBase}/blocks`,
		{
			schema: {
				querystring: {
					type: 'object',
					properties: {
						limit: {type: 'integer', minimum: 1, maximum: blocks.MAX_BLOCKS_LIMIT},
					},
				},
			},
		},
		(req) => blocks.list(req.query.limit),
	)

	// connect routes
	const connectBase = `${BASE}/connect`
	app.get(`${connectBase}/details`, connect.getConnectionDetails)

	// watch-only wallet, PSBT v0/v2, and Roots tools routes
	const walletBase = `${BASE}/wallet`

	app.get(`${walletBase}/list`, wallet.listWallets)
	app.post(`${walletBase}/create`, (req) => wallet.createWatchOnlyWallet(req.body))
	app.get(`${walletBase}/fees`, wallet.getFeeEstimates)

	app.post<{Params: {name: string}}>(`${walletBase}/:name/load`, (req) => wallet.loadWatchOnlyWallet(req.params.name))
	app.post<{Params: {name: string}}>(`${walletBase}/:name/unload`, (req) =>
		wallet.unloadWatchOnlyWallet(req.params.name),
	)
	app.post<{Params: {name: string}}>(`${walletBase}/:name/rescan`, (req) =>
		wallet.rescanWatchOnlyWallet(req.params.name, req.body),
	)
	app.get<{Params: {name: string}; Querystring: {count?: number; skip?: number}}>(
		`${walletBase}/:name/transactions`,
		(req) => wallet.getWalletTransactions(req.params.name, Number(req.query.count ?? 50), Number(req.query.skip ?? 0)),
	)
	app.get<{Params: {name: string}}>(`${walletBase}/:name/utxos`, (req) => wallet.getWalletUtxos(req.params.name))
	app.post<{Params: {name: string}}>(`${walletBase}/:name/utxos/lock`, (req) =>
		wallet.setUtxoLock(req.params.name, req.body),
	)
	app.post<{Params: {name: string}}>(`${walletBase}/:name/label`, (req) =>
		wallet.setAddressLabel(req.params.name, req.body),
	)
	app.get<{Params: {name: string}}>(`${walletBase}/:name/receive`, (req) =>
		wallet.getReceiveAddress(req.params.name, false),
	)
	app.post<{Params: {name: string}}>(`${walletBase}/:name/receive/new`, (req) =>
		wallet.getReceiveAddress(req.params.name, true),
	)
	app.get<{Params: {name: string}}>(`${walletBase}/:name/addresses`, (req) =>
		wallet.getWalletAddresses(req.params.name),
	)
	app.post<{Params: {name: string}}>(`${walletBase}/:name/psbt/build`, (req) =>
		wallet.buildPsbt(req.params.name, req.body),
	)

	// wallet-free PSBT inspection, combining, broadcasting, BIP322 verification, and raw tx tools
	app.post(`${walletBase}/psbt/inspect`, (req) => wallet.inspectPsbt(req.body))
	app.post(`${walletBase}/psbt/combine`, (req) => wallet.combinePsbts(req.body))
	app.post(`${walletBase}/psbt/broadcast`, (req) => wallet.broadcastPsbt(req.body))
	app.post(`${walletBase}/tools/verify-bip322`, (req) => wallet.verifyBip322Message(req.body))
	app.post(`${walletBase}/tools/rawtx/preview`, (req) => wallet.previewRawTransaction(req.body))
	app.post(`${walletBase}/tools/rawtx/broadcast`, (req) => wallet.broadcastRawTransaction(req.body))

	// loopback-only hook invoked by bitcoind's walletnotify script
	app.post(`${BASE}/internal/wallet-notify`, async (req, reply) => {
		if (!walletNotify.isLoopbackAddress(req.ip)) {
			return reply.code(403).send({error: 'Forbidden'})
		}
		const body = (req.body ?? {}) as {wallet?: string; txid?: string}
		return walletNotify.handleWalletNotify(body.wallet ?? '', body.txid ?? '')
	})

	// config routes
	const configBase = `${BASE}/config`

	app.get(`${configBase}/settings`, config.getSettings)

	app.patch(`${configBase}/settings`, async (req) => {
		// Validation is handled in config.updateSettings(). Zod errors become 400 via the global handler.
		const patch = req.body as Partial<SettingsSchema>
		return configMutationQueue.add(() => config.updateSettings(patch))
	})

	app.post(`${configBase}/restore-defaults`, () => configMutationQueue.add(() => config.restoreDefaults()))

	app.get(`${configBase}/custom-options`, async () => ({
		lines: await config.getCustomOptions(),
	}))

	app.patch(`${configBase}/custom-options`, async (req) => {
		const {lines = ''} = req.body as {lines?: string}
		return configMutationQueue.add(async () => {
			const savedLines = await config.updateCustomOptions(lines)
			return {lines: savedLines}
		})
	})

	// umbrelOS widget routes
	const widgetBase = `${BASE}/widget`

	app.get(`${widgetBase}/stats`, widgets.stats)
	app.get(`${widgetBase}/sync`, widgets.sync)

	// websocket routes
	// Note: Fastify-Websocket plugin must already be registered via app.register(fastifyWs)
	const wsBase = `${BASE}/ws`

	// Return the CSRF token (this will be unreadable cross origin due to CORS)
	app.get(`${wsBase}/token`, (request, reply) => reply.send({token: WS_TOKEN}))

	// Check CSRF token for websocket requests
	app.addHook('preValidation', async (request, reply) => {
		// Skip if not a websocket upgrade
		if (request.headers.upgrade?.toLowerCase() !== 'websocket') return

		// Check token
		if ((request.query as {token?: string})?.token !== WS_TOKEN) return reply.code(401).send('Unauthorized')
	})

	// new blocks from bitcoind via zmq
	app.get(`${wsBase}/blocks`, {websocket: true}, blocks.wsStream)

	// new transactions from bitcoind via zmq
	app.get(`${wsBase}/transactions`, {websocket: true}, transactions.wsStream)

	// bitcoind exit events
	app.get(`${wsBase}/bitcoind/exit`, {websocket: true}, bitcoind.wsExitStream)

	// live watch-only wallet tx notifications from bitcoind walletnotify
	app.get(`${wsBase}/wallet`, {websocket: true}, walletNotify.wsStream)

	// Global error handler
	// Catches *all* uncaught errors from any route / hook
	// Normalises the response to `{ error: "...msg..." }`
	// – Zod → 400
	// – everything else → 500 (unless Fastify set its own status)
	app.setErrorHandler((err: FastifyError | ZodError, _req, reply): void => {
		const status =
			err instanceof ZodError
				? 400 // bad request / validation
				: (err.statusCode ?? 500) // Fastify may have set one

		let message: string

		if (err instanceof ZodError) {
			// Surface only the first validation error to keep the response concise for the tooltip
			message = err.issues[0]?.message ?? err.message
		} else {
			message = err.message || 'Internal Server Error'
		}

		reply.status(status).send({error: message})
	})
})
