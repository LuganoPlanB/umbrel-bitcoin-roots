import type {FastifyInstance} from 'fastify'
import {isIP} from 'node:net'

function loopback(ip: string) {
	const mappedPrefix = '::ffff:'
	const ipv4 = ip.startsWith(mappedPrefix) ? ip.slice(mappedPrefix.length) : ip
	return ip === '::1' || ipv4 === '127.0.0.1'
}

function matchesOrigin(origin: string, host: string | string[] | undefined) {
	// Only accept a serialized browser origin. Never treat a path or userinfo as part of the authority.
	const url = URL.parse(origin)
	return (
		url !== null &&
		(url.protocol === 'https:' || url.protocol === 'http:') &&
		url.origin === origin &&
		url.host === host
	)
}

export function registerAccess(app: FastifyInstance, proxy = process.env['MANAGEMENT_PROXY_IP']) {
	if (proxy && !isIP(proxy)) throw new Error('Invalid MANAGEMENT_PROXY_IP')
	app.addHook('onRequest', async (request, reply) => {
		const path = request.routeOptions.url
		if (!path?.startsWith('/api/')) return
		reply.header('Cache-Control', 'no-store')
		const deny = () => reply.code(403).send({error: 'Forbidden'})
		const local = loopback(request.ip)
		if (path === '/api/widget/stats' || path === '/api/widget/sync') return
		// Fastify trustProxy is off. Only trust the TCP peer, never a forwarded IP.
		if (!local && request.ip !== proxy) return deny()
		const headers = request.headers
		const upgrade = headers.upgrade?.toLowerCase() === 'websocket'
		const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
		if (mutation && headers['x-roots-request'] !== '1') return deny()
		if (upgrade || mutation) {
			if (headers['sec-fetch-site'] === 'cross-site') return deny()
			const origin = headers.origin
			if (!origin) return upgrade ? deny() : undefined
			// A trusted reverse proxy may rewrite Host. Prefer its original host if supplied.
			const host = (!local && headers['x-forwarded-host']) || headers.host
			if (!matchesOrigin(origin, host)) return deny()
		}
	})
}
