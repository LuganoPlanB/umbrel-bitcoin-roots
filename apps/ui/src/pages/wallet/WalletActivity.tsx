import {useState} from 'react'
import copy from 'copy-to-clipboard'
import {ArrowDownLeft, ArrowUpRight, Check, Clock, Copy} from 'lucide-react'
import {toast} from 'sonner'

import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from '@/components/ui/dialog'
import {Button} from '@/components/ui/button'
import {GradientBorderFromTop} from '@/components/shared/GradientBorders'

import {useWalletTransactions} from '@/hooks/useWallet'
import {formatDisplayAmount, truncateMiddle} from '@/lib/wallet-import'
import {timeAgoShort} from '@/lib/time-ago-short'
import {WALLET_DIALOG, WALLET_PANEL} from './styles'

import type {WalletTransaction} from '#types'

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
			<div className='flex flex-col gap-2 py-2'>
				{['row-1', 'row-2', 'row-3'].map((k) => (
					<div key={k} className='h-16 rounded-xl bg-white/[0.04] animate-pulse' />
				))}
			</div>
		)
	}

	if (transactions.length === 0) {
		return (
			<div className={`${WALLET_PANEL} py-12 px-6 text-center`}>
				<p className='font-outfit text-[16px] font-[500] text-white/85'>No transactions yet</p>
				<p className='text-[13px] text-white/45 mt-1 max-w-sm mx-auto'>
					Receive funds on this watch-only wallet or click the rescan icon above to scan older blockchain history.
				</p>
			</div>
		)
	}

	return (
		<>
			<div className={`${WALLET_PANEL} overflow-hidden divide-y divide-white/[0.06]`}>
				{transactions.map((tx, idx) => {
					const isReceive = tx.category === 'receive'
					const isPending = tx.confirmations <= 0
					const rowKey = `${tx.txid}-${tx.category}-${tx.address}-${idx}`

					return (
						<button
							key={rowKey}
							type='button'
							onClick={() => setSelectedTx(tx)}
							className='w-full px-4 py-3.5 hover:bg-white/[0.03] transition-colors flex items-center justify-between gap-3 text-left cursor-pointer'
						>
							<div className='flex items-center gap-3 min-w-0'>
								<div
									className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center ${
										isReceive
											? 'bg-[#3DD68C]/10 text-[#3DD68C] border border-[#3DD68C]/25'
											: 'bg-[#E15364]/10 text-[#E15364] border border-[#E15364]/25'
									}`}
								>
									{isReceive ? <ArrowDownLeft className='size-4' /> : <ArrowUpRight className='size-4' />}
								</div>
								<div className='min-w-0'>
									<div className='flex items-center gap-2 flex-wrap'>
										<span className='text-[14px] font-[500] text-white'>
											{isReceive ? 'Received' : 'Sent'}
											{tx.label ? ` · ${tx.label}` : ''}
										</span>
										{tx.address && (
											<span className='rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-white/55'>
												{truncateMiddle(tx.address, 6, 4)}
											</span>
										)}
										{isPending && (
											<span className='inline-flex items-center gap-1 rounded-full bg-[#F7931A]/15 text-[#FF9F2D] px-2 py-0.5 text-[10px] font-[500]'>
												<Clock className='size-3' />
												Mempool
											</span>
										)}
									</div>
									<div className='text-[12px] text-white/45 mt-0.5'>
										{isPending
											? 'Unconfirmed'
											: `${tx.confirmations.toLocaleString()} confs${tx.blockHeight ? ` · Block ${tx.blockHeight.toLocaleString()}` : ''}`}
									</div>
								</div>
							</div>

							<div className='text-right shrink-0'>
								<div className={`font-mono text-[14px] font-[500] ${isReceive ? 'text-[#3DD68C]' : 'text-white/90'}`}>
									{formatDisplayAmount(tx.amountBtc, unit, {signed: true, hide: privacyBlur})}
								</div>
								<div className='text-[11px] text-white/45 mt-0.5'>
									{tx.time > 0 ? timeAgoShort(tx.time * 1000) : 'Pending'}
								</div>
							</div>
						</button>
					)
				})}
			</div>

			{/* Transaction Detail Dialog — exact Connect modal style */}
			<Dialog open={Boolean(selectedTx)} onOpenChange={(open) => !open && setSelectedTx(null)}>
				<DialogContent className={`${WALLET_DIALOG} sm:max-w-lg p-6`}>
					<GradientBorderFromTop />
					<DialogHeader>
						<DialogTitle className='font-outfit text-[20px] font-[500] text-white'>
							{selectedTx?.category === 'receive' ? 'Received Transaction' : 'Sent Transaction'}
						</DialogTitle>
						<DialogDescription className='text-white/55 text-[13px]'>
							Verified directly by your Bitcoin Roots full node.
						</DialogDescription>
					</DialogHeader>

					{selectedTx && (
						<div className='flex flex-col gap-3 text-[13px]'>
							<div className={`${WALLET_PANEL} px-4 py-3.5 flex items-center justify-between`}>
								<span className='text-white/55'>Amount</span>
								<span
									className={`font-mono text-[16px] font-[500] ${
										selectedTx.category === 'receive' ? 'text-[#3DD68C]' : 'text-white'
									}`}
								>
									{formatDisplayAmount(selectedTx.amountBtc, unit, {signed: true, hide: privacyBlur})}
								</span>
							</div>

							<div className={`${WALLET_PANEL} divide-y divide-white/[0.06] overflow-hidden`}>
								<div className='px-4 h-[42px] flex items-center justify-between gap-3'>
									<span className='text-white/55'>Status</span>
									<span className={selectedTx.confirmations > 0 ? 'text-[#3DD68C]' : 'text-[#FF9F2D]'}>
										{selectedTx.confirmations > 0
											? `${selectedTx.confirmations.toLocaleString()} confirmations`
											: 'Unconfirmed in mempool'}
									</span>
								</div>
								{selectedTx.blockHeight && (
									<div className='px-4 h-[42px] flex items-center justify-between gap-3'>
										<span className='text-white/55'>Block Height</span>
										<span className='font-mono text-white/90'>{selectedTx.blockHeight.toLocaleString()}</span>
									</div>
								)}
								{selectedTx.feeBtc !== null && (
									<div className='px-4 h-[42px] flex items-center justify-between gap-3'>
										<span className='text-white/55'>Network Fee</span>
										<span className='font-mono text-white/90'>
											{formatDisplayAmount(selectedTx.feeBtc, 'sats', {hide: privacyBlur})}
										</span>
									</div>
								)}
								<div className='px-4 h-[42px] flex items-center justify-between gap-3'>
									<span className='text-white/55'>RBF Signaling</span>
									<span className='text-white/85'>{selectedTx.replaceable ? 'Enabled (BIP125)' : 'Disabled'}</span>
								</div>
								{selectedTx.address && (
									<div className='px-4 h-[42px] flex items-center justify-between gap-3'>
										<span className='text-white/55 shrink-0'>Address</span>
										<div className='flex items-center gap-1.5 min-w-0'>
											<span className='font-mono text-[12px] text-white/85 truncate'>{selectedTx.address}</span>
											<Button
												type='button'
												variant='ghost'
												className='h-6 w-6 p-0 text-white/60 hover:text-white hover:bg-transparent cursor-pointer'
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
								<div className='px-4 h-[42px] flex items-center justify-between gap-3'>
									<span className='text-white/55 shrink-0'>TxID</span>
									<div className='flex items-center gap-1.5 min-w-0'>
										<span className='font-mono text-[12px] text-white/85 truncate'>{selectedTx.txid}</span>
										<Button
											type='button'
											variant='ghost'
											className='h-6 w-6 p-0 text-white/60 hover:text-white hover:bg-transparent cursor-pointer'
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
