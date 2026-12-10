import {AlertTriangle, Layers, Lock, Unlock} from 'lucide-react'
import {toast} from 'sonner'

import {Button} from '@/components/ui/button'
import {Checkbox} from '@/components/ui/checkbox'

import {useSetUtxoLock, useWalletUtxos} from '@/hooks/useWallet'
import {formatDisplayAmount, truncateMiddle} from '@/lib/wallet-import'
import {WALLET_BTN_ICON, WALLET_BTN_PRIMARY, WALLET_INSET, WALLET_PANEL} from './styles'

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
			<div className='flex flex-col gap-2 py-2'>
				{['u-1', 'u-2', 'u-3'].map((k) => (
					<div key={k} className='h-14 rounded-xl bg-white/[0.04] animate-pulse' />
				))}
			</div>
		)
	}

	if (utxos.length === 0) {
		return (
			<div className={`${WALLET_PANEL} py-12 px-6 text-center`}>
				<p className='font-outfit text-[16px] font-[500] text-white/85'>No unspent outputs (UTXOs)</p>
				<p className='text-[13px] text-white/45 mt-1'>Unspent coins will appear here once funds arrive.</p>
			</div>
		)
	}

	return (
		<div className='flex flex-col gap-3'>
			{/* Selection summary bar */}
			<div className={`${WALLET_INSET} px-4 py-3 flex flex-wrap items-center justify-between gap-2`}>
				<div className='text-[12px] text-white/60'>
					{selectedUtxos.length > 0 ? (
						<>
							<span className='text-white font-[500]'>{selectedUtxos.length} selected</span> · Total{' '}
							<span className='font-mono text-[#FF9F2D]'>
								{formatDisplayAmount(selectedTotalBtc, unit, {hide: privacyBlur})}
							</span>
						</>
					) : (
						<span>Select specific coins for Coin Control, or freeze UTXOs to exclude them from transactions.</span>
					)}
				</div>
				{selectedUtxos.length > 0 && (
					<Button type='button' onClick={onSpendSelected} className={`${WALLET_BTN_PRIMARY} h-8 px-3.5 text-[12px]`}>
						<Layers className='size-3.5' />
						Build PSBT ({selectedUtxos.length})
					</Button>
				)}
			</div>

			{/* UTXO rows */}
			<div className={`${WALLET_PANEL} overflow-hidden divide-y divide-white/[0.06]`}>
				{utxos.map((utxo) => {
					const key = outpointKey(utxo)
					const checked = !utxo.locked && selectedKeys.has(key)

					return (
						<div
							key={key}
							className={`px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
								utxo.locked ? 'opacity-50' : 'hover:bg-white/[0.03]'
							}`}
						>
							<div className='flex items-center gap-3 min-w-0'>
								<Checkbox
									checked={checked}
									disabled={utxo.locked}
									onCheckedChange={() => onToggleSelect(utxo)}
									aria-label={`Select UTXO ${utxo.txid}:${utxo.vout}`}
									className='border-white/25 dark:bg-[#191616] data-[state=checked]:bg-[#F7931A] data-[state=checked]:border-[#F7931A] data-[state=checked]:text-[#171717]'
								/>
								<div className='min-w-0'>
									<div className='flex items-center gap-2 flex-wrap'>
										<span className='font-mono tabular-nums text-[13px] font-[500] text-white'>
											{formatDisplayAmount(utxo.amountBtc, unit, {hide: privacyBlur})}
										</span>
										{utxo.label && (
											<span className='rounded-md bg-white/[0.07] px-1.5 py-0.5 text-[11px] text-white/80'>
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
												<AlertTriangle className='size-3' />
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
								disabled={setUtxoLock.isPending}
								onClick={() => handleToggleLock(utxo)}
								title={utxo.locked ? 'Unfreeze UTXO' : 'Freeze UTXO (exclude from spending)'}
								className={WALLET_BTN_ICON}
							>
								{utxo.locked ? <Lock className='size-3.5 text-[#FF9F2D]' /> : <Unlock className='size-3.5' />}
							</Button>
						</div>
					)
				})}
			</div>
		</div>
	)
}
