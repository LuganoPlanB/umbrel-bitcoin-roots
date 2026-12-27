import {useState} from 'react'
import copy from 'copy-to-clipboard'
import {ArrowDownLeft, ArrowUpRight, Check, ChevronRight, Clock, Copy, X as XIcon} from 'lucide-react'
import {toast} from 'sonner'

import {Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle} from '@/components/ui/dialog'
import {Button} from '@/components/ui/button'
import {GradientBorderFromTop} from '@/components/shared/GradientBorders'

import {useWalletTransactions} from '@/hooks/useWallet'
import {formatDisplayAmount, truncateMiddle} from '@/lib/wallet-import'
import {timeAgoShort} from '@/lib/time-ago-short'
import {WALLET_DIALOG, WALLET_DIALOG_CLOSE, WALLET_SURFACE} from './styles'

import type {WalletTransaction} from '#types'

function transactionAppearance(tx: WalletTransaction) {
	if (tx.confirmations <= 0) {
		return {Icon: Clock, iconStyle: 'bg-white/5 text-[#FF9F2D] border-white/[0.06]', amountStyle: 'text-white/90'}
	}
	if (tx.category === 'receive') {
		return {
			Icon: ArrowDownLeft,
			iconStyle: 'bg-[#3DD68C]/10 text-[#3DD68C] border-[#3DD68C]/20',
			amountStyle: 'text-[#3DD68C]',
		}
	}
	return {
		Icon: ArrowUpRight,
		iconStyle: 'bg-[#E15364]/10 text-[#E15364] border-[#E15364]/20',
		amountStyle: 'text-white/90',
	}
}

export function WalletActivity({
	walletName,
	unit,
	privacyBlur,
}: {
	walletName: string
	unit: 'btc' | 'sats'
	privacyBlur: boolean
}) {
	const {data: transactions = [], isLoading} = useWalletTransactions(walletName)
	const [selectedTx, setSelectedTx] = useState<WalletTransaction | null>(null)
	const [copiedId, setCopiedId] = useState<string | null>(null)

	const handleCopy = (value: string, label: string) => {
		copy(value)
		setCopiedId(value)
		toast.success(`${label} copied`)
		setTimeout(() => setCopiedId((prev) => (prev === value ? null : prev)), 1_500)
	}

	if (isLoading) {
		return (
			<div className='flex flex-col divide-y divide-white/[0.06]'>
				{['row-1', 'row-2', 'row-3'].map((k) => (
					<div key={k} className='py-3.5 flex items-center justify-between gap-3'>
						<div className='h-9 w-48 rounded-lg bg-white/[0.04] animate-pulse' />
						<div className='h-9 w-24 rounded-lg bg-white/[0.04] animate-pulse' />
					</div>
				))}
			</div>
		)
	}

	if (transactions.length === 0) {
		return (
			<div className='py-12 px-4 text-center'>
				<p className='font-outfit text-[16px] font-[400] text-white/85'>No transactions yet</p>
				<p className='text-[13px] text-white/45 mt-1 max-w-sm mx-auto leading-relaxed'>
					Receive funds on this watch-only wallet or click the rescan icon above to scan older blockchain history.
				</p>
			</div>
		)
	}

	return (
		<>
			<div className='divide-y divide-white/[0.07] -mx-2'>
				{transactions.map((tx, idx) => {
					const direction = tx.category === 'receive' ? 'Received' : 'Sent'
					const {Icon, iconStyle, amountStyle} = transactionAppearance(tx)
					const amount = formatDisplayAmount(tx.amountBtc, unit, {signed: true, hide: privacyBlur})
					const confirmations = tx.confirmations.toLocaleString()

					return (
						<button
							key={`${tx.txid}-${tx.category}-${tx.address}-${idx}`}
							type='button'
							onClick={() => setSelectedTx(tx)}
							className='group w-full px-2 py-3 hover:bg-white/[0.03] transition-colors flex items-center gap-2 sm:gap-3 text-left cursor-pointer'
						>
							<span
								className={`size-[29px] sm:size-[35px] rounded-full shrink-0 flex items-center justify-center border ${iconStyle}`}
							>
								<Icon aria-hidden className='size-3.5 sm:size-[17px]' />
							</span>
							<span className='min-w-0 flex-1'>
								<span className='flex items-center gap-2.5 text-[13px] sm:text-sm font-normal text-white'>
									<span className='truncate'>
										<span className={tx.label ? 'hidden sm:inline' : ''}>{direction}</span>
										{tx.label && (
											<span className='sm:text-white/75'>
												<span className='hidden sm:inline'> · </span>
												{tx.label}
											</span>
										)}
									</span>
									{tx.address && (
										<span className='hidden sm:inline font-mono text-xs text-white/55'>
											{truncateMiddle(tx.address, 6, 4)}
										</span>
									)}
								</span>
								<span className='block mt-0.5 text-[11px] sm:text-xs tabular-nums text-white/60'>
									{tx.label && <span className='sm:hidden'>{direction} · </span>}
									{tx.confirmations <= 0 ? (
										<span className='text-[#FF9F2D]'>Pending</span>
									) : (
										<>
											{confirmations}{' '}
											<span className='max-[380px]:hidden'>
												{tx.confirmations === 1 ? 'confirmation' : 'confirmations'}
											</span>
											<span className='min-[380px]:hidden'>{tx.confirmations === 1 ? 'conf' : 'confs'}</span>
											{tx.blockHeight != null && (
												<span className='hidden sm:inline'> · Block {tx.blockHeight.toLocaleString()}</span>
											)}
										</>
									)}
								</span>
							</span>

							<span className='text-right tabular-nums max-w-[60%] [overflow-wrap:anywhere]'>
								<span className={`block text-[13px] sm:text-sm font-medium ${amountStyle}`}>{amount}</span>
								<span className='block text-[11px] sm:text-xs text-white/60 mt-0.5'>
									{tx.time > 0 ? `${timeAgoShort(tx.time)} ago` : '—'}
								</span>
							</span>
							<ChevronRight
								aria-hidden
								className='size-3 sm:size-3.5 text-white/45 group-hover:text-white group-hover:translate-x-0.5 transition-all'
							/>
						</button>
					)
				})}
			</div>

			{/* Transaction Detail Dialog — exact Connect modal style (single detail surface, no double boxing) */}
			<Dialog open={Boolean(selectedTx)} onOpenChange={(open) => !open && setSelectedTx(null)}>
				<DialogContent showCloseButton={false} className={`${WALLET_DIALOG} sm:max-w-[540px] max-h-[90vh] p-6 gap-4`}>
					<GradientBorderFromTop />
					<DialogClose asChild>
						<button type='button' aria-label='Close' className={WALLET_DIALOG_CLOSE}>
							<XIcon className='w-3 h-3 text-white/70' />
						</button>
					</DialogClose>
					<DialogHeader className='pr-8 text-left'>
						<DialogTitle className='font-outfit text-[20px] font-[400] text-white'>
							{selectedTx?.category === 'receive' ? 'Received Transaction' : 'Sent Transaction'}
						</DialogTitle>
						<DialogDescription className='text-white/55 text-[13px]'>
							Verified directly by your Bitcoin Roots full node.
						</DialogDescription>
					</DialogHeader>

					{selectedTx && (
						<div className='flex flex-col gap-4 text-[13px] min-w-0 overflow-y-auto'>
							<div className='flex items-baseline justify-between gap-3 pt-1'>
								<span className='text-[12px] text-white/50'>Amount</span>
								<span
									className={`font-outfit font-mono tabular-nums text-[22px] font-[500] tracking-tight ${
										selectedTx.category === 'receive' ? 'text-[#3DD68C]' : 'text-white'
									}`}
								>
									{formatDisplayAmount(selectedTx.amountBtc, unit, {signed: true, hide: privacyBlur})}
								</span>
							</div>

							<div className={`${WALLET_SURFACE} divide-y divide-white/[0.06] overflow-hidden min-w-0`}>
								<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
									<span className='text-white/55 shrink-0'>Status</span>
									<span
										className={`text-right truncate tabular-nums ${selectedTx.confirmations > 0 ? 'text-[#3DD68C]' : 'text-[#FF9F2D]'}`}
									>
										{selectedTx.confirmations > 0
											? `${selectedTx.confirmations.toLocaleString()} confirmations`
											: 'Unconfirmed in mempool'}
									</span>
								</div>
								{selectedTx.blockHeight && (
									<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
										<span className='text-white/55 shrink-0'>Block Height</span>
										<span className='font-mono tabular-nums text-white/90 text-right truncate'>
											{selectedTx.blockHeight.toLocaleString()}
										</span>
									</div>
								)}
								{selectedTx.time > 0 && (
									<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
										<span className='text-white/55 shrink-0'>Time</span>
										<span className='text-white/85 text-right truncate tabular-nums'>
											{new Date(selectedTx.time * 1000).toLocaleString()}
										</span>
									</div>
								)}
								{selectedTx.feeBtc !== null && (
									<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
										<span className='text-white/55 shrink-0'>Network Fee</span>
										<span className='font-mono tabular-nums text-white/90 text-right truncate'>
											{formatDisplayAmount(selectedTx.feeBtc, 'sats', {hide: privacyBlur})}
										</span>
									</div>
								)}
								<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
									<span className='text-white/55 shrink-0'>RBF Signaling</span>
									<span className='text-white/85 text-right truncate'>
										{selectedTx.replaceable ? 'Enabled (BIP125)' : 'Disabled'}
									</span>
								</div>
								{selectedTx.address && (
									<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
										<span className='text-white/55 shrink-0'>Address</span>
										<div className='flex items-center justify-end gap-1.5 min-w-0'>
											<span className='font-mono text-[12px] text-white/85 truncate' title={selectedTx.address}>
												{truncateMiddle(selectedTx.address, 14, 10)}
											</span>
											<Button
												type='button'
												variant='ghost'
												aria-label='Copy address'
												className='h-6 w-6 p-0 has-[>svg]:px-0 shrink-0 text-white/60 hover:text-white hover:bg-transparent cursor-pointer'
												onClick={() => handleCopy(selectedTx.address, 'Address')}
											>
												{copiedId === selectedTx.address ? (
													<Check className='size-3.5 text-[#3DD68C]' />
												) : (
													<Copy className='size-3.5' />
												)}
											</Button>
										</div>
									</div>
								)}
								<div className='px-4 h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4'>
									<span className='text-white/55 shrink-0'>TxID</span>
									<div className='flex items-center justify-end gap-1.5 min-w-0'>
										<span className='font-mono text-[12px] text-white/85 truncate' title={selectedTx.txid}>
											{truncateMiddle(selectedTx.txid, 14, 14)}
										</span>
										<Button
											type='button'
											variant='ghost'
											aria-label='Copy transaction ID'
											className='h-6 w-6 p-0 has-[>svg]:px-0 shrink-0 text-white/60 hover:text-white hover:bg-transparent cursor-pointer'
											onClick={() => handleCopy(selectedTx.txid, 'TxID')}
										>
											{copiedId === selectedTx.txid ? (
												<Check className='size-3.5 text-[#3DD68C]' />
											) : (
												<Copy className='size-3.5' />
											)}
										</Button>
									</div>
								</div>
							</div>
						</div>
					)}
				</DialogContent>
			</Dialog>
		</>
	)
}
