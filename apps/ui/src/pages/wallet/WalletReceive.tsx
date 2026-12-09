import {useState} from 'react'
import QrSvg from '@wojtekmaj/react-qr-svg'
import copy from 'copy-to-clipboard'
import {Check, Copy, RefreshCw, ShieldCheck, Tag} from 'lucide-react'
import {toast} from 'sonner'

import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'

import {useGenerateNewReceiveAddress, useSetAddressLabel, useWalletAddresses, useWalletReceive} from '@/hooks/useWallet'
import {formatDisplayAmount, truncateMiddle} from '@/lib/wallet-import'
import {WALLET_BTN_PRIMARY, WALLET_BTN_SECONDARY, WALLET_INPUT, WALLET_PANEL} from './styles'

export function WalletReceive({
	walletName,
	unit,
	privacyBlur,
}: {
	walletName: string
	unit: 'btc' | 'sats'
	privacyBlur: boolean
}) {
	const {data: receive, isLoading} = useWalletReceive(walletName)
	const {data: addresses = []} = useWalletAddresses(walletName)
	const generateNew = useGenerateNewReceiveAddress(walletName)
	const setAddressLabel = useSetAddressLabel(walletName)

	const [requestedAmount, setRequestedAmount] = useState('')
	const [labelDraft, setLabelDraft] = useState('')
	const [copied, setCopied] = useState(false)

	const qrValue = (() => {
		if (!receive?.address) return ''
		const params = new URLSearchParams()
		const amt = Number.parseFloat(requestedAmount)
		if (Number.isFinite(amt) && amt > 0) params.set('amount', amt.toFixed(8))
		const lbl = labelDraft.trim() || receive.label
		if (lbl) params.set('label', lbl)
		const query = params.toString()
		return query ? `bitcoin:${receive.address}?${query}` : receive.address
	})()

	const handleCopy = (value: string) => {
		copy(value)
		setCopied(true)
		toast.success('Address copied')
		setTimeout(() => setCopied(false), 1_500)
	}

	const handleSaveLabel = () => {
		if (!receive?.address) return
		setAddressLabel.mutate(
			{address: receive.address, label: labelDraft.trim()},
			{
				onSuccess: () => toast.success('Address label saved'),
				onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to save label'),
			},
		)
	}

	if (isLoading) {
		return <div className='h-56 rounded-2xl bg-white/[0.04] animate-pulse' />
	}

	return (
		<div className='flex flex-col gap-5'>
			<div className='grid grid-cols-1 md:grid-cols-[224px_1fr] gap-4 items-start'>
				{/* Signature Bitcoin Roots QR Card (matches Connect -> Electrum QR) */}
				<div className={`${WALLET_PANEL} p-4 flex flex-col items-center gap-3`}>
					<span className='text-[11px] font-[500] text-white/50'>
						{requestedAmount ? 'BIP21 Payment URI' : 'Receive Address QR'}
					</span>
					{qrValue ? (
						<div className='p-2 rounded-xl bg-[#161313]'>
							<QrSvg
								value={qrValue}
								width={176}
								height={176}
								level='M'
								fgColor='#9C4C00'
								bgColor='transparent'
								cellClassPrefix='walletQrPx'
								style={{display: 'block', shapeRendering: 'crispEdges'}}
							/>
							<style>{`
								.walletQrPx-filled {
									stroke: #FF7E05 !important;
									stroke-width: 0.5px !important;
									stroke-linejoin: miter;
									vector-effect: non-scaling-stroke;
								}
							`}</style>
						</div>
					) : (
						<div className='h-[176px] w-[176px] rounded-xl bg-white/[0.04]' />
					)}
				</div>

				{/* Address & BIP21 Details */}
				<div className='flex flex-col gap-3.5 min-w-0'>
					<div className={`${WALLET_PANEL} p-4 flex flex-col gap-3`}>
						<div className='flex items-center justify-between gap-2'>
							<span className='text-[11px] uppercase tracking-wider text-white/45'>Current Unused Address</span>
							{receive?.derivationPath && (
								<span className='font-mono text-[11px] text-[#FF9F2D]'>{receive.derivationPath}</span>
							)}
						</div>
						<div className='rounded-xl bg-[#191616] border border-white/[0.06] px-3.5 py-2.5 font-mono text-[13px] text-white/95 break-all leading-relaxed'>
							{receive?.address ?? 'No active receive descriptor'}
						</div>
						<div className='flex flex-wrap items-center gap-2'>
							<Button
								type='button'
								disabled={!receive?.address}
								onClick={() => receive?.address && handleCopy(receive.address)}
								className={`${WALLET_BTN_PRIMARY} h-8 px-3.5 text-[12px]`}
							>
								{copied ? <Check className='size-3.5' /> : <Copy className='size-3.5' />}
								{copied ? 'Copied' : 'Copy Address'}
							</Button>
							<Button
								type='button'
								disabled={generateNew.isPending}
								onClick={() =>
									generateNew.mutate(undefined, {
										onSuccess: () => {
											setLabelDraft('')
											toast.success('Derived fresh unused receive address')
										},
										onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to derive address'),
									})
								}
								className={`${WALLET_BTN_SECONDARY} h-8 px-3.5 text-[12px]`}
							>
								<RefreshCw className={`size-3.5 ${generateNew.isPending ? 'animate-spin' : ''}`} />
								Fresh Address
							</Button>
						</div>
					</div>

					{/* Label & Optional BIP21 Amount */}
					<div className='grid grid-cols-1 sm:grid-cols-2 gap-2.5'>
						<div className='flex items-center gap-2'>
							<Input
								value={labelDraft}
								onChange={(e) => setLabelDraft(e.target.value)}
								placeholder={receive?.label || 'Address label (e.g. Savings DCA)'}
								className={`${WALLET_INPUT} h-9 text-[12px]`}
							/>
							<Button
								type='button'
								disabled={setAddressLabel.isPending || !receive?.address}
								onClick={handleSaveLabel}
								className={`${WALLET_BTN_SECONDARY} h-9 w-9 p-0 shrink-0`}
								title='Save label'
							>
								<Tag className='size-3.5' />
							</Button>
						</div>
						<Input
							type='number'
							step='0.00000001'
							min='0'
							value={requestedAmount}
							onChange={(e) => setRequestedAmount(e.target.value)}
							placeholder='Optional amount (BTC) for QR'
							className={`${WALLET_INPUT} h-9 font-mono text-[12px]`}
						/>
					</div>

					<div className='rounded-xl bg-[#3DD68C]/[0.07] border border-[#3DD68C]/20 px-3.5 py-2.5 text-[12px] text-white/70 flex items-center gap-2'>
						<ShieldCheck className='size-4 text-[#3DD68C] shrink-0' />
						<span>Verify this address on your hardware wallet screen before receiving large deposits.</span>
					</div>
				</div>
			</div>

			{/* Derived Addresses List */}
			{addresses.length > 0 && (
				<div className={`${WALLET_PANEL} overflow-hidden`}>
					<div className='px-4 py-2.5 border-b border-white/[0.06] flex items-center justify-between'>
						<span className='text-[12px] font-[500] text-white/75'>Derived Addresses ({addresses.length})</span>
						<span className='text-[11px] text-white/40'>Click any row to copy</span>
					</div>
					<div className='max-h-52 overflow-y-auto divide-y divide-white/[0.06]'>
						{addresses.map((entry) => (
							<button
								key={entry.address}
								type='button'
								onClick={() => handleCopy(entry.address)}
								className='w-full px-4 py-2.5 hover:bg-white/[0.03] transition-colors flex items-center justify-between gap-3 text-left cursor-pointer'
							>
								<div className='min-w-0 flex items-center gap-2.5'>
									<span
										className={`w-1.5 h-1.5 rounded-full shrink-0 ${entry.used ? 'bg-[#F7931A]' : 'bg-[#3DD68C]'}`}
									/>
									<span className='font-mono text-[12px] text-white/85 truncate'>
										{truncateMiddle(entry.address, 12, 8)}
									</span>
									{entry.label && (
										<span className='rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-white/65 truncate max-w-[140px]'>
											{entry.label}
										</span>
									)}
								</div>
								<div className='text-right shrink-0 flex items-center gap-2.5'>
									<span className='font-mono text-[12px] text-white/75'>
										{formatDisplayAmount(entry.totalReceivedBtc, unit, {hide: privacyBlur})}
									</span>
									<span className='text-[11px] text-white/40 w-12 text-right'>
										{entry.used ? `${entry.txCount} tx` : 'Unused'}
									</span>
								</div>
							</button>
						))}
					</div>
				</div>
			)}
		</div>
	)
}
