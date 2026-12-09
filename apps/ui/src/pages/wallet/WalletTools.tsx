import {useState} from 'react'
import {CheckCircle2, FileSearch, Send, ShieldCheck, XCircle} from 'lucide-react'
import {toast} from 'sonner'

import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'

import {useBroadcastRawTx, useInspectPsbt, usePreviewRawTx, useVerifyBip322} from '@/hooks/useWallet'
import {formatBtc, truncateMiddle} from '@/lib/wallet-import'

import type {WalletBip322VerifyResponse, WalletPsbtInspectResponse, WalletRawTxPreviewResponse} from '#types'

export function WalletTools() {
	// Left panel: BIP322 message verification (works wallet-free)
	const [address, setAddress] = useState('')
	const [message, setMessage] = useState('')
	const [signature, setSignature] = useState('')
	const [verifyResult, setVerifyResult] = useState<WalletBip322VerifyResponse | null>(null)
	const verifyBip322 = useVerifyBip322()

	// Right panel: PSBT Inspector & Raw Tx Policy Test / Broadcaster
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
			toast.success('Raw transaction broadcast!', {description: truncateMiddle(res.txid, 12, 10)})
			setRawTxInfo(null)
			setInspectorInput('')
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Broadcast rejected')
		}
	}

	return (
		<div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
			{/* Panel A: BIP322 Message Verification */}
			<form
				onSubmit={handleVerify}
				className='rounded-2xl bg-[#191616]/85 border border-white/10 p-4 flex flex-col gap-3'
			>
				<div className='flex items-center justify-between gap-2'>
					<div className='flex items-center gap-2'>
						<ShieldCheck className='w-4 h-4 text-[#FF9F2D]' />
						<h3 className='font-outfit text-[16px] font-[500] text-white'>BIP322 Message Verification</h3>
					</div>
				</div>
				<span className='inline-flex items-center gap-1.5 w-fit rounded-full bg-white/5 border border-white/10 px-2.5 py-0.5 text-[11px] text-white/65'>
					<span className='w-1.5 h-1.5 rounded-full bg-[#3DD68C]' />
					Native P2WPKH, P2WSH, P2TR &amp; Legacy P2PKH
				</span>

				<div className='flex flex-col gap-1'>
					<label htmlFor='bip322-address' className='text-[11px] text-white/60'>
						Bitcoin Address
					</label>
					<Input
						id='bip322-address'
						value={address}
						onChange={(e) => setAddress(e.target.value)}
						placeholder='bc1p... or bc1q...'
						required
						className='bg-[#141111] border-white/10 font-mono text-[12px] text-white placeholder:text-white/30'
					/>
				</div>

				<div className='flex flex-col gap-1'>
					<label htmlFor='bip322-message' className='text-[11px] text-white/60'>
						Message
					</label>
					<Input
						id='bip322-message'
						value={message}
						onChange={(e) => setMessage(e.target.value)}
						placeholder='Proof of ownership...'
						required
						className='bg-[#141111] border-white/10 text-[12px] text-white placeholder:text-white/30'
					/>
				</div>

				<div className='flex flex-col gap-1'>
					<label htmlFor='bip322-sig' className='text-[11px] text-white/60'>
						BIP322 / Compact Signature
					</label>
					<Textarea
						id='bip322-sig'
						value={signature}
						onChange={(e) => setSignature(e.target.value)}
						rows={2}
						placeholder='smp... or Base64 signature'
						required
						className='bg-[#141111] border-white/10 font-mono text-[12px] text-white placeholder:text-white/30'
					/>
				</div>

				<Button
					type='submit'
					variant='outline'
					disabled={verifyBip322.isPending}
					className='rounded-xl border-[#F7931A]/40 bg-[#F7931A]/10 hover:bg-[#F7931A]/20 text-[#FF9F2D] text-[13px]'
				>
					{verifyBip322.isPending ? 'Verifying...' : 'Verify Signature'}
				</Button>

				{verifyResult && (
					<div
						className={`rounded-xl px-3 py-2.5 text-[12px] border flex items-start gap-2 ${
							verifyResult.valid
								? 'bg-[#3DD68C]/12 border-[#3DD68C]/30 text-[#3DD68C]'
								: 'bg-[#E15364]/12 border-[#E15364]/30 text-[#E15364]'
						}`}
					>
						{verifyResult.valid ? (
							<CheckCircle2 className='w-4 h-4 shrink-0 mt-0.5' />
						) : (
							<XCircle className='w-4 h-4 shrink-0 mt-0.5' />
						)}
						<div>
							<div className='font-medium'>
								{verifyResult.valid ? `Valid Signature · ${verifyResult.scriptType}` : 'Invalid Signature'}
							</div>
							<div className='text-[11px] opacity-80 mt-0.5'>{verifyResult.note}</div>
						</div>
					</div>
				)}
			</form>

			{/* Panel B: PSBT Inspector & Raw Tx Policy Test / Broadcaster */}
			<div className='rounded-2xl bg-[#191616]/85 border border-white/10 p-4 flex flex-col gap-3'>
				<div className='flex items-center justify-between gap-2'>
					<div className='flex items-center gap-2'>
						<FileSearch className='w-4 h-4 text-[#FF9F2D]' />
						<h3 className='font-outfit text-[16px] font-[500] text-white'>PSBT &amp; Raw Tx Inspector</h3>
					</div>
					<div className='inline-flex rounded-lg bg-[#141111] border border-white/10 p-0.5 text-[11px]'>
						{(['psbt', 'rawtx'] as const).map((m) => (
							<button
								key={m}
								type='button'
								onClick={() => {
									setInspectorMode(m)
									setPsbtInfo(null)
									setRawTxInfo(null)
								}}
								className={`px-2 py-0.5 rounded-md cursor-pointer ${
									inspectorMode === m ? 'bg-[#F7931A]/20 text-[#FF9F2D]' : 'text-white/55 hover:text-white'
								}`}
							>
								{m === 'psbt' ? 'PSBT' : 'Raw Tx'}
							</button>
						))}
					</div>
				</div>

				<p className='text-[11px] text-white/50'>
					{inspectorMode === 'psbt'
						? 'Decode any PSBT v0/v2 locally with your node (no third-party explorer).'
						: 'Check a signed raw transaction against your Roots mempool policy before broadcasting.'}
				</p>

				<Textarea
					value={inspectorInput}
					onChange={(e) => setInspectorInput(e.target.value)}
					rows={4}
					placeholder={
						inspectorMode === 'psbt'
							? 'Paste Base64 PSBT (cHNidP...)'
							: 'Paste signed raw transaction hex (02000000...)'
					}
					className='bg-[#141111] border-white/10 font-mono text-[11px] text-white placeholder:text-white/30'
				/>

				<div className='flex items-center gap-2'>
					<Button
						type='button'
						variant='outline'
						disabled={inspectPsbt.isPending || previewRawTx.isPending || !inspectorInput.trim()}
						onClick={() => void handleInspect()}
						className='flex-1 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white text-[12px]'
					>
						{inspectorMode === 'psbt' ? 'Decode PSBT' : 'Test Mempool Policy'}
					</Button>
					{inspectorMode === 'rawtx' && rawTxInfo?.allowed && (
						<Button
							type='button'
							disabled={broadcastRawTx.isPending}
							onClick={() => void handleBroadcastRaw()}
							className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl text-[12px]'
						>
							<Send className='w-3.5 h-3.5 mr-1.5' />
							Broadcast
						</Button>
					)}
				</div>

				{psbtInfo && (
					<div className='rounded-xl bg-[#141111] border border-white/8 p-3 text-[11px] flex flex-col gap-1.5'>
						<div className='flex justify-between text-white/60'>
							<span>TxID (PSBT v{psbtInfo.psbtVersion})</span>
							<span className='font-mono text-white'>{truncateMiddle(psbtInfo.txid, 8, 6)}</span>
						</div>
						<div className='flex justify-between text-white/60'>
							<span>Inputs / Outputs</span>
							<span className='font-mono text-white'>
								{psbtInfo.inputs.length} in · {psbtInfo.outputs.length} out
							</span>
						</div>
						<div className='flex justify-between text-white/60'>
							<span>Fee / Rate</span>
							<span className='font-mono text-white'>
								{psbtInfo.feeSat !== null ? `${psbtInfo.feeSat.toLocaleString()} sats` : 'Unknown'}
								{psbtInfo.feeRateSatVb !== null ? ` (${psbtInfo.feeRateSatVb} sat/vB)` : ''}
							</span>
						</div>
						<div className='flex justify-between text-white/60'>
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
					<div className='rounded-xl bg-[#141111] border border-white/8 p-3 text-[11px] flex flex-col gap-1.5'>
						<div className='flex justify-between text-white/60'>
							<span>Policy Check</span>
							<span className={rawTxInfo.allowed ? 'text-[#3DD68C] font-medium' : 'text-[#E15364] font-medium'}>
								{rawTxInfo.allowed ? 'Accepted by Roots mempool' : `Rejected: ${rawTxInfo.rejectReason ?? 'policy'}`}
							</span>
						</div>
						<div className='flex justify-between text-white/60'>
							<span>TxID</span>
							<span className='font-mono text-white'>{truncateMiddle(rawTxInfo.txid, 8, 6)}</span>
						</div>
						<div className='flex justify-between text-white/60'>
							<span>Size / Fee</span>
							<span className='font-mono text-white'>
								{rawTxInfo.vsize} vB · {rawTxInfo.feeSat !== null ? `${rawTxInfo.feeSat.toLocaleString()} sats` : 'N/A'}
							</span>
						</div>
						{rawTxInfo.outputs.slice(0, 3).map((o, idx) => (
							<div key={`${o.address ?? 'vout'}-${idx}`} className='flex justify-between text-white/55'>
								<span className='font-mono truncate'>
									{o.address ? truncateMiddle(o.address, 8, 6) : 'Script output'}
								</span>
								<span className='font-mono text-white/90 shrink-0'>{formatBtc(o.amountBtc)}</span>
							</div>
						))}
					</div>
				)}
			</div>
		</div>
	)
}
