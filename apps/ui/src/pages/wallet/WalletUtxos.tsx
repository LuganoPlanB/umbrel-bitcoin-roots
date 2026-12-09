import {AlertTriangle, Lock, Send, Unlock} from 'lucide-react'
import {toast} from 'sonner'

import {Button} from '@/components/ui/button'
import {Checkbox} from '@/components/ui/checkbox'

import {useSetUtxoLock, useWalletUtxos} from '@/hooks/useWallet'
import {formatDisplayAmount, truncateMiddle} from '@/lib/wallet-import'

import type {WalletUtxo} from '#types'

export type SelectedOutpoint = {txid: string; vout: number}

export function outpointKey(o: {txid: string; vout: number}): string {
	return `${o.txid}:${o.vout}`
}

export function WalletUtxos({
	walletName,
	unit,
	privacyBlur,
	selectedKeys,
	onToggleSelect,
	onSpendSelected,
}: {
	walletName: string
	unit: 'btc' | 'sats'
	privacyBlur: boolean
	selectedKeys: Set<string>
	onToggleSelect: (utxo: WalletUtxo) => void
	onSpendSelected: () => void
}) {
	const {data: utxos = [], isLoading} = useWalletUtxos(walletName)
	const setUtxoLock = useSetUtxoLock(walletName)

	const selectedUtxos = utxos.filter((u) => !u.locked && selectedKeys.has(outpointKey(u)))
	const selectedTotalBtc = selectedUtxos.reduce((sum, u) => sum + u.amountBtc, 0)

	const handleToggleLock = (utxo: WalletUtxo) => {
		setUtxoLock.mutate(
			{txid: utxo.txid, vout: utxo.vout, locked: !utxo.locked},
			{
				onSuccess: () =>
					toast.success(utxo.locked ? 'UTXO unlocked (spendable)' : 'UTXO frozen (excluded from spends)'),
				onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to update UTXO lock'),
			},
		)
	}

	if (isLoading) {
		return (
			<div className='flex flex-col gap-2 py-4'>
				{['u-1', 'u-2', 'u-3'].map((k) => (
					<div key={k} className='h-14 rounded-2xl bg-white/5 animate-pulse' />
				))}
			</div>
		)
	}

	if (utxos.length === 0) {
		return (
			<div className='py-10 text-center'>
				<p className='text-[14px] text-white/70 font-medium'>No unspent outputs (UTXOs)</p>
				<p className='text-[12px] text-white/45 mt-1'>Unspent coins will appear here once funds arrive.</p>
			</div>
		)
	}

	return (
		<div className='flex flex-col gap-3'>
			{/* Selection summary bar */}
			<div className='rounded-2xl bg-[#191616]/80 border border-white/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2'>
				<div className='text-[12px] text-white/65'>
					{selectedUtxos.length > 0 ? (
						<>
							<span className='text-white font-medium'>{selectedUtxos.length} selected</span> · Total{' '}
							<span className='font-mono text-[#FF9F2D]'>
								{formatDisplayAmount(selectedTotalBtc, unit, {hide: privacyBlur})}
							</span>
						</>
					) : (
						<span>Select specific coins for Coin Control, or freeze UTXOs to protect them from spending.</span>
					)}
				</div>
				{selectedUtxos.length > 0 && (
					<Button
						type='button'
						size='sm'
						onClick={onSpendSelected}
						className='h-8 bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl text-[12px]'
					>
						<Send className='w-3.5 h-3.5 mr-1.5' />
						Build PSBT ({selectedUtxos.length})
					</Button>
				)}
			</div>

			{/* UTXO rows */}
			<div className='divide-y divide-white/6'>
				{utxos.map((utxo) => {
					const key = outpointKey(utxo)
					const checked = !utxo.locked && selectedKeys.has(key)

					return (
						<div
							key={key}
							className={`py-3 px-2 -mx-2 rounded-xl flex items-center justify-between gap-3 transition-colors ${
								utxo.locked ? 'opacity-55' : 'hover:bg-white/[0.03]'
							}`}
						>
							<div className='flex items-center gap-3 min-w-0'>
								<Checkbox
									checked={checked}
									disabled={utxo.locked}
									onCheckedChange={() => onToggleSelect(utxo)}
									aria-label={`Select UTXO ${utxo.txid}:${utxo.vout}`}
								/>
								<div className='min-w-0'>
									<div className='flex items-center gap-2 flex-wrap'>
										<span className='font-mono text-[13px] font-medium text-white'>
											{formatDisplayAmount(utxo.amountBtc, unit, {hide: privacyBlur})}
										</span>
										{utxo.label && (
											<span className='rounded-md bg-white/8 px-1.5 py-0.5 text-[11px] text-white/80'>
												{utxo.label}
											</span>
										)}
										{utxo.locked && (
											<span className='rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/75'>Frozen</span>
										)}
										{utxo.reused && (
											<span
												className='inline-flex items-center gap-1 rounded-full bg-[#F7931A]/15 text-[#FF9F2D] px-2 py-0.5 text-[10px]'
												title='Multiple UTXOs share this address. Spending them separately can link ownership.'
											>
												<AlertTriangle className='w-3 h-3' />
												Reused address
											</span>
										)}
									</div>
									<div className='text-[11px] text-white/45 font-mono mt-0.5 truncate'>
										{utxo.address ? truncateMiddle(utxo.address, 10, 6) : truncateMiddle(utxo.txid, 10, 6)}:{utxo.vout}{' '}
										· {utxo.confirmations > 0 ? `${utxo.confirmations.toLocaleString()} confs` : 'Unconfirmed'}
									</div>
								</div>
							</div>

							<Button
								type='button'
								size='sm'
								variant='ghost'
								disabled={setUtxoLock.isPending}
								onClick={() => handleToggleLock(utxo)}
								title={utxo.locked ? 'Unfreeze UTXO' : 'Freeze UTXO (prevent spending)'}
								className='h-8 w-8 p-0 text-white/60 hover:text-white hover:bg-white/10 shrink-0'
							>
								{utxo.locked ? <Lock className='w-4 h-4 text-[#FF9F2D]' /> : <Unlock className='w-4 h-4' />}
							</Button>
						</div>
					)
				})}
			</div>
		</div>
	)
}
