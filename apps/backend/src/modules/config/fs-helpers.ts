import {randomBytes} from 'node:crypto'
import fse from 'fs-extra'

// If `filePath` exists, copy it to `filePath.bak`, overwriting any existing backup.
async function backupFile(filePath: string): Promise<void> {
	const exists = await fse.pathExists(filePath)
	if (!exists) return
	const backupPath = `${filePath}.bak`
	await atomicWriteFile(backupPath, await fse.readFile(filePath, 'utf8'))
}

// Write file contents to a file atomically by writing to a tmp file and then renaming it to the final path
async function atomicWriteFile(filePath: string, contents: string): Promise<void> {
	const suffix = `${Date.now()}-${randomBytes(4).toString('hex')}`
	const tmpPath = `${filePath}.${suffix}.tmp`
	try {
		await fse.writeFile(tmpPath, contents, {encoding: 'utf8', mode: 0o600, flag: 'wx'})
		await fse.rename(tmpPath, filePath)
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'EEXIST') await fse.remove(tmpPath).catch(() => {})
		throw err
	}
}

export async function writeWithBackup(filePath: string, contents: string) {
	await backupFile(filePath)
	await atomicWriteFile(filePath, contents)
}
