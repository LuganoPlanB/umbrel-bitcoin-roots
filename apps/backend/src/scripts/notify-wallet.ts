// Lightweight zero-dependency walletnotify helper for Bitcoin Roots.
// Invoked by bitcoind via `walletnotify=node /app/dist/scripts/notify-wallet.js %w %s`.
// Posts the wallet name and txid to the local backend over loopback HTTP and always exits 0
// so bitcoind never logs noisy runCommand errors during backend startup or restart.
import {request} from 'node:http'

const wallet = process.argv[2] ?? ''
const txid = process.argv[3] ?? ''

if (wallet && /^[0-9a-f]{64}$/i.test(txid)) {
	const payload = JSON.stringify({wallet, txid})
	const port = Number(process.env['PORT'] || 3000)

	const req = request(
		{
			hostname: '127.0.0.1',
			port: Number.isFinite(port) && port > 0 ? port : 3000,
			path: '/api/internal/wallet-notify',
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Content-Length': Buffer.byteLength(payload),
			},
			agent: false,
			timeout: 3_000,
		},
		(res) => {
			res.resume()
		},
	)

	req.on('timeout', () => {
		req.destroy()
	})
	req.on('error', () => {
		// Backend may be restarting; exit cleanly
	})
	req.end(payload)
}
