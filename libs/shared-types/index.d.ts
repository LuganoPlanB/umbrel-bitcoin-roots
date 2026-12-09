// Shared type declarations from the backend and ui

export type BitcoindVersion = {
	implementation: string
	version: string
}

export type BitcoindStatus = {
	running: boolean
	startedAt: number | null
	error: Error | null
	// TODO: we probably don't want to pid to the UI, but nice to have in dev right now
	pid: number | null
}

type BitcoindLifecycleResult = 'started' | 'stopped' | 'no_op'

export type BitcoindLifecycleResponse = {
	running: boolean
	pid: number | null
	result: BitcoindLifecycleResult
}

export type ExitInfo = {
	code: number | null
	sig: NodeJS.Signals | null
	logTail: string[]
	message: string
}

export type PeerCount = {
	total: number
	byNetwork: Record<string, {inbound: number; outbound: number; total: number}>
}

// Partial type of getpeerinfo
export type PeerInfo = {
	id: number
	addr: string
	addrlocal?: string
	network: string
	relaytxes: boolean
	lastsend: number
	lastrecv: number
	bytessent: number
	bytesrecv: number
	conntime: number
	pingtime: number
	pingwait: number
	version: number
	subver: string
	inbound: boolean
}

export type PeerLocation = {
	addr: string
	network: string
	location: [number, number]
}

export type PeerLocationsResponse = {
	userLocation: [number, number]
	peers: PeerLocation[]
}

export type RawTransaction = {
	txid: string
	fee?: number // fee in BTC (not available for coinbase)
	vsize: number
	weight: number
}

// subset of getblock (verbosity 2) that we care about
export type RawBlock = {
	hash: string
	height: number
	time: number
	nTx: number
	size: number
	weight: number
	tx: RawTransaction[]
}

// Unified block type used throughout the app (backend cache, API, frontend)
export type Block = {
	hash: string
	height: number
	time: number
	size: number
	weight: number
	txCount: number
	subsidySat: number
	feesSat: number
	feeRates: {p10: number; p50: number; p90: number}
	transactionGrid: {size: number; numberOfBlocks: number}[]
}

// TODO: Replace these 2 below with actual types
export type SummaryResponse = {
	networkInfo: unknown
	blockchainInfo: unknown
	peerInfo: unknown
}

export type StatusResponse = {
	running: boolean
	pid: number
}

export type SyncStatus = {
	syncProgress: number
	isInitialBlockDownload: boolean
	blockHeight: number
	validatedHeaderHeight: number
}

export type Stats = {
	peers: number // total connections
	mempoolBytes: number // Total memory usage for the mempool in bytes
	chainBytes: number // the estimated size of the block and undo files on disk in bytes
	uptimeSec: number // seconds since bitcoind started (0 if down)
}

export type ConnectionDetails = {
	p2p: {
		tor: {
			host: string
			port: string
			uri: string
		}
		local: {
			host: string
			port: string
			uri: string
		}
	}
	rpc: {
		tor: {
			host: string
			port: string
			username: string
			password: string
			uri: string
		}
		local: {
			host: string
			port: string
			username: string
			password: string
			uri: string
		}
	}
}

export type WalletScanState =
	| {
			duration: number
			progress: number
	  }
	| false

export type WalletSummary = {
	name: string
	watchOnly: boolean
	descriptors: boolean
	scriptType: 'taproot' | 'segwit' | 'nested-segwit' | 'multisig' | 'descriptor'
	balanceBtc: number
	unconfirmedBalanceBtc: number
	immatureBalanceBtc: number
	txCount: number
	utxoCount: number
	scanning: WalletScanState
	publicDescriptor: string | null
}

export type WalletListResponse = {
	wallets: WalletSummary[]
	unloadedWallets: string[]
	pruned: boolean
	pruneHeight: number
	chain: string
	tipHeight: number
}

export type WalletTransaction = {
	txid: string
	category: 'receive' | 'send' | 'other'
	amountBtc: number
	feeBtc: number | null
	confirmations: number
	blockHeight: number | null
	time: number
	address: string
	label: string
	replaceable: boolean
}

export type WalletUtxo = {
	txid: string
	vout: number
	address: string
	label: string
	amountBtc: number
	amountSat: number
	confirmations: number
	safe: boolean
	locked: boolean
	reused: boolean
	desc: string
}

export type WalletReceiveAddress = {
	address: string
	label: string
	desc: string
	derivationPath: string
}

export type WalletAddressEntry = {
	address: string
	label: string
	totalReceivedBtc: number
	txCount: number
	used: boolean
}

export type WalletFeeEstimates = {
	fastestSatVb: number
	halfHourSatVb: number
	hourSatVb: number
	economySatVb: number
	minRelaySatVb: number
}

export type WalletPsbtBuildRequest = {
	recipients: {address: string; amountBtc: number}[]
	feeRateSatVb: number
	replaceable?: boolean
	psbtVersion?: 0 | 2
	selectedInputs?: {txid: string; vout: number}[]
	subtractFeeFromOutput?: number | null
}

export type WalletPsbtBuildResponse = {
	psbt: string
	feeBtc: number
	feeSat: number
	changePosition: number
	psbtVersion: 0 | 2
	vsize: number | null
	feeRateSatVb: number
	outputs: {address: string; amountBtc: number; isChange: boolean}[]
}

export type WalletPsbtInspectResponse = {
	txid: string
	psbtVersion: number
	vsize: number | null
	feeSat: number | null
	feeRateSatVb: number | null
	rbf: boolean
	complete: boolean
	nextStep: string
	signaturesCollected: number
	inputs: {
		txid: string
		vout: number
		amountBtc: number | null
		address: string | null
		signed: boolean
	}[]
	outputs: {
		address: string | null
		amountBtc: number
		type: string
	}[]
}

export type WalletPsbtBroadcastResponse = {
	txid: string
	vsize: number | null
	feeSat: number | null
}

export type WalletBip322VerifyResponse = {
	valid: boolean
	address: string
	scriptType: string
	note: string
}

export type WalletRawTxPreviewResponse = {
	txid: string
	vsize: number
	weight: number
	allowed: boolean
	rejectReason: string | null
	feeSat: number | null
	outputs: {address: string | null; amountBtc: number}[]
}

export type WalletNotifyEvent = {
	type: 'tx'
	wallet: string
	txid: string
	category: 'receive' | 'send' | 'other'
	amountBtc: number
	confirmations: number
	blockHeight: number | null
	time: number
}
