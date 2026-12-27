import type {BitcoindStatus} from '#types'

// A failed refresh can still have cached data. Only a successful, explicit
// running=false response confirms that the node is stopped.
export function nodeStatus(status: BitcoindStatus | undefined, unavailable: boolean) {
	if (unavailable || typeof status?.running !== 'boolean') return 'unavailable'
	return status.running ? 'running' : 'stopped'
}
