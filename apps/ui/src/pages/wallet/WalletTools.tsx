import {useState} from 'react'
import {CheckCircle2, FileSearch, Send, ShieldCheck, XCircle} from 'lucide-react'
import {toast} from 'sonner'

import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'

import {useBroadcastRawTx, useInspectPsbt, usePreviewRawTx, useVerifyBip322} from '@/hooks/useWallet'
import {formatBtc, truncateMiddle} from '@/lib/wallet-import'
import {
	WALLET_BTN_PRIMARY,
	WALLET_BTN_SECONDARY,
	WALLET_INPUT,
	WALLET_LABEL,
	WALLET_SEGMENT_ACTIVE,
	WALLET_SEGMENT_IDLE,
	WALLET_SEGMENT_WRAP,
	WALLET_SURFACE,
	WALLET_TEXTAREA,
} from './styles'

import type {WalletBip322VerifyResponse, WalletPsbtInspectResponse, WalletRawTxPreviewResponse} from '#types'

export function WalletTools() {
	const [address, setAddress] = useState('')
	const [message, setMessage] = useState('')
	const [signature, setSignature] = useState('')
	const [verifyResult, setVerifyResult] = useState<WalletBip322VerifyResponse | null>(null)
	const verifyBip322 = useVerifyBip322()

	const [inspectorMode, setInspectorMode] = useState<'psbt' | 'rawtx'>('psbt')
	const [inspectorInput, setInspectorInput] = useState('')
	const [psbtInfo, setPsbtInfo] = useState<WalletPsbtInspectResponse | null>(null)
	const [rawTxInfo, setRawTxInfo] = useState<WalletRawTxPreviewResponse | null>(null)
	const inspectPsbt = useInspectPsbt()
	const previewRawTx = usePreviewRawTx()
	const broadcastRawTx = useBroadcastRawTx()

	const handleVerify = async (e: React.FormEvent) => {
		e.preventDefault()
		setVerifyResult(null)
		try {
			const res = await verifyBip322.mutateAsync({address, message, signature})
			setVerifyResult(res)
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'BIP322 verification error')
		}
	}

	const handleInspect = async () => {
		setPsbtInfo(null)
		setRawTxInfo(null)
		if (!inspectorInput.trim()) return
		try {
			if (inspectorMode === 'psbt') {
				const res = await inspectPsbt.mutateAsync(inspectorInput.trim())
				setPsbtInfo(res)
			} else {
				const res = await previewRawTx.mutateAsync(inspectorInput.trim())
				setRawTxInfo(res)
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Could not decode input')
		}
	}

	const handleBroadcastRaw = async () => {
		if (!inspectorInput.trim()) return
		try {
			const res = await broadcastRawTx.mutateAsync(inspectorInput.trim())
			toast.success('Raw transaction broadcast', {description: truncateMiddle(res.txid, 12, 10)})
			setRawTxInfo(null)
			setInspectorInput('')
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Broadcast rejected')
		}
	}

	return (
		<div className='grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.06]'>
			{/* Column A: BIP322 Message Verification */}
			<form onSubmit={handleVerify} className='pb-6 md:pb-0 md:pr-6 flex flex-col gap-3.5'>
				<div className='flex flex-col gap-1'>
					<div className='flex items-center gap-2'>
						<ShieldCheck className='size-4 text-[#FF9F2D]' />
						<h3 className='font-outfit text-[16px] font-[400] text-white'>BIP322 Verification</h3>
					</div>
					<p className='text-[12px] text-white/50 leading-relaxed'>
						Verify BIP322 simple proofs for native P2WPKH, P2WSH, and P2TR (plus legacy P2PKH) locally on your node.
					</p>
				</div>

				<div className='flex flex-col gap-1.5'>
					<label htmlFor='bip322-address' className={WALLET_LABEL}>
						Bitcoin Address
					</label>
					<Input
						id='bip322-address'
						value={address}
						onChange={(e) => setAddress(e.target.value)}
						placeholder='bc1p... or bc1q...'
						required
						className={`${WALLET_INPUT} font-mono text-[12px]`}
					/>
				</div>

				<div className='flex flex-col gap-1.5'>
					<label htmlFor='bip322-message' className={WALLET_LABEL}>
						Message
					</label>
					<Input
						id='bip322-message'
						value={message}
						onChange={(e) => setMessage(e.target.value)}
						placeholder='Proof of ownership...'
						required
						className={`${WALLET_INPUT} text-[12px]`}
					/>
				</div>

				<div className='flex flex-col gap-1.5'>
					<label htmlFor='bip322-sig' className={WALLET_LABEL}>
						Signature
					</label>
					<Textarea
						id='bip322-sig'
						value={signature}
						onChange={(e) => setSignature(e.target.value)}
						rows={2}
						placeholder='smp... or Base64 signature'
						required
						className={`${WALLET_TEXTAREA} font-mono text-[12px] min-h-[72px]`}
					/>
				</div>

				<Button type='submit' disabled={verifyBip322.isPending} className={`${WALLET_BTN_PRIMARY} w-full mt-auto`}>
					{verifyBip322.isPending ? 'Verifying...' : 'Verify Signature'}
				</Button>

				{verifyResult && (
					<div
						className={`rounded-lg px-3.5 py-2.5 text-[12px] border flex items-start gap-2 ${
							verifyResult.valid
								? 'bg-[#3DD68C]/10 border-[#3DD68C]/25 text-[#3DD68C]'
								: 'bg-[#E15364]/10 border-[#E15364]/25 text-[#E15364]'
						}`}
					>
						{verifyResult.valid ? (
							<CheckCircle2 className='size-4 shrink-0 mt-0.5' />
						) : (
							<XCircle className='size-4 shrink-0 mt-0.5' />
						)}
						<div>
							<div className='font-[500]'>
								{verifyResult.valid ? `Valid Signature · ${verifyResult.scriptType}` : 'Invalid Signature'}
							</div>
							<div className='text-[11px] opacity-80 mt-0.5 leading-snug'>{verifyResult.note}</div>
						</div>
					</div>
				)}
			</form>

			{/* Column B: PSBT Inspector & Raw Tx Policy Test / Broadcaster */}
			<div className='pt-6 md:pt-0 md:pl-6 flex flex-col gap-3.5'>
				<div className='flex flex-col gap-1'>
					<div className='flex items-center justify-between gap-2'>
						<div className='flex items-center gap-2'>
							<FileSearch className='size-4 text-[#FF9F2D]' />
							<h3 className='font-outfit text-[16px] font-[400] text-white'>PSBT &amp; Raw Tx</h3>
						</div>
						<div className={WALLET_SEGMENT_WRAP}>
							{(['psbt', 'rawtx'] as const).map((m) => (
								<button
									key={m}
									type='button'
									onClick={() => {
										setInspectorMode(m)
										setPsbtInfo(null)
										setRawTxInfo(null)
									}}
									className={`px-2.5 py-0.5 rounded-md text-[11px] font-[500] cursor-pointer transition-colors ${
										inspectorMode === m ? WALLET_SEGMENT_ACTIVE : WALLET_SEGMENT_IDLE
									}`}
								>
									{m === 'psbt' ? 'PSBT' : 'Raw Tx'}
								</button>
							))}
						</div>
					</div>
					<p className='text-[12px] text-white/50 leading-relaxed'>
						{inspectorMode === 'psbt'
							? 'Decode any PSBT v0 or v2 locally on your node without touching third-party explorers.'
							: 'Check a signed raw transaction against your Roots mempool policy before broadcasting.'}
					</p>
				</div>

				<div className='flex flex-col gap-1.5 flex-1'>
					<label htmlFor='tools-inspector-input' className={WALLET_LABEL}>
						{inspectorMode === 'psbt' ? 'PSBT Payload (Base64)' : 'Signed Raw Transaction (Hex)'}
					</label>
					<Textarea
						id='tools-inspector-input'
						value={inspectorInput}
						onChange={(e) => setInspectorInput(e.target.value)}
						rows={6}
						placeholder={
							inspectorMode === 'psbt'
								? 'Paste Base64 PSBT (cHNidP...)'
								: 'Paste signed raw transaction hex (02000000...)'
						}
						className={`${WALLET_TEXTAREA} font-mono text-[11px] min-h-[156px] flex-1`}
					/>
				</div>

				<div className='flex items-center gap-2 mt-auto'>
					<Button
						type='button'
						disabled={inspectPsbt.isPending || previewRawTx.isPending || !inspectorInput.trim()}
						onClick={() => void handleInspect()}
						className={`${WALLET_BTN_SECONDARY} flex-1`}
					>
						{inspectorMode === 'psbt' ? 'Decode PSBT' : 'Test Mempool Policy'}
					</Button>
					{inspectorMode === 'rawtx' && rawTxInfo?.allowed && (
						<Button
							type='button'
							disabled={broadcastRawTx.isPending}
							onClick={() => void handleBroadcastRaw()}
							className={WALLET_BTN_PRIMARY}
						>
							<Send className='size-3.5' />
							Broadcast
						</Button>
					)}
				</div>

				{psbtInfo && (
					<div className={`${WALLET_SURFACE} divide-y divide-white/[0.06] text-[12px] overflow-hidden`}>
						<div className='px-3.5 py-2 flex justify-between gap-2 text-white/55'>
							<span>TxID (PSBT v{psbtInfo.psbtVersion})</span>
							<span className='font-mono text-white'>{truncateMiddle(psbtInfo.txid, 8, 6)}</span>
						</div>
						<div className='px-3.5 py-2 flex justify-between gap-2 text-white/55'>
							<span>Inputs / Outputs</span>
							<span className='font-mono tabular-nums text-white'>
								{psbtInfo.inputs.length} in · {psbtInfo.outputs.length} out
							</span>
						</div>
						<div className='px-3.5 py-2 flex justify-between gap-2 text-white/55'>
							<span>Fee / Rate</span>
							<span className='font-mono tabular-nums text-white'>
								{psbtInfo.feeSat !== null ? `${psbtInfo.feeSat.toLocaleString()} sats` : 'Unknown'}
								{psbtInfo.feeRateSatVb !== null ? ` (${psbtInfo.feeRateSatVb} sat/vB)` : ''}
							</span>
						</div>
						<div className='px-3.5 py-2 flex justify-between gap-2 text-white/55'>
							<span>Signatures</span>
							<span className={psbtInfo.complete ? 'text-[#3DD68C]' : 'text-[#FF9F2D]'}>
								{psbtInfo.complete
									? 'Complete (ready)'
									: `${psbtInfo.signaturesCollected} collected · next: ${psbtInfo.nextStep}`}
							</span>
						</div>
					</div>
				)}

				{rawTxInfo && (
					<div className={`${WALLET_SURFACE} divide-y divide-white/[0.06] text-[12px] overflow-hidden`}>
						<div className='px-3.5 py-2 flex justify-between gap-2 text-white/55'>
							<span>Policy Check</span>
							<span className={rawTxInfo.allowed ? 'text-[#3DD68C] font-[500]' : 'text-[#E15364] font-[500]'}>
								{rawTxInfo.allowed ? 'Accepted by Roots mempool' : `Rejected: ${rawTxInfo.rejectReason ?? 'policy'}`}
							</span>
						</div>
						<div className='px-3.5 py-2 flex justify-between gap-2 text-white/55'>
							<span>TxID</span>
							<span className='font-mono text-white'>{truncateMiddle(rawTxInfo.txid, 8, 6)}</span>
						</div>
						<div className='px-3.5 py-2 flex justify-between gap-2 text-white/55'>
							<span>Size / Fee</span>
							<span className='font-mono tabular-nums text-white'>
								{rawTxInfo.vsize} vB · {rawTxInfo.feeSat !== null ? `${rawTxInfo.feeSat.toLocaleString()} sats` : 'N/A'}
							</span>
						</div>
						{rawTxInfo.outputs.slice(0, 3).map((o, idx) => (
							<div
								key={`${o.address ?? 'vout'}-${idx}`}
								className='px-3.5 py-2 flex justify-between gap-2 text-white/55'
							>
								<span className='font-mono truncate'>
									{o.address ? truncateMiddle(o.address, 8, 6) : 'Script output'}
								</span>
								<span className='font-mono tabular-nums text-white/90 shrink-0'>{formatBtc(o.amountBtc)}</span>
							</div>
						))}
					</div>
				)}
			</div>
		</div>
	)
}
