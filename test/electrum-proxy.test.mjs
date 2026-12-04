import assert from 'node:assert/strict'
import net from 'node:net'
import {after, test} from 'node:test'
import {startElectrumProxy, stopElectrumProxy} from '../dist/modules/electrum/proxy.js'

after(async () => {
	await stopElectrumProxy()
})

test('Electrum TCP forwarder bridges clients to loopback target and stops cleanly', async () => {
	// Mock loopback Electrum JSON-RPC server
	const upstream = net.createServer((socket) => {
		let buffer = ''
		socket.on('data', (chunk) => {
			buffer += chunk.toString('utf8')
			const newlineIdx = buffer.indexOf('\n')
			if (newlineIdx === -1) return
			const req = JSON.parse(buffer.slice(0, newlineIdx))
			socket.write(JSON.stringify({jsonrpc: '2.0', id: req.id, result: ['Bitcoin Roots', '1.4']}) + '\n')
			socket.end()
		})
	})

	await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
	const upstreamPort = upstream.address().port

	try {
		const proxyPort = await startElectrumProxy(0, upstreamPort)
		assert.ok(proxyPort > 0)

		const response = await new Promise((resolve, reject) => {
			const client = net.connect({host: '127.0.0.1', port: proxyPort}, () => {
				client.write('{"id":1,"method":"server.version","params":["test","1.4"]}\n')
			})
			let data = ''
			client.setTimeout(5_000, () => client.destroy(new Error('proxy timeout')))
			client.on('error', reject)
			client.on('data', (chunk) => {
				data += chunk.toString('utf8')
				if (data.includes('\n')) {
					client.end()
					resolve(JSON.parse(data.trim()))
				}
			})
		})

		assert.deepEqual(response, {jsonrpc: '2.0', id: 1, result: ['Bitcoin Roots', '1.4']})
		await stopElectrumProxy()
	} finally {
		await new Promise((resolve) => upstream.close(resolve))
	}
})
