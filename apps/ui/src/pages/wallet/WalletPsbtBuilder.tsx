import {useEffect, useMemo, useRef, useState} from 'react'
import QrSvg from '@wojtekmaj/react-qr-svg'
import copy from 'copy-to-clipboard'
import {Camera, Check, CheckCircle2, Copy, Download, Layers, Pause, Play, RotateCcw, Send, Upload} from 'lucide-react'
import {toast} from 'sonner'

import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Switch} from '@/components/ui/switch'
import {Textarea} from '@/components/ui/textarea'
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from '@/components/ui/alert-dialog'

import {
	useBroadcastPsbt,
	useBuildPsbt,
	useCombinePsbts,
	useInspectPsbt,
	useWalletFees,
	useWalletUtxos,
} from '@/hooks/useWallet'
import {base64ToBytes, bytesToBase64, encodePsbtToUrFrames, UrPsbtCollector} from '@/lib/ur-psbt'
import {formatDisplayAmount, truncateMiddle} from '@/lib/wallet-import'
import {outpointKey} from './WalletUtxos'

import type {WalletPsbtBuildResponse, WalletPsbtInspectResponse} from '#types'

type Step = 1 | 2 | 3

type BarcodeDetectorLike = {
	detect: (source: HTMLVideoElement) => Promise<{rawValue: string}[]>
}

function getBarcodeDetectorCtor(): (new (opts: {formats: string[]}) => BarcodeDetectorLike) | null {
	const w = globalThis as unknown as {BarcodeDetector?: new (opts: {formats: string[]}) => BarcodeDetectorLike}
	return typeof w.BarcodeDetector === 'function' ? w.BarcodeDetector : null
}

function AnimatedUrQr({psbtBase64}: {psbtBase64: string}) {
	const [density, setDensity] = useState<'normal' | 'compact'>('normal')
	const [paused, setPaused] = useState(false)
	const [frameIndex, setFrameIndex] = useState(0)

	const frames = useMemo(
		() => encodePsbtToUrFrames(psbtBase64, density === 'normal' ? 100 : 180),
		[psbtBase64, density],
	)

	useEffect(() => {
		setFrameIndex(0)
	}, [frames])

	useEffect(() => {
		if (paused || frames.length <= 1) return
		const id = setInterval(() => {
			setFrameIndex((prev) => (prev + 1) % frames.length)
		}, 280)
		return () => clearInterval(id)
	}, [paused, frames.length])

	const currentFrame = frames[frameIndex % frames.length] ?? ''

	return (
		<div className='flex flex-col items-center gap-3'>
			{/* High-contrast white quiet zone so Blockstream Jade / SeedSigner / Passport cameras lock on immediately */}
			<div className='p-3 rounded-2xl bg-white shadow-lg'>
				<QrSvg value={currentFrame} width={220} height={220} level='L' bgColor='#FFFFFF' fgColor='#111111' />
			</div>

			<div className='flex items-center gap-2 text-[11px] text-white/60'>
				<span className='font-mono'>
					UR:CRYPTO-PSBT ·{' '}
					{frames.length > 1 ? `Frame ${(frameIndex % frames.length) + 1} / ${frames.length}` : 'Single QR'}
				</span>
				{frames.length > 1 && (
					<button
						type='button'
						onClick={() => setPaused((p) => !p)}
						className='inline-flex items-center gap-1 rounded-md bg-white/8 hover:bg-white/15 px-2 py-0.5 text-white cursor-pointer'
					>
						{paused ? <Play className='w-3 h-3' /> : <Pause className='w-3 h-3' />}
						{paused ? 'Resume' : 'Pause'}
					</button>
				)}
				<button
					type='button'
					onClick={() => setDensity((d) => (d === 'normal' ? 'compact' : 'normal'))}
					className='rounded-md bg-white/8 hover:bg-white/15 px-2 py-0.5 text-white/80 cursor-pointer'
					title='Switch QR frame density for camera distance'
				>
					{density === 'normal' ? 'Larger QR' : 'Fewer Frames'}
				</button>
			</div>
		</div>
	)
}

export function WalletPsbtBuilder({
	walletName,
	unit,
	privacyBlur,
	selectedKeys,
	onClearSelection,
	onBroadcastSuccess,
}: {
	walletName: string
	unit: 'btc' | 'sats'
	privacyBlur: boolean
	selectedKeys: Set<string>
	onClearSelection: () => void
	onBroadcastSuccess: () => void
}) {
	const {data: utxos = []} = useWalletUtxos(walletName)
	const {data: fees} = useWalletFees()
	const buildPsbt = useBuildPsbt(walletName)
	const inspectPsbt = useInspectPsbt()
	const combinePsbts = useCombinePsbts()
	const broadcastPsbt = useBroadcastPsbt()

	const [step, setStep] = useState<Step>(1)
	const [recipient, setRecipient] = useState('')
	const [amountBtc, setAmountBtc] = useState('')
	const [sendMax, setSendMax] = useState(false)
	const [feeRate, setFeeRate] = useState('')
	const [replaceable, setReplaceable] = useState(true)
	const [psbtVersion, setPsbtVersion] = useState<0 | 2>(0)

	const [built, setBuilt] = useState<WalletPsbtBuildResponse | null>(null)
	const [signedPsbtInput, setSignedPsbtInput] = useState('')
	const [collectedPsbts, setCollectedPsbts] = useState<string[]>([])
	const [inspection, setInspection] = useState<WalletPsbtInspectResponse | null>(null)
	const [copied, setCopied] = useState(false)
	const [broadcastTxid, setBroadcastTxid] = useState<string | null>(null)

	// Optional webcam UR scanner (active in secure contexts with BarcodeDetector)
	const [scannerOpen, setScannerOpen] = useState(false)
	const [scanProgress, setScanProgress] = useState<{received: number; total: number}>({received: 0, total: 0})
	const videoRef = useRef<HTMLVideoElement>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)

	const selectedUtxos = useMemo(
		() => utxos.filter((u) => !u.locked && selectedKeys.has(outpointKey(u))),
		[utxos, selectedKeys],
	)
	const availableTotalBtc = useMemo(() => {
		const pool = selectedUtxos.length > 0 ? selectedUtxos : utxos.filter((u) => !u.locked)
		return pool.reduce((sum, u) => sum + u.amountBtc, 0)
	}, [selectedUtxos, utxos])

	const effectiveFeeRate = useMemo(() => {
		const parsed = Number.parseFloat(feeRate)
		if (Number.isFinite(parsed) && parsed > 0) return parsed
		return fees?.halfHourSatVb ?? 4
	}, [feeRate, fees])

	const canUseWebcam =
		typeof window !== 'undefined' &&
		window.isSecureContext &&
		Boolean(navigator.mediaDevices?.getUserMedia) &&
		Boolean(getBarcodeDetectorCtor())

	// Webcam QR scanner lifecycle
	useEffect(() => {
		if (!scannerOpen) return
		const Detector = getBarcodeDetectorCtor()
		if (!Detector || !navigator.mediaDevices?.getUserMedia) return

		let cancelled = false
		let stream: MediaStream | null = null
		let rafId = 0
		const collector = new UrPsbtCollector()
		const detector = new Detector({formats: ['qr_code']})

		const start = async () => {
			try {
				stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}})
				if (cancelled || !videoRef.current) return
				videoRef.current.srcObject = stream
				await videoRef.current.play()

				const tick = async () => {
					if (cancelled || !videoRef.current) return
					try {
						const codes = await detector.detect(videoRef.current)
						for (const code of codes) {
							const raw = code.rawValue.trim()
							if (raw.toLowerCase().startsWith('ur:crypto-psbt/')) {
								const res = collector.receiveFrame(raw)
								setScanProgress({received: res.received, total: res.total})
								if (res.complete && res.psbtBase64) {
									setSignedPsbtInput(res.psbtBase64)
									setScannerOpen(false)
									toast.success('Scanned signed PSBT from QR')
									return
								}
							} else if (raw.startsWith('cHNidP')) {
								setSignedPsbtInput(raw)
								setScannerOpen(false)
								toast.success('Scanned signed Base64 PSBT')
								return
							}
						}
					} catch {
						// frame decode error; keep scanning
					}
					rafId = requestAnimationFrame(() => void tick())
				}
				rafId = requestAnimationFrame(() => void tick())
			} catch (err) {
				toast.error(err instanceof Error ? err.message : 'Camera access failed')
				setScannerOpen(false)
			}
		}

		void start()

		return () => {
			cancelled = true
			if (rafId) cancelAnimationFrame(rafId)
			stream?.getTracks().forEach((t) => t.stop())
		}
	}, [scannerOpen])

	const handleBuild = async (e: React.FormEvent) => {
		e.preventDefault()
		const amt = sendMax ? availableTotalBtc : Number.parseFloat(amountBtc)
		if (!recipient.trim()) {
			toast.error('Enter a destination Bitcoin address')
			return
		}
		if (!Number.isFinite(amt) || amt <= 0) {
			toast.error('Enter a valid amount in BTC')
			return
		}

		try {
			const res = await buildPsbt.mutateAsync({
				recipients: [{address: recipient.trim(), amountBtc: amt}],
				feeRateSatVb: effectiveFeeRate,
				replaceable,
				psbtVersion,
				selectedInputs: selectedUtxos.length > 0 ? selectedUtxos.map((u) => ({txid: u.txid, vout: u.vout})) : undefined,
				subtractFeeFromOutput: sendMax ? 0 : null,
			})
			setBuilt(res)
			setCollectedPsbts([])
			setInspection(null)
			setSignedPsbtInput('')
			setBroadcastTxid(null)
			setStep(2)
			toast.success(`Unsigned PSBT v${res.psbtVersion} built`)
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to build PSBT')
		}
	}

	const handleDownloadPsbt = () => {
		if (!built?.psbt) return
		const bytes = base64ToBytes(built.psbt)
		const blob = new Blob([bytes.buffer as ArrayBuffer], {type: 'application/octet-stream'})
		const url = URL.createObjectURL(blob)
		const a = document.createElement('a')
		a.href = url
		a.download = `${walletName.toLowerCase().replace(/\s+/g, '-')}-unsigned.psbt`
		a.click()
		URL.revokeObjectURL(url)
		toast.success('Downloaded unsigned .psbt file')
	}

	const handleCopyBase64 = () => {
		if (!built?.psbt) return
		copy(built.psbt)
		setCopied(true)
		toast.success('Unsigned PSBT Base64 copied')
		setTimeout(() => setCopied(false), 1_500)
	}

	const handleSignedFile = async (file: File | undefined) => {
		if (!file) return
		try {
			const buffer = new Uint8Array(await file.arrayBuffer())
			// Detect raw binary PSBT magic (`psbt\xff` = 0x70 0x73 0x62 0x74 0xff) vs UTF-8 Base64 text
			const isBinaryPsbt =
				buffer.length > 5 &&
				buffer[0] === 0x70 &&
				buffer[1] === 0x73 &&
				buffer[2] === 0x62 &&
				buffer[3] === 0x74 &&
				buffer[4] === 0xff
			const psbtStr = isBinaryPsbt ? bytesToBase64(buffer) : new TextDecoder().decode(buffer).trim()
			setSignedPsbtInput(psbtStr)
			await handleInspectSigned(psbtStr)
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Could not read PSBT file')
		}
	}

	const handleInspectSigned = async (rawInput?: string) => {
		const candidate = (rawInput ?? signedPsbtInput).trim()
		if (!candidate) {
			toast.error('Paste or upload a signed PSBT first')
			return
		}
		try {
			// If we already collected partial signatures (multisig), merge them via combinepsbt
			if (collectedPsbts.length > 0 && !collectedPsbts.includes(candidate)) {
				const merged = await combinePsbts.mutateAsync([...collectedPsbts, candidate])
				setCollectedPsbts([merged.psbt])
				setSignedPsbtInput(merged.psbt)
				setInspection(merged.inspection)
				if (merged.inspection.complete) setStep(3)
				toast.success('Merged partial signatures via combinepsbt')
				return
			}

			const res = await inspectPsbt.mutateAsync(candidate)
			setCollectedPsbts([candidate])
			setInspection(res)
			if (res.complete) {
				setStep(3)
				toast.success('Signed PSBT verified and ready to broadcast')
			} else {
				toast.info(`PSBT decoded (${res.signaturesCollected} signature(s) collected — add another signer for multisig)`)
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Invalid PSBT')
		}
	}

	const handleBroadcast = async () => {
		const finalPsbt = collectedPsbts[0] ?? signedPsbtInput.trim()
		if (!finalPsbt) return
		try {
			const res = await broadcastPsbt.mutateAsync(finalPsbt)
			setBroadcastTxid(res.txid)
			onClearSelection()
			toast.success('Transaction broadcast to Bitcoin network', {description: truncateMiddle(res.txid, 12, 10)})
			onBroadcastSuccess()
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Broadcast failed')
		}
	}

	const handleReset = () => {
		setStep(1)
		setBuilt(null)
		setSignedPsbtInput('')
		setCollectedPsbts([])
		setInspection(null)
		setBroadcastTxid(null)
		setScannerOpen(false)
	}

	return (
		<div className='flex flex-col gap-5'>
			{/* 3-Step Pipeline Indicator */}
			<div className='flex items-center justify-between gap-2 rounded-2xl bg-[#191616]/80 border border-white/10 px-4 py-2.5 text-[12px]'>
				{[
					{n: 1 as const, label: '1. Select & Build'},
					{n: 2 as const, label: '2. Sign Offline (QR / .psbt)'},
					{n: 3 as const, label: '3. Verify & Broadcast'},
				].map((s) => {
					const active = step === s.n
					const done = step > s.n || Boolean(broadcastTxid)
					let stepTone = 'text-white/40'
					if (active) stepTone = 'text-[#FF9F2D] font-medium'
					else if (done) stepTone = 'text-[#3DD68C]'
					return (
						<button
							key={s.n}
							type='button'
							disabled={s.n > 1 && !built}
							onClick={() => (s.n === 1 || built ? setStep(s.n) : undefined)}
							className={`flex items-center gap-1.5 transition-colors ${stepTone} ${s.n === 1 || built ? 'cursor-pointer' : 'cursor-not-allowed'}`}
						>
							{done ? <CheckCircle2 className='w-3.5 h-3.5 shrink-0' /> : <Layers className='w-3.5 h-3.5 shrink-0' />}
							<span className='truncate'>{s.label}</span>
						</button>
					)
				})}
				{built && (
					<button
						type='button'
						onClick={handleReset}
						className='text-white/45 hover:text-white inline-flex items-center gap-1 ml-2 shrink-0 cursor-pointer'
						title='Start over'
					>
						<RotateCcw className='w-3.5 h-3.5' />
					</button>
				)}
			</div>

			{/* STEP 1: Build Unsigned PSBT */}
			{step === 1 && (
				<form onSubmit={handleBuild} className='flex flex-col gap-4'>
					{/* Coin Control summary */}
					<div className='rounded-2xl bg-[#191616]/80 border border-white/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[12px]'>
						{selectedUtxos.length > 0 ? (
							<>
								<div className='text-white/80'>
									<span className='text-[#FF9F2D] font-medium'>Coin Control active:</span> spending{' '}
									<span className='text-white font-medium'>{selectedUtxos.length} selected UTXO(s)</span> (
									<span className='font-mono'>{formatDisplayAmount(availableTotalBtc, unit, {hide: privacyBlur})}</span>
									)
								</div>
								<button
									type='button'
									onClick={onClearSelection}
									className='text-white/55 hover:text-white underline cursor-pointer'
								>
									Use auto-select
								</button>
							</>
						) : (
							<div className='text-white/60'>
								Coin selection: <span className='text-white'>Automatic</span> (spendable pool:{' '}
								<span className='font-mono text-white/85'>
									{formatDisplayAmount(availableTotalBtc, unit, {hide: privacyBlur})}
								</span>
								). Pick specific coins in the <span className='text-white/80'>UTXOs</span> tab anytime.
							</div>
						)}
					</div>

					{/* Destination & Amount */}
					<div className='grid grid-cols-1 md:grid-cols-[1fr_200px] gap-3'>
						<div className='flex flex-col gap-1.5'>
							<label htmlFor='psbt-recipient' className='text-[12px] font-medium text-white/70'>
								Recipient Address
							</label>
							<Input
								id='psbt-recipient'
								value={recipient}
								onChange={(e) => setRecipient(e.target.value)}
								placeholder='bc1q... or bc1p...'
								required
								className='bg-[#191616] border-white/10 font-mono text-[12px] text-white placeholder:text-white/30'
							/>
						</div>
						<div className='flex flex-col gap-1.5'>
							<div className='flex items-center justify-between'>
								<label htmlFor='psbt-amount' className='text-[12px] font-medium text-white/70'>
									Amount (BTC)
								</label>
								<button
									type='button'
									onClick={() => {
										setSendMax((v) => !v)
										if (!sendMax) setAmountBtc(availableTotalBtc.toFixed(8))
									}}
									className={`text-[11px] px-1.5 py-0.5 rounded cursor-pointer ${
										sendMax ? 'bg-[#F7931A]/20 text-[#FF9F2D]' : 'text-white/50 hover:text-white'
									}`}
								>
									Max
								</button>
							</div>
							<Input
								id='psbt-amount'
								type='number'
								step='0.00000001'
								min='0.00000546'
								disabled={sendMax}
								value={sendMax ? availableTotalBtc.toFixed(8) : amountBtc}
								onChange={(e) => setAmountBtc(e.target.value)}
								placeholder='0.05000000'
								required
								className='bg-[#191616] border-white/10 font-mono text-[13px] text-white placeholder:text-white/30'
							/>
						</div>
					</div>

					{/* Fee presets + custom sat/vB */}
					<div className='rounded-2xl bg-[#191616]/80 border border-white/10 p-4 flex flex-col gap-3'>
						<div className='flex flex-wrap items-center justify-between gap-2'>
							<span className='text-[12px] font-medium text-white/75'>Fee Rate (sat/vB)</span>
							<span className='text-[11px] text-white/45'>Node min relay: {fees?.minRelaySatVb ?? 1} sat/vB</span>
						</div>
						<div className='grid grid-cols-2 sm:grid-cols-4 gap-2'>
							{[
								{label: 'Economy (~4h)', val: fees?.economySatVb ?? 2},
								{label: 'Standard (~1h)', val: fees?.hourSatVb ?? 4},
								{label: 'Fast (~30m)', val: fees?.halfHourSatVb ?? 6},
								{label: 'Next Block', val: fees?.fastestSatVb ?? 10},
							].map((preset) => {
								const active = Math.abs(effectiveFeeRate - preset.val) < 0.05
								return (
									<button
										key={preset.label}
										type='button'
										onClick={() => setFeeRate(String(preset.val))}
										className={`rounded-xl px-3 py-2 text-left border transition-colors cursor-pointer ${
											active
												? 'bg-[#F7931A]/15 border-[#F7931A]/50 text-[#FF9F2D]'
												: 'bg-white/[0.02] border-white/10 text-white/70 hover:border-white/20'
										}`}
									>
										<div className='text-[11px] opacity-75'>{preset.label}</div>
										<div className='font-mono text-[13px] font-medium'>{preset.val} sat/vB</div>
									</button>
								)
							})}
						</div>
						<div className='flex flex-wrap items-center justify-between gap-4 pt-1'>
							<div className='flex items-center gap-2'>
								<span className='text-[12px] text-white/55'>Custom:</span>
								<Input
									type='number'
									step='0.1'
									min={fees?.minRelaySatVb ?? 1}
									value={feeRate || String(effectiveFeeRate)}
									onChange={(e) => setFeeRate(e.target.value)}
									className='w-24 h-8 bg-[#141111] border-white/10 font-mono text-[12px] text-white'
								/>
								<span className='text-[12px] text-white/50'>sat/vB</span>
							</div>

							<div className='flex items-center gap-4'>
								<label className='inline-flex items-center gap-2 text-[12px] text-white/75 cursor-pointer'>
									<Switch checked={replaceable} onCheckedChange={setReplaceable} />
									<span>Full RBF</span>
								</label>

								<div className='inline-flex rounded-lg bg-[#141111] border border-white/10 p-0.5 text-[11px]'>
									{([0, 2] as const).map((v) => (
										<button
											key={v}
											type='button'
											onClick={() => setPsbtVersion(v)}
											className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
												psbtVersion === v ? 'bg-[#F7931A]/20 text-[#FF9F2D]' : 'text-white/55 hover:text-white'
											}`}
											title={
												v === 0 ? 'Best compatibility with Jade, SeedSigner, Coldcard, Passport' : 'BIP 370 PSBT v2'
											}
										>
											PSBT v{v}
										</button>
									))}
								</div>
							</div>
						</div>
					</div>

					<div className='flex justify-end'>
						<Button
							type='submit'
							disabled={buildPsbt.isPending}
							className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl px-5'
						>
							{buildPsbt.isPending ? 'Building PSBT...' : 'Build Unsigned PSBT'}
						</Button>
					</div>
				</form>
			)}

			{/* STEP 2: Airgapped QR / File Signing Handoff */}
			{step === 2 && built && (
				<div className='grid grid-cols-1 md:grid-cols-2 gap-5 items-start'>
					{/* Left: Animated UR QR + Download + Copy */}
					<div className='rounded-2xl bg-[#191616]/85 border border-white/10 p-4 flex flex-col items-center gap-4'>
						<div className='w-full flex items-center justify-between text-[12px]'>
							<span className='font-medium text-white'>Scan with Hardware Signer</span>
							<span className='rounded-full bg-[#F7931A]/15 text-[#FF9F2D] px-2 py-0.5 text-[10px] font-mono'>
								PSBT v{built.psbtVersion}
							</span>
						</div>

						<AnimatedUrQr psbtBase64={built.psbt} />

						<p className='text-[11px] text-white/50 text-center'>
							Compatible with Blockstream Jade, SeedSigner, Passport, Keystone, Krux, Coldcard Q, and Sparrow.
						</p>

						<div className='grid grid-cols-2 gap-2 w-full'>
							<Button
								type='button'
								size='sm'
								variant='outline'
								onClick={handleDownloadPsbt}
								className='rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white text-[12px]'
							>
								<Download className='w-3.5 h-3.5 mr-1.5' />
								Download .psbt
							</Button>
							<Button
								type='button'
								size='sm'
								variant='outline'
								onClick={handleCopyBase64}
								className='rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white text-[12px]'
							>
								{copied ? (
									<Check className='w-3.5 h-3.5 mr-1.5 text-[#3DD68C]' />
								) : (
									<Copy className='w-3.5 h-3.5 mr-1.5' />
								)}
								{copied ? 'Copied' : 'Copy Base64'}
							</Button>
						</div>

						{/* Fee & Output preview */}
						<div className='w-full rounded-xl bg-[#141111] border border-white/8 p-3 text-[11px] flex flex-col gap-1.5'>
							<div className='flex justify-between text-white/60'>
								<span>Network Fee</span>
								<span className='font-mono text-white'>
									{built.feeSat.toLocaleString()} sats ({built.feeRateSatVb} sat/vB)
								</span>
							</div>
							{built.outputs.map((o, idx) => (
								<div key={`${o.address}-${idx}`} className='flex justify-between gap-2 text-white/60'>
									<span className='truncate'>
										{o.isChange ? 'Change' : 'Recipient'} ({truncateMiddle(o.address, 6, 4)})
									</span>
									<span className='font-mono text-white/90 shrink-0'>
										{formatDisplayAmount(o.amountBtc, unit, {hide: privacyBlur})}
									</span>
								</div>
							))}
						</div>
					</div>

					{/* Right: Import Signed PSBT */}
					<div className='rounded-2xl bg-[#191616]/85 border border-white/10 p-4 flex flex-col gap-3'>
						<div className='text-[13px] font-medium text-white'>Import Signed PSBT</div>
						<p className='text-[12px] text-white/50'>
							After signing on your hardware wallet or Sparrow, upload the signed{' '}
							<code className='text-white/75'>.psbt</code> file, paste Base64, or scan back via camera.
						</p>

						<input
							ref={fileInputRef}
							type='file'
							accept='.psbt,.txt'
							className='hidden'
							onChange={(e) => void handleSignedFile(e.target.files?.[0])}
						/>

						<div className='grid grid-cols-2 gap-2'>
							<Button
								type='button'
								size='sm'
								variant='outline'
								onClick={() => fileInputRef.current?.click()}
								className='rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white text-[12px]'
							>
								<Upload className='w-3.5 h-3.5 mr-1.5' />
								Upload .psbt
							</Button>
							<Button
								type='button'
								size='sm'
								variant='outline'
								disabled={!canUseWebcam}
								onClick={() => setScannerOpen((v) => !v)}
								title={
									canUseWebcam
										? 'Scan signed UR QR from Jade / SeedSigner'
										: 'Webcam scanning requires HTTPS or localhost (use .psbt file or Base64 over plain HTTP LAN)'
								}
								className='rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white text-[12px] disabled:opacity-45'
							>
								<Camera className='w-3.5 h-3.5 mr-1.5' />
								{scannerOpen ? 'Stop Camera' : 'Scan QR'}
							</Button>
						</div>

						{!canUseWebcam && (
							<p className='text-[11px] text-white/40'>
								Camera scan requires HTTPS/localhost; over plain HTTP LAN use{' '}
								<span className='text-white/65'>Upload .psbt</span> or{' '}
								<span className='text-white/65'>Paste Base64</span>.
							</p>
						)}

						{scannerOpen && (
							<div className='rounded-xl overflow-hidden bg-black border border-[#F7931A]/40 relative'>
								<video ref={videoRef} className='w-full h-44 object-cover' muted playsInline />
								{scanProgress.total > 0 && (
									<div className='absolute bottom-2 inset-x-2 rounded-lg bg-black/80 px-2.5 py-1 text-[11px] text-[#FF9F2D] text-center font-mono'>
										Scanning UR QR: {scanProgress.received} / {scanProgress.total} parts
									</div>
								)}
							</div>
						)}

						<Textarea
							value={signedPsbtInput}
							onChange={(e) => setSignedPsbtInput(e.target.value)}
							rows={4}
							placeholder='Paste signed PSBT Base64 (cHNidP...)'
							className='bg-[#141111] border-white/10 font-mono text-[11px] text-white placeholder:text-white/30'
						/>

						{inspection && !inspection.complete && (
							<div className='rounded-xl bg-[#F7931A]/10 border border-[#F7931A]/30 px-3 py-2 text-[12px] text-[#FF9F2D]'>
								Partial PSBT loaded ({inspection.signaturesCollected} signature(s)). Paste or upload the next
								cosigner&apos;s PSBT to merge via <code className='font-mono'>combinepsbt</code>.
							</div>
						)}

						<Button
							type='button'
							disabled={inspectPsbt.isPending || combinePsbts.isPending || !signedPsbtInput.trim()}
							onClick={() => void handleInspectSigned()}
							className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl w-full'
						>
							{collectedPsbts.length > 0 && !inspection?.complete ? 'Merge & Verify PSBT' : 'Verify Signed PSBT'}
						</Button>
					</div>
				</div>
			)}

			{/* STEP 3: Final Review & Broadcast */}
			{step === 3 && inspection && (
				<div className='rounded-2xl bg-[#191616]/85 border border-white/10 p-5 flex flex-col gap-4'>
					{broadcastTxid ? (
						<div className='flex flex-col items-center text-center gap-3 py-4'>
							<div className='w-11 h-11 rounded-full bg-[#3DD68C]/15 border border-[#3DD68C]/30 flex items-center justify-center text-[#3DD68C]'>
								<CheckCircle2 className='w-6 h-6' />
							</div>
							<h3 className='font-outfit text-[20px] font-[500] text-white'>Transaction Broadcast!</h3>
							<p className='font-mono text-[12px] text-white/65 break-all max-w-md'>{broadcastTxid}</p>
							<Button
								type='button'
								onClick={handleReset}
								className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl mt-1'
							>
								Build Another PSBT
							</Button>
						</div>
					) : (
						<>
							<div className='flex items-center justify-between gap-2'>
								<div className='flex items-center gap-2'>
									<CheckCircle2 className='w-5 h-5 text-[#3DD68C]' />
									<span className='font-outfit text-[18px] font-[500] text-white'>Ready to Broadcast</span>
								</div>
								<span className='rounded-full bg-[#3DD68C]/15 text-[#3DD68C] px-2.5 py-0.5 text-[11px]'>
									All inputs signed
								</span>
							</div>

							<div className='rounded-xl bg-[#141111] border border-white/8 divide-y divide-white/8 text-[12px]'>
								<div className='px-3.5 py-2.5 flex justify-between gap-2'>
									<span className='text-white/55'>TxID</span>
									<span className='font-mono text-white truncate'>{inspection.txid}</span>
								</div>
								<div className='px-3.5 py-2.5 flex justify-between gap-2'>
									<span className='text-white/55'>Network Fee</span>
									<span className='font-mono text-white'>
										{inspection.feeSat !== null ? `${inspection.feeSat.toLocaleString()} sats` : 'Unknown'}
										{inspection.feeRateSatVb !== null ? ` (${inspection.feeRateSatVb} sat/vB)` : ''}
									</span>
								</div>
								<div className='px-3.5 py-2.5 flex justify-between gap-2'>
									<span className='text-white/55'>RBF Signaling</span>
									<span className='text-white'>{inspection.rbf ? 'Enabled (BIP125)' : 'Disabled'}</span>
								</div>
								{inspection.outputs.map((o, idx) => (
									<div key={`${o.address ?? 'out'}-${idx}`} className='px-3.5 py-2.5 flex justify-between gap-2'>
										<span className='text-white/55 font-mono truncate'>{o.address ?? o.type}</span>
										<span className='font-mono text-white shrink-0'>
											{formatDisplayAmount(o.amountBtc, unit, {hide: privacyBlur})}
										</span>
									</div>
								))}
							</div>

							<div className='flex items-center justify-between gap-3 pt-1'>
								<Button
									type='button'
									variant='ghost'
									onClick={() => setStep(2)}
									className='text-white/70 hover:text-white hover:bg-white/5'
								>
									Back
								</Button>

								<AlertDialog>
									<AlertDialogTrigger asChild>
										<Button
											type='button'
											disabled={broadcastPsbt.isPending}
											className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl px-5'
										>
											<Send className='w-4 h-4 mr-1.5' />
											{broadcastPsbt.isPending ? 'Broadcasting...' : 'Finalize & Broadcast'}
										</Button>
									</AlertDialogTrigger>
									<AlertDialogContent className='bg-[#201c1c] border-white/10 text-white rounded-3xl'>
										<AlertDialogHeader>
											<AlertDialogTitle className='font-outfit'>Broadcast this transaction?</AlertDialogTitle>
											<AlertDialogDescription className='text-white/60 text-[13px]'>
												Your node will verify mempool acceptance via{' '}
												<code className='text-white/80'>testmempoolaccept</code> and broadcast TxID{' '}
												<code className='text-white/80'>{truncateMiddle(inspection.txid, 10, 8)}</code> to the Bitcoin
												network. This cannot be undone.
											</AlertDialogDescription>
										</AlertDialogHeader>
										<AlertDialogFooter>
											<AlertDialogCancel className='bg-white/5 border-white/10 text-white hover:bg-white/10'>
												Cancel
											</AlertDialogCancel>
											<AlertDialogAction
												onClick={() => void handleBroadcast()}
												className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium'
											>
												Confirm Broadcast
											</AlertDialogAction>
										</AlertDialogFooter>
									</AlertDialogContent>
								</AlertDialog>
							</div>
						</>
					)}
				</div>
			)}
		</div>
	)
}
