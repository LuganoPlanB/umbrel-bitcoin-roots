import {useEffect, useMemo, useRef, useState} from 'react'
import QrSvg from '@wojtekmaj/react-qr-svg'
import copy from 'copy-to-clipboard'
import {Camera, Check, CheckCircle2, Copy, Download, Pause, Play, RotateCcw, Send, Upload} from 'lucide-react'
import {toast} from 'sonner'

import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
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
import {GradientBorderFromTop} from '@/components/shared/GradientBorders'
import Toggle from '@/pages/settings/Toggle'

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
import {
	WALLET_BTN_PRIMARY,
	WALLET_BTN_SECONDARY,
	WALLET_DIALOG,
	WALLET_INPUT,
	WALLET_INSET,
	WALLET_PANEL,
	WALLET_SEGMENT_ACTIVE,
	WALLET_SEGMENT_IDLE,
	WALLET_SEGMENT_WRAP,
	WALLET_TEXTAREA,
} from './styles'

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
			{/* High-contrast white quiet zone for instant hardware camera lock (Jade / SeedSigner / Passport) */}
			<div className='p-3 rounded-2xl bg-white shadow-lg'>
				<QrSvg value={currentFrame} width={212} height={212} level='L' bgColor='#FFFFFF' fgColor='#111111' />
			</div>

			<div className='flex flex-wrap items-center justify-center gap-2 text-[11px] text-white/60'>
				<span className='font-mono'>
					UR:CRYPTO-PSBT ·{' '}
					{frames.length > 1 ? `Frame ${(frameIndex % frames.length) + 1} / ${frames.length}` : 'Single QR'}
				</span>
				{frames.length > 1 && (
					<button
						type='button'
						onClick={() => setPaused((p) => !p)}
						className='inline-flex items-center gap-1 rounded-full bg-[#2B2525] border border-white/10 hover:border-white/20 px-2.5 py-0.5 text-white cursor-pointer'
					>
						{paused ? <Play className='size-3' /> : <Pause className='size-3' />}
						{paused ? 'Resume' : 'Pause'}
					</button>
				)}
				<button
					type='button'
					onClick={() => setDensity((d) => (d === 'normal' ? 'compact' : 'normal'))}
					className='rounded-full bg-[#2B2525] border border-white/10 hover:border-white/20 px-2.5 py-0.5 text-white/80 cursor-pointer'
					title='Adjust QR frame density for camera distance'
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
				toast.info(`PSBT decoded (${res.signaturesCollected} signature(s) collected; add another signer for multisig)`)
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
			{/* Clean 3-step pipeline bar */}
			<div className={`${WALLET_INSET} px-4 py-2.5 flex items-center justify-between gap-3 text-[12px]`}>
				<div className='flex items-center gap-4 sm:gap-6 overflow-x-auto'>
					{[
						{n: 1 as const, label: 'Select & Build'},
						{n: 2 as const, label: 'Sign Offline'},
						{n: 3 as const, label: 'Verify & Broadcast'},
					].map((s) => {
						const active = step === s.n
						const done = step > s.n || Boolean(broadcastTxid)
						let stepTone = 'text-white/40'
						if (active) stepTone = 'text-[#FF9F2D] font-[500]'
						else if (done) stepTone = 'text-[#3DD68C]'
						return (
							<button
								key={s.n}
								type='button'
								disabled={s.n > 1 && !built}
								onClick={() => (s.n === 1 || built ? setStep(s.n) : undefined)}
								className={`inline-flex items-center gap-2 whitespace-nowrap transition-colors ${stepTone} ${
									s.n === 1 || built ? 'cursor-pointer' : 'cursor-not-allowed'
								}`}
							>
								<span
									className={`w-5 h-5 rounded-full text-[11px] font-mono inline-flex items-center justify-center ${
										done
											? 'bg-[#3DD68C]/15 text-[#3DD68C]'
											: active
												? 'bg-[#F7931A]/20 text-[#FF9F2D] ring-1 ring-[#F7931A]/40'
												: 'bg-white/[0.06] text-white/45'
									}`}
								>
									{done ? <Check className='size-3' /> : s.n}
								</span>
								<span>{s.label}</span>
							</button>
						)
					})}
				</div>
				{built && (
					<button
						type='button'
						onClick={handleReset}
						className='text-white/45 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer'
						title='Start over'
					>
						<RotateCcw className='size-3.5' />
					</button>
				)}
			</div>

			{/* STEP 1: Build Unsigned PSBT */}
			{step === 1 && (
				<form onSubmit={handleBuild} className='flex flex-col gap-4'>
					<div className={`${WALLET_INSET} px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[12px]`}>
						{selectedUtxos.length > 0 ? (
							<>
								<div className='text-white/80'>
									<span className='text-[#FF9F2D] font-[500]'>Coin Control:</span> spending{' '}
									<span className='text-white font-[500]'>{selectedUtxos.length} UTXO(s)</span> (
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
								Coin selection: <span className='text-white font-[500]'>Automatic</span> · Spendable pool{' '}
								<span className='font-mono text-white/85'>
									{formatDisplayAmount(availableTotalBtc, unit, {hide: privacyBlur})}
								</span>
							</div>
						)}
					</div>

					<div className={`${WALLET_PANEL} p-4 sm:p-5 flex flex-col gap-4`}>
						<div className='grid grid-cols-1 md:grid-cols-[1fr_200px] gap-3'>
							<div className='flex flex-col gap-1.5'>
								<label htmlFor='psbt-recipient' className='text-[12px] font-[500] text-white/75'>
									Recipient Address
								</label>
								<Input
									id='psbt-recipient'
									value={recipient}
									onChange={(e) => setRecipient(e.target.value)}
									placeholder='bc1q... or bc1p...'
									required
									className={`${WALLET_INPUT} font-mono text-[12px]`}
								/>
							</div>
							<div className='flex flex-col gap-1.5'>
								<div className='flex items-center justify-between'>
									<label htmlFor='psbt-amount' className='text-[12px] font-[500] text-white/75'>
										Amount (BTC)
									</label>
									<button
										type='button'
										onClick={() => {
											setSendMax((v) => !v)
											if (!sendMax) setAmountBtc(availableTotalBtc.toFixed(8))
										}}
										className={`text-[11px] px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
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
									className={`${WALLET_INPUT} font-mono text-[13px]`}
								/>
							</div>
						</div>

						{/* Fee presets + custom sat/vB */}
						<div className='flex flex-col gap-2.5 pt-2 border-t border-white/[0.06]'>
							<div className='flex flex-wrap items-center justify-between gap-2'>
								<span className='text-[12px] font-[500] text-white/75'>Fee Rate (sat/vB)</span>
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
													? 'bg-[#2B2220] border-[#F7931A]/55 text-[#FF9F2D]'
													: 'bg-[#191616] border-white/[0.07] text-white/70 hover:border-white/20'
											}`}
										>
											<div className='text-[11px] opacity-75'>{preset.label}</div>
											<div className='font-mono text-[13px] font-[500] mt-0.5'>{preset.val} sat/vB</div>
										</button>
									)
								})}
							</div>

							<div className='flex flex-wrap items-center justify-between gap-4 pt-2'>
								<div className='flex items-center gap-2'>
									<span className='text-[12px] text-white/55'>Custom:</span>
									<Input
										type='number'
										step='0.1'
										min={fees?.minRelaySatVb ?? 1}
										value={feeRate || String(effectiveFeeRate)}
										onChange={(e) => setFeeRate(e.target.value)}
										className={`${WALLET_INPUT} w-24 h-8 font-mono text-[12px]`}
									/>
									<span className='text-[12px] text-white/45'>sat/vB</span>
								</div>

								<div className='flex items-center gap-4'>
									<div className='inline-flex items-center gap-2.5 text-[12px] text-white/75'>
										<Toggle name='psbt-rbf' checked={replaceable} onToggle={setReplaceable} />
										<span>Full RBF</span>
									</div>

									<div className={WALLET_SEGMENT_WRAP}>
										{([0, 2] as const).map((v) => (
											<button
												key={v}
												type='button'
												onClick={() => setPsbtVersion(v)}
												className={`px-2.5 py-1 rounded-lg text-[11px] font-[500] cursor-pointer transition-colors ${
													psbtVersion === v ? WALLET_SEGMENT_ACTIVE : WALLET_SEGMENT_IDLE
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
					</div>

					<div className='flex justify-end'>
						<Button type='submit' disabled={buildPsbt.isPending} className={WALLET_BTN_PRIMARY}>
							{buildPsbt.isPending ? 'Building PSBT...' : 'Build Unsigned PSBT'}
						</Button>
					</div>
				</form>
			)}

			{/* STEP 2: Airgapped QR / File Signing Handoff */}
			{step === 2 && built && (
				<div className='grid grid-cols-1 md:grid-cols-2 gap-4 items-start'>
					{/* Left: Animated UR QR + Download + Copy */}
					<div className={`${WALLET_PANEL} p-4 sm:p-5 flex flex-col items-center gap-4`}>
						<div className='w-full flex items-center justify-between text-[12px]'>
							<span className='font-[500] text-white'>Scan with Hardware Signer</span>
							<span className='rounded-full bg-[#F7931A]/15 text-[#FF9F2D] px-2.5 py-0.5 text-[10px] font-mono'>
								PSBT v{built.psbtVersion}
							</span>
						</div>

						<AnimatedUrQr psbtBase64={built.psbt} />

						<p className='text-[11px] text-white/45 text-center leading-relaxed'>
							Works with Blockstream Jade, SeedSigner, Passport, Keystone, Krux, Coldcard Q, and Sparrow.
						</p>

						<div className='grid grid-cols-2 gap-2 w-full'>
							<Button type='button' onClick={handleDownloadPsbt} className={`${WALLET_BTN_SECONDARY} h-8 text-[12px]`}>
								<Download className='size-3.5' />
								Download .psbt
							</Button>
							<Button type='button' onClick={handleCopyBase64} className={`${WALLET_BTN_SECONDARY} h-8 text-[12px]`}>
								{copied ? <Check className='size-3.5 text-[#3DD68C]' /> : <Copy className='size-3.5' />}
								{copied ? 'Copied' : 'Copy Base64'}
							</Button>
						</div>

						<div className={`${WALLET_INSET} w-full p-3 text-[11px] flex flex-col gap-1.5`}>
							<div className='flex justify-between text-white/55'>
								<span>Network Fee</span>
								<span className='font-mono text-white'>
									{built.feeSat.toLocaleString()} sats ({built.feeRateSatVb} sat/vB)
								</span>
							</div>
							{built.outputs.map((o, idx) => (
								<div key={`${o.address}-${idx}`} className='flex justify-between gap-2 text-white/55'>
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
					<div className={`${WALLET_PANEL} p-4 sm:p-5 flex flex-col gap-3.5`}>
						<div>
							<div className='text-[13px] font-[500] text-white'>Import Signed PSBT</div>
							<p className='text-[12px] text-white/50 mt-0.5 leading-relaxed'>
								Upload the signed <code className='text-white/75'>.psbt</code> file, paste Base64, or scan back via
								camera.
							</p>
						</div>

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
								onClick={() => fileInputRef.current?.click()}
								className={`${WALLET_BTN_SECONDARY} h-8 text-[12px]`}
							>
								<Upload className='size-3.5' />
								Upload .psbt
							</Button>
							<Button
								type='button'
								disabled={!canUseWebcam}
								onClick={() => setScannerOpen((v) => !v)}
								title={
									canUseWebcam
										? 'Scan signed UR QR from Jade / SeedSigner'
										: 'Webcam scanning requires HTTPS or localhost'
								}
								className={`${WALLET_BTN_SECONDARY} h-8 text-[12px] disabled:opacity-40`}
							>
								<Camera className='size-3.5' />
								{scannerOpen ? 'Stop Camera' : 'Scan QR'}
							</Button>
						</div>

						{!canUseWebcam && (
							<p className='text-[11px] text-white/40'>
								Camera scan requires HTTPS/localhost. Over plain HTTP LAN, use Upload .psbt or Paste Base64.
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
							className={`${WALLET_TEXTAREA} font-mono text-[11px] min-h-[104px]`}
						/>

						{inspection && !inspection.complete && (
							<div className='rounded-xl bg-[#F7931A]/10 border border-[#F7931A]/30 px-3 py-2 text-[12px] text-[#FF9F2D]'>
								Partial PSBT loaded ({inspection.signaturesCollected} signature(s)). Add the next cosigner&apos;s PSBT
								to merge via <code className='font-mono'>combinepsbt</code>.
							</div>
						)}

						<Button
							type='button'
							disabled={inspectPsbt.isPending || combinePsbts.isPending || !signedPsbtInput.trim()}
							onClick={() => void handleInspectSigned()}
							className={`${WALLET_BTN_PRIMARY} w-full`}
						>
							{collectedPsbts.length > 0 && !inspection?.complete ? 'Merge & Verify PSBT' : 'Verify Signed PSBT'}
						</Button>
					</div>
				</div>
			)}

			{/* STEP 3: Final Review & Broadcast */}
			{step === 3 && inspection && (
				<div className={`${WALLET_PANEL} p-5 flex flex-col gap-4`}>
					{broadcastTxid ? (
						<div className='flex flex-col items-center text-center gap-3 py-4'>
							<div className='w-11 h-11 rounded-full bg-[#3DD68C]/15 border border-[#3DD68C]/30 flex items-center justify-center text-[#3DD68C]'>
								<CheckCircle2 className='size-6' />
							</div>
							<h3 className='font-outfit text-[20px] font-[500] text-white'>Transaction Broadcast</h3>
							<p className='font-mono text-[12px] text-white/65 break-all max-w-md'>{broadcastTxid}</p>
							<Button type='button' onClick={handleReset} className={`${WALLET_BTN_PRIMARY} mt-1`}>
								Build Another PSBT
							</Button>
						</div>
					) : (
						<>
							<div className='flex items-center justify-between gap-2'>
								<div className='flex items-center gap-2'>
									<CheckCircle2 className='size-5 text-[#3DD68C]' />
									<span className='font-outfit text-[18px] font-[500] text-white'>Ready to Broadcast</span>
								</div>
								<span className='rounded-full bg-[#3DD68C]/15 text-[#3DD68C] px-2.5 py-0.5 text-[11px] font-[500]'>
									All inputs signed
								</span>
							</div>

							<div className={`${WALLET_INSET} divide-y divide-white/[0.06] text-[12px] overflow-hidden`}>
								<div className='px-4 h-[40px] flex items-center justify-between gap-2'>
									<span className='text-white/55'>TxID</span>
									<span className='font-mono text-white truncate'>{inspection.txid}</span>
								</div>
								<div className='px-4 h-[40px] flex items-center justify-between gap-2'>
									<span className='text-white/55'>Network Fee</span>
									<span className='font-mono text-white'>
										{inspection.feeSat !== null ? `${inspection.feeSat.toLocaleString()} sats` : 'Unknown'}
										{inspection.feeRateSatVb !== null ? ` (${inspection.feeRateSatVb} sat/vB)` : ''}
									</span>
								</div>
								<div className='px-4 h-[40px] flex items-center justify-between gap-2'>
									<span className='text-white/55'>RBF Signaling</span>
									<span className='text-white/85'>{inspection.rbf ? 'Enabled (BIP125)' : 'Disabled'}</span>
								</div>
								{inspection.outputs.map((o, idx) => (
									<div
										key={`${o.address ?? 'out'}-${idx}`}
										className='px-4 h-[40px] flex items-center justify-between gap-2'
									>
										<span className='text-white/55 font-mono truncate'>{o.address ?? o.type}</span>
										<span className='font-mono text-white shrink-0'>
											{formatDisplayAmount(o.amountBtc, unit, {hide: privacyBlur})}
										</span>
									</div>
								))}
							</div>

							<div className='flex items-center justify-between gap-3 pt-1'>
								<Button type='button' onClick={() => setStep(2)} className={WALLET_BTN_SECONDARY}>
									Back
								</Button>

								<AlertDialog>
									<AlertDialogTrigger asChild>
										<Button type='button' disabled={broadcastPsbt.isPending} className={WALLET_BTN_PRIMARY}>
											<Send className='size-4' />
											{broadcastPsbt.isPending ? 'Broadcasting...' : 'Finalize & Broadcast'}
										</Button>
									</AlertDialogTrigger>
									<AlertDialogContent className={WALLET_DIALOG}>
										<GradientBorderFromTop />
										<AlertDialogHeader>
											<AlertDialogTitle className='font-outfit text-[20px] font-[500] text-white'>
												Broadcast this transaction?
											</AlertDialogTitle>
											<AlertDialogDescription className='text-white/60 text-[13px] leading-relaxed'>
												Your node will verify mempool acceptance via{' '}
												<code className='text-white/80'>testmempoolaccept</code> and broadcast TxID{' '}
												<code className='text-white/80'>{truncateMiddle(inspection.txid, 10, 8)}</code> to the Bitcoin
												network. This cannot be undone.
											</AlertDialogDescription>
										</AlertDialogHeader>
										<AlertDialogFooter className='gap-2'>
											<AlertDialogCancel className={WALLET_BTN_SECONDARY}>Cancel</AlertDialogCancel>
											<AlertDialogAction onClick={() => void handleBroadcast()} className={WALLET_BTN_PRIMARY}>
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
