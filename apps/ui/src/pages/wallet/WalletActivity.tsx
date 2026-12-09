import {useState} from 'react'
import copy from 'copy-to-clipboard'
import {ArrowDownLeft, ArrowUpRight, Clock, Copy, Check} from 'lucide-react'
import {toast} from 'sonner'

import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from '@/components/ui/dialog'
import {Button} from '@/components/ui/button'

import {useWalletTransactions} from '@/hooks/useWallet'
import {formatDisplayAmount, truncateMiddle} from '@/lib/wallet-import'
import {timeAgoShort} from '@/lib/time-ago-short'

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
			<div className='flex flex-col gap-2 py-4'>
				{['row-1', 'row-2', 'row-3'].map((k) => (
					<div key={k} className='h-16 rounded-2xl bg-white/5 animate-pulse' />
				))}
			</div>
		)
	}

	if (transactions.length === 0) {
		return (
			<div className='py-10 text-center'>
				<p className='text-[14px] text-white/70 font-medium'>No transactions found yet</p>
				<p className='text-[12px] text-white/45 mt-1'>
					Receive funds on this watch-only wallet or run a rescan from an earlier block height to see older history.
				</p>
			</div>
		)
	}

	return (
		<>
			<div className='divide-y divide-white/6'>
				{transactions.map((tx, idx) => {
					const isReceive = tx.category === 'receive'
					const isPending = tx.confirmations <= 0
					const rowKey = `${tx.txid}-${tx.category}-${tx.address}-${idx}`

					return (
						<button
							key={rowKey}
							type='button'
							onClick={() => setSelectedTx(tx)}
							className='w-full py-3.5 px-2 -mx-2 rounded-xl hover:bg-white/[0.03] transition-colors flex items-center justify-between gap-3 text-left cursor-pointer'
						>
							<div className='flex items-center gap-3 min-w-0'>
								<div
									className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center ${
										isReceive
											? 'bg-[#3DD68C]/12 text-[#3DD68C] border border-[#3DD68C]/25'
											: 'bg-[#E15364]/12 text-[#E15364] border border-[#E15364]/25'
									}`}
								>
									{isReceive ? <ArrowDownLeft className='w-4 h-4' /> : <ArrowUpRight className='w-4 h-4' />}
								</div>
								<div className='min-w-0'>
									<div className='flex items-center gap-2 flex-wrap'>
										<span className='text-[14px] font-medium text-white'>
											{isReceive ? 'Received' : 'Sent'}
											{tx.label ? ` · ${tx.label}` : ''}
										</span>
										{tx.address && (
											<span className='rounded-md bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-white/55'>
												{truncateMiddle(tx.address, 6, 4)}
											</span>
										)}
										{isPending && (
											<span className='inline-flex items-center gap-1 rounded-full bg-[#F7931A]/15 text-[#FF9F2D] px-2 py-0.5 text-[10px] font-medium'>
												<Clock className='w-3 h-3' />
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
								<div className={`font-mono text-[14px] font-medium ${isReceive ? 'text-[#3DD68C]' : 'text-white/90'}`}>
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

			{/* Transaction Detail Dialog */}
			<Dialog open={Boolean(selectedTx)} onOpenChange={(open) => !open && setSelectedTx(null)}>
				<DialogContent className='bg-[#201c1c] border-white/10 text-white rounded-3xl max-w-lg'>
					<DialogHeader>
						<DialogTitle className='font-outfit text-[20px] font-[500]'>
							{selectedTx?.category === 'receive' ? 'Received Transaction' : 'Sent Transaction'}
						</DialogTitle>
						<DialogDescription className='text-white/55 text-[13px]'>
							Observed directly by your Bitcoin Roots full node.
						</DialogDescription>
					</DialogHeader>

					{selectedTx && (
						<div className='flex flex-col gap-3 text-[13px]'>
							<div className='rounded-2xl bg-[#191616] border border-white/10 p-4 flex items-center justify-between'>
								<span className='text-white/60'>Amount</span>
								<span
									className={`font-mono text-[16px] font-medium ${
										selectedTx.category === 'receive' ? 'text-[#3DD68C]' : 'text-white'
									}`}
								>
									{formatDisplayAmount(selectedTx.amountBtc, unit, {signed: true, hide: privacyBlur})}
								</span>
							</div>

							<div className='rounded-2xl bg-[#191616] border border-white/10 divide-y divide-white/8'>
								<div className='px-4 py-2.5 flex items-center justify-between gap-2'>
									<span className='text-white/55'>Status</span>
									<span className={selectedTx.confirmations > 0 ? 'text-[#3DD68C]' : 'text-[#FF9F2D]'}>
										{selectedTx.confirmations > 0
											? `${selectedTx.confirmations.toLocaleString()} confirmations`
											: 'Unconfirmed in mempool'}
									</span>
								</div>
								{selectedTx.blockHeight && (
									<div className='px-4 py-2.5 flex items-center justify-between gap-2'>
										<span className='text-white/55'>Block Height</span>
										<span className='font-mono text-white'>{selectedTx.blockHeight.toLocaleString()}</span>
									</div>
								)}
								{selectedTx.feeBtc !== null && (
									<div className='px-4 py-2.5 flex items-center justify-between gap-2'>
										<span className='text-white/55'>Network Fee</span>
										<span className='font-mono text-white'>
											{formatDisplayAmount(selectedTx.feeBtc, 'sats', {hide: privacyBlur})}
										</span>
									</div>
								)}
								<div className='px-4 py-2.5 flex items-center justify-between gap-2'>
									<span className='text-white/55'>RBF Replaceable</span>
									<span className='text-white/80'>{selectedTx.replaceable ? 'Yes (BIP125)' : 'No'}</span>
								</div>
								{selectedTx.address && (
									<div className='px-4 py-2.5 flex items-center justify-between gap-2'>
										<span className='text-white/55 shrink-0'>Address</span>
										<div className='flex items-center gap-1.5 min-w-0'>
											<span className='font-mono text-[12px] text-white/85 truncate'>{selectedTx.address}</span>
											<Button
												type='button'
												size='sm'
												variant='ghost'
												className='h-6 w-6 p-0 text-white/60 hover:text-white'
												onClick={() => handleCopy(selectedTx.address, 'Address')}
											>
												{copiedId === selectedTx.address ? (
													<Check className='w-3.5 h-3.5 text-[#3DD68C]' />
												) : (
													<Copy className='w-3.5 h-3.5' />
												)}
											</Button>
										</div>
									</div>
								)}
								<div className='px-4 py-2.5 flex items-center justify-between gap-2'>
									<span className='text-white/55 shrink-0'>TxID</span>
									<div className='flex items-center gap-1.5 min-w-0'>
										<span className='font-mono text-[12px] text-white/85 truncate'>{selectedTx.txid}</span>
										<Button
											type='button'
											size='sm'
											variant='ghost'
											className='h-6 w-6 p-0 text-white/60 hover:text-white'
											onClick={() => handleCopy(selectedTx.txid, 'TxID')}
										>
											{copiedId === selectedTx.txid ? (
												<Check className='w-3.5 h-3.5 text-[#3DD68C]' />
											) : (
												<Copy className='w-3.5 h-3.5' />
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
