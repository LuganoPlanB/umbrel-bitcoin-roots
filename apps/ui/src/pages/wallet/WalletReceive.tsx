import {useState} from 'react'
import QrSvg from '@wojtekmaj/react-qr-svg'
import copy from 'copy-to-clipboard'
import {Check, Copy, RefreshCw, ShieldCheck, Tag} from 'lucide-react'
import {toast} from 'sonner'

import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'

import {useGenerateNewReceiveAddress, useSetAddressLabel, useWalletAddresses, useWalletReceive} from '@/hooks/useWallet'
import {formatDisplayAmount, truncateMiddle} from '@/lib/wallet-import'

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
		toast.success('Receive address copied')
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
		return <div className='h-56 rounded-2xl bg-white/5 animate-pulse my-2' />
	}

	return (
		<div className='flex flex-col gap-5'>
			<div className='grid grid-cols-1 md:grid-cols-[220px_1fr] gap-5 items-start'>
				{/* Orange-on-dark QR card matching Connect -> Electrum aesthetic */}
				<div className='rounded-2xl bg-[#191616] border border-white/10 p-4 flex flex-col items-center gap-3'>
					{qrValue ? (
						<div className='p-2 rounded-xl bg-[#141111]'>
							<QrSvg value={qrValue} width={176} height={176} level='M' bgColor='#141111' fgColor='#FF7E05' />
						</div>
					) : (
						<div className='h-[176px] w-[176px] rounded-xl bg-white/5' />
					)}
					<span className='text-[11px] text-white/50 text-center'>
						{requestedAmount ? 'BIP21 Payment URI' : 'On-Chain Receive Address'}
					</span>
				</div>

				{/* Address details & BIP21 options */}
				<div className='flex flex-col gap-3.5 min-w-0'>
					<div className='rounded-2xl bg-[#191616] border border-white/10 p-3.5'>
						<div className='flex items-center justify-between gap-2 mb-1.5'>
							<span className='text-[11px] uppercase tracking-wider text-white/45'>Current Unused Address</span>
							{receive?.derivationPath && (
								<span className='font-mono text-[11px] text-[#FF9F2D]'>{receive.derivationPath}</span>
							)}
						</div>
						<div className='font-mono text-[13px] text-white break-all leading-relaxed'>
							{receive?.address ?? 'No active receive descriptor'}
						</div>
						<div className='flex flex-wrap items-center gap-2 mt-3'>
							<Button
								type='button'
								size='sm'
								disabled={!receive?.address}
								onClick={() => receive?.address && handleCopy(receive.address)}
								className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl h-8 px-3.5 text-[12px]'
							>
								{copied ? <Check className='w-3.5 h-3.5 mr-1.5' /> : <Copy className='w-3.5 h-3.5 mr-1.5' />}
								{copied ? 'Copied' : 'Copy Address'}
							</Button>
							<Button
								type='button'
								size='sm'
								variant='outline'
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
								className='rounded-xl h-8 border-white/15 bg-white/5 hover:bg-white/10 text-white text-[12px]'
							>
								<RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${generateNew.isPending ? 'animate-spin' : ''}`} />
								Fresh Address
							</Button>
						</div>
					</div>

					{/* Label & optional BIP21 amount */}
					<div className='grid grid-cols-1 sm:grid-cols-2 gap-2.5'>
						<div className='flex items-center gap-1.5'>
							<Input
								value={labelDraft}
								onChange={(e) => setLabelDraft(e.target.value)}
								placeholder={receive?.label || 'Address label (e.g. Savings DCA)'}
								className='bg-[#191616] border-white/10 text-[12px] text-white placeholder:text-white/35 h-9'
							/>
							<Button
								type='button'
								size='sm'
								variant='outline'
								disabled={setAddressLabel.isPending || !receive?.address}
								onClick={handleSaveLabel}
								className='h-9 border-white/15 bg-white/5 hover:bg-white/10 text-white shrink-0'
								title='Save label'
							>
								<Tag className='w-3.5 h-3.5' />
							</Button>
						</div>
						<Input
							type='number'
							step='0.00000001'
							min='0'
							value={requestedAmount}
							onChange={(e) => setRequestedAmount(e.target.value)}
							placeholder='Optional amount (BTC) for QR'
							className='bg-[#191616] border-white/10 text-[12px] font-mono text-white placeholder:text-white/35 h-9'
						/>
					</div>

					<div className='rounded-xl bg-[#3DD68C]/8 border border-[#3DD68C]/20 px-3 py-2 text-[12px] text-white/70 flex items-center gap-2'>
						<ShieldCheck className='w-4 h-4 text-[#3DD68C] shrink-0' />
						<span>Verify this address on your hardware wallet screen before sending large amounts.</span>
					</div>
				</div>
			</div>

			{/* Derived Addresses Explorer */}
			{addresses.length > 0 && (
				<div className='rounded-2xl bg-[#191616]/75 border border-white/10 overflow-hidden'>
					<div className='px-4 py-2.5 border-b border-white/8 flex items-center justify-between'>
						<span className='text-[12px] font-medium text-white/75'>Derived Addresses ({addresses.length})</span>
						<span className='text-[11px] text-white/45'>Click to copy</span>
					</div>
					<div className='max-h-52 overflow-y-auto divide-y divide-white/6'>
						{addresses.map((entry) => (
							<button
								key={entry.address}
								type='button'
								onClick={() => handleCopy(entry.address)}
								className='w-full px-4 py-2.5 hover:bg-white/[0.03] flex items-center justify-between gap-3 text-left cursor-pointer'
							>
								<div className='min-w-0 flex items-center gap-2'>
									<span
										className={`w-1.5 h-1.5 rounded-full shrink-0 ${entry.used ? 'bg-[#F7931A]' : 'bg-[#3DD68C]'}`}
									/>
									<span className='font-mono text-[12px] text-white/85 truncate'>
										{truncateMiddle(entry.address, 12, 8)}
									</span>
									{entry.label && (
										<span className='rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] text-white/60 truncate max-w-[140px]'>
											{entry.label}
										</span>
									)}
								</div>
								<div className='text-right shrink-0 flex items-center gap-2'>
									<span className='font-mono text-[12px] text-white/70'>
										{formatDisplayAmount(entry.totalReceivedBtc, unit, {hide: privacyBlur})}
									</span>
									<span className='text-[11px] text-white/40'>{entry.used ? `${entry.txCount} tx` : 'Unused'}</span>
								</div>
							</button>
						))}
					</div>
				</div>
			)}
		</div>
	)
}
