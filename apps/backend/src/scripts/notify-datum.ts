// Lightweight zero-dependency blocknotify helper for Umbrel's DATUM Gateway app.
// Invoked by bitcoind via `blocknotify=node /app/dist/scripts/notify-datum.js`.
// Swallows network/timeout errors and always exits 0 so bitcoind never logs noisy
// runCommand errors while DATUM is stopped or restarting.
const DATUM_NOTIFY_URL = 'http://datum_datum_1:21000/NOTIFY'

try {
	await fetch(DATUM_NOTIFY_URL, {signal: AbortSignal.timeout(5_000)})
} catch {
	// DATUM may be stopped or not installed; exit cleanly
}
