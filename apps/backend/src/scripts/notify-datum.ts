// Lightweight zero-dependency blocknotify helper for Umbrel's DATUM Gateway app.
// Invoked by bitcoind via `blocknotify=node /app/dist/scripts/notify-datum.js`.
// Swallows network/timeout errors and always exits 0 so bitcoind never logs noisy
// runCommand errors while DATUM is stopped or restarting.
import {request} from 'node:http'

// Internal Docker bridge service exposed by Umbrel's DATUM app (plain HTTP only on private LAN)
const req = request(
	{
		hostname: 'datum_datum_1',
		port: 21000,
		path: '/NOTIFY',
		method: 'GET',
		agent: false,
		timeout: 5_000,
	},
	(res) => {
		res.resume()
	},
)

req.on('timeout', () => {
	req.destroy()
})

req.on('error', () => {
	// DATUM may be stopped or not installed; exit cleanly
})

req.end()
