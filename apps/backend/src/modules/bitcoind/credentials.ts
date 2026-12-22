export function rpcCredentials() {
	const password = process.env['RPC_PASS']
	if (!password?.trim()) throw new Error('RPC_PASS must be configured')
	return {username: process.env['RPC_USER'] || 'umbrel', password}
}
