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
	WALLET_LABEL,
	WALLET_SEGMENT_ACTIVE,
	WALLET_SEGMENT_IDLE,
	WALLET_SEGMENT_WRAP,
	WALLET_SURFACE,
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

function stepBadgeTone(done: boolean, active: boolean): string {
	if (done) return 'bg-[#3DD68C]/15 text-[#3DD68C] border border-transparent'
	if (active) return 'bg-[#F7931A]/20 text-[#FF9F2D] border border-[#F7931A]/45'
	return 'bg-white/[0.06] text-white/45 border border-white/[0.08]'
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
			<div className='p-3 rounded-xl bg-white shadow-md'>
				<QrSvg value={currentFrame} width={204} height={204} level='L' bgColor='#FFFFFF' fgColor='#111111' />
			</div>

			<div className='flex flex-col items-center gap-2 text-[11px] text-white/55'>
				<span className='font-mono tabular-nums'>
					UR:CRYPTO-PSBT ·{' '}
					{frames.length > 1 ? `Frame ${(frameIndex % frames.length) + 1} / ${frames.length}` : 'Single QR'}
				</span>
				<div className='flex items-center justify-center gap-2'>
					{frames.length > 1 && (
						<button
							type='button'
							onClick={() => setPaused((p) => !p)}
							className='inline-flex items-center gap-1 rounded-full bg-white/[0.06] border border-white/10 hover:border-white/20 px-2.5 py-0.5 text-white cursor-pointer transition-colors'
						>
							{paused ? <Play className='size-3' /> : <Pause className='size-3' />}
							{paused ? 'Resume' : 'Pause'}
						</button>
					)}
					<button
						type='button'
						onClick={() => setDensity((d) => (d === 'normal' ? 'compact' : 'normal'))}
						className='rounded-full bg-white/[0.06] border border-white/10 hover:border-white/20 px-2.5 py-0.5 text-white/80 cursor-pointer transition-colors'
						title='Adjust QR frame density for camera distance'
					>
						{density === 'normal' ? 'Larger QR' : 'Fewer Frames'}
					</button>
				</div>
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

	const steps = [
		{n: 1 as const, label: 'Select & Build'},
		{n: 2 as const, label: 'Sign Offline'},
		{n: 3 as const, label: 'Verify & Broadcast'},
	]

	return (
		<div className='flex flex-col gap-5'>
			{/* Clean hairline-separated 3-step bar directly on the workspace canvas */}
			<div className='pb-3.5 border-b border-white/[0.06] flex items-center justify-between gap-3 text-[12px]'>
				<div className='flex flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-5'>
					{steps.map((s, idx) => {
						const active = step === s.n
						const done = step > s.n || Boolean(broadcastTxid)
						let stepTone = 'text-white/40'
						if (active) stepTone = 'text-[#FF9F2D] font-[500]'
						else if (done) stepTone = 'text-[#3DD68C]'
						return (
							<div key={s.n} className='flex items-center gap-3 sm:gap-5 shrink-0'>
								<button
									type='button'
									disabled={s.n > 1 && !built}
									onClick={() => (s.n === 1 || built ? setStep(s.n) : undefined)}
									className={`inline-flex items-center gap-2 whitespace-nowrap transition-colors ${stepTone} ${
										s.n === 1 || built ? 'cursor-pointer' : 'cursor-not-allowed'
									}`}
								>
									<span
										className={`w-5 h-5 min-w-5 min-h-5 shrink-0 aspect-square rounded-full box-border text-[11px] leading-none font-mono inline-flex items-center justify-center ${stepBadgeTone(done, active)}`}
									>
										{done ? <Check className='size-3' /> : s.n}
									</span>
									<span>{s.label}</span>
								</button>
								{idx < steps.length - 1 && <span aria-hidden className='hidden sm:block h-px w-5 bg-white/10' />}
							</div>
						)
					})}
				</div>
				{built && (
					<button
						type='button'
						onClick={handleReset}
						aria-label='Start over'
						title='Start over'
						className='inline-flex items-center gap-1.5 text-[12px] text-white/45 hover:text-white shrink-0 cursor-pointer transition-colors'
					>
						<RotateCcw className='size-3.5' />
						<span className='hidden sm:inline'>Reset</span>
					</button>
				)}
			</div>

			{/* STEP 1: Build Unsigned PSBT — directly on card surface with crisp hairlines */}
			{step === 1 && (
				<form onSubmit={handleBuild} className='flex flex-col gap-5'>
					{/* Inline coin selection status (no extra nested card) */}
					<div className='flex flex-wrap items-center justify-between gap-2 text-[12px]'>
						{selectedUtxos.length > 0 ? (
							<>
								<div className='text-white/80'>
									<span className='text-[#FF9F2D] font-[500]'>Coin Control</span>
									<span className='text-white/30 mx-1.5'>·</span>
									<span>Spending {selectedUtxos.length} UTXO(s)</span>
									<span className='text-white/30 mx-1.5'>·</span>
									<span className='font-mono tabular-nums text-white'>
										{formatDisplayAmount(availableTotalBtc, unit, {hide: privacyBlur})}
									</span>
								</div>
								<button
									type='button'
									onClick={onClearSelection}
									className='text-white/55 hover:text-white underline underline-offset-2 cursor-pointer transition-colors'
								>
									Use auto-select
								</button>
							</>
						) : (
							<div className='text-white/55'>
								Coin selection: <span className='text-white/90 font-[500]'>Automatic</span>
								<span className='text-white/25 mx-1.5'>·</span>
								Spendable pool{' '}
								<span className='font-mono tabular-nums text-white/85'>
									{formatDisplayAmount(availableTotalBtc, unit, {hide: privacyBlur})}
								</span>
							</div>
						)}
					</div>

					{/* Recipient & Amount */}
					<div className='grid grid-cols-1 md:grid-cols-[1fr_210px] gap-4'>
						<div className='flex flex-col gap-1.5'>
							<label htmlFor='psbt-recipient' className={WALLET_LABEL}>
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
								<label htmlFor='psbt-amount' className={WALLET_LABEL}>
									Amount (BTC)
								</label>
								<button
									type='button'
									onClick={() => {
										setSendMax((v) => !v)
										if (!sendMax) setAmountBtc(availableTotalBtc.toFixed(8))
									}}
									className={`text-[11px] font-[500] cursor-pointer transition-colors ${
										sendMax ? 'text-[#FF9F2D]' : 'text-white/45 hover:text-white'
									}`}
								>
									{sendMax ? 'Max active' : 'Use max'}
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
								className={`${WALLET_INPUT} font-mono tabular-nums text-[13px]`}
							/>
						</div>
					</div>

					{/* Fee Rate & Options */}
					<div className='flex flex-col gap-3 pt-4 border-t border-white/[0.06]'>
						<div className='flex flex-wrap items-center justify-between gap-2'>
							<span className={WALLET_LABEL}>Fee Rate</span>
							<span className='text-[11px] text-white/45 tabular-nums'>
								Node min relay: {fees?.minRelaySatVb ?? 1} sat/vB
							</span>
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
										className={`rounded-lg px-3 py-2 text-left border transition-colors cursor-pointer ${
											active
												? 'bg-[#F7931A]/[0.09] border-[#F7931A]/45 text-[#FF9F2D]'
												: 'bg-white/[0.025] border-white/[0.07] text-white/70 hover:border-white/18 hover:text-white'
										}`}
									>
										<div className='text-[11px] opacity-75'>{preset.label}</div>
										<div className='font-mono tabular-nums text-[13px] font-[500] mt-0.5'>{preset.val} sat/vB</div>
									</button>
								)
							})}
						</div>

						<div className='flex flex-wrap items-center justify-between gap-4 pt-1'>
							<div className='flex items-center gap-2'>
								<label htmlFor='psbt-custom-fee' className='text-[12px] text-white/55'>
									Custom
								</label>
								<Input
									id='psbt-custom-fee'
									type='number'
									step='0.1'
									min={fees?.minRelaySatVb ?? 1}
									value={feeRate || String(effectiveFeeRate)}
									onChange={(e) => setFeeRate(e.target.value)}
									className={`${WALLET_INPUT} w-24 h-8 font-mono tabular-nums text-[12px]`}
								/>
								<span className='text-[12px] text-white/45'>sat/vB</span>
							</div>

							<div className='flex flex-wrap items-center gap-4'>
								<div className='inline-flex items-center gap-2 text-[12px] text-white/75'>
									<Toggle name='psbt-rbf' checked={replaceable} onToggle={setReplaceable} />
									<span>Full RBF</span>
								</div>

								<div className={WALLET_SEGMENT_WRAP}>
									{([0, 2] as const).map((v) => (
										<button
											key={v}
											type='button'
											onClick={() => setPsbtVersion(v)}
											className={`px-2.5 py-1 rounded-md text-[11px] font-[500] cursor-pointer transition-colors ${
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

					{/* Footer CTA */}
					<div className='flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.06]'>
						<span className='text-[12px] text-white/45'>
							Unsigned PSBT only — sign offline on your hardware device.
						</span>
						<Button type='submit' disabled={buildPsbt.isPending} className={WALLET_BTN_PRIMARY}>
							{buildPsbt.isPending ? 'Building PSBT...' : 'Build Unsigned PSBT'}
						</Button>
					</div>
				</form>
			)}

			{/* STEP 2: Airgapped QR / File Signing Handoff — clean hairline split, no nested cards */}
			{step === 2 && built && (
				<div className='grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.06]'>
					{/* Left: Animated UR QR + Download + Copy */}
					<div className='pb-6 md:pb-0 md:pr-6 flex flex-col items-center gap-4'>
						<div className='w-full flex items-center justify-between text-[13px]'>
							<span className='font-[500] text-white'>Scan with Hardware Signer</span>
							<span className='font-mono text-[11px] text-[#FF9F2D]'>PSBT v{built.psbtVersion}</span>
						</div>

						<AnimatedUrQr psbtBase64={built.psbt} />

						<p className='text-[11px] text-white/45 text-center leading-relaxed max-w-xs'>
							Works with Blockstream Jade, SeedSigner, Passport, Keystone, Krux, Coldcard Q, and Sparrow.
						</p>

						<div className='grid grid-cols-2 gap-2 w-full'>
							<Button type='button' onClick={handleDownloadPsbt} className={`${WALLET_BTN_SECONDARY} text-[12px]`}>
								<Download className='size-3.5' />
								Download .psbt
							</Button>
							<Button type='button' onClick={handleCopyBase64} className={`${WALLET_BTN_SECONDARY} text-[12px]`}>
								{copied ? <Check className='size-3.5 text-[#3DD68C]' /> : <Copy className='size-3.5' />}
								{copied ? 'Copied' : 'Copy Base64'}
							</Button>
						</div>

						<div className='w-full pt-3 border-t border-white/[0.06] text-[12px] flex flex-col gap-1.5'>
							<div className='flex justify-between gap-2 text-white/55'>
								<span>Network Fee</span>
								<span className='font-mono tabular-nums text-white'>
									{built.feeSat.toLocaleString()} sats ({built.feeRateSatVb} sat/vB)
								</span>
							</div>
							{built.outputs.map((o, idx) => (
								<div key={`${o.address}-${idx}`} className='flex justify-between gap-2 text-white/55'>
									<span className='truncate'>
										{o.isChange ? 'Change' : 'Recipient'} ({truncateMiddle(o.address, 6, 4)})
									</span>
									<span className='font-mono tabular-nums text-white/90 shrink-0'>
										{formatDisplayAmount(o.amountBtc, unit, {hide: privacyBlur})}
									</span>
								</div>
							))}
						</div>
					</div>

					{/* Right: Import Signed PSBT */}
					<div className='pt-6 md:pt-0 md:pl-6 flex flex-col gap-3.5'>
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
								className={`${WALLET_BTN_SECONDARY} text-[12px]`}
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
								className={`${WALLET_BTN_SECONDARY} text-[12px]`}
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
									<div className='absolute bottom-2 inset-x-2 rounded-lg bg-black/80 px-2.5 py-1 text-[11px] text-[#FF9F2D] text-center font-mono tabular-nums'>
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
							className={`${WALLET_TEXTAREA} font-mono text-[11px] min-h-[116px]`}
						/>

						{inspection && !inspection.complete && (
							<div className='rounded-lg bg-[#F7931A]/10 border border-[#F7931A]/25 px-3 py-2 text-[12px] text-[#FF9F2D]'>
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
				<div className='flex flex-col gap-4'>
					{broadcastTxid ? (
						<div className='flex flex-col items-center text-center gap-3 py-6'>
							<div className='w-10 h-10 shrink-0 aspect-square rounded-full bg-[#3DD68C]/15 border border-[#3DD68C]/25 flex items-center justify-center text-[#3DD68C]'>
								<CheckCircle2 className='size-5' />
							</div>
							<h3 className='font-outfit text-[20px] font-[400] text-white'>Transaction Broadcast</h3>
							<p className='font-mono text-[12px] text-white/60 break-all max-w-md'>{broadcastTxid}</p>
							<Button type='button' onClick={handleReset} className={`${WALLET_BTN_PRIMARY} mt-1`}>
								Build Another PSBT
							</Button>
						</div>
					) : (
						<>
							<div className='flex flex-wrap items-center justify-between gap-2'>
								<div className='flex items-center gap-2'>
									<CheckCircle2 className='size-4 text-[#3DD68C]' />
									<span className='font-outfit text-[17px] font-[400] text-white'>Ready to Broadcast</span>
								</div>
								<span className='inline-flex items-center gap-1.5 text-[12px] text-[#3DD68C] font-[500]'>
									<span className='w-1.5 h-1.5 shrink-0 aspect-square rounded-full bg-[#3DD68C]' />
									All inputs signed
								</span>
							</div>

							<div className={`${WALLET_SURFACE} divide-y divide-white/[0.06] text-[13px] overflow-hidden`}>
								<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
									<span className='text-white/55 shrink-0'>TxID</span>
									<span className='font-mono text-[12px] text-white text-right truncate' title={inspection.txid}>
										{inspection.txid}
									</span>
								</div>
								<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
									<span className='text-white/55 shrink-0'>Network Fee</span>
									<span className='font-mono tabular-nums text-white text-right truncate'>
										{inspection.feeSat !== null ? `${inspection.feeSat.toLocaleString()} sats` : 'Unknown'}
										{inspection.feeRateSatVb !== null ? ` (${inspection.feeRateSatVb} sat/vB)` : ''}
									</span>
								</div>
								<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
									<span className='text-white/55 shrink-0'>RBF Signaling</span>
									<span className='text-white/85 text-right truncate'>
										{inspection.rbf ? 'Enabled (BIP125)' : 'Disabled'}
									</span>
								</div>
								{inspection.outputs.map((o, idx) => (
									<div
										key={`${o.address ?? 'out'}-${idx}`}
										className='px-4 h-[42px] grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4'
									>
										<span className='text-white/55 font-mono text-[12px] truncate' title={o.address ?? o.type}>
											{o.address ?? o.type}
										</span>
										<span className='font-mono tabular-nums text-white shrink-0'>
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
											<AlertDialogTitle className='font-outfit text-[20px] font-[400] text-white text-left'>
												Broadcast this transaction?
											</AlertDialogTitle>
											<AlertDialogDescription className='text-white/60 text-[13px] text-left leading-relaxed'>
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
