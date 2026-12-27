import {AlertTriangle, Layers, Lock, Unlock} from 'lucide-react'
import {toast} from 'sonner'

import {Button} from '@/components/ui/button'
import {Checkbox} from '@/components/ui/checkbox'

import {useSetUtxoLock, useWalletUtxos} from '@/hooks/useWallet'
import {formatDisplayAmount, truncateMiddle} from '@/lib/wallet-import'
import {WALLET_BTN_ICON, WALLET_BTN_PRIMARY} from './styles'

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
			<div className='flex flex-col divide-y divide-white/[0.06]'>
				{['u-1', 'u-2', 'u-3'].map((k) => (
					<div key={k} className='py-3.5 flex items-center justify-between gap-3'>
						<div className='h-8 w-52 rounded-lg bg-white/[0.04] animate-pulse' />
						<div className='h-8 w-8 shrink-0 aspect-square rounded-full bg-white/[0.04] animate-pulse' />
					</div>
				))}
			</div>
		)
	}

	if (utxos.length === 0) {
		return (
			<div className='py-12 px-4 text-center'>
				<p className='font-outfit text-[16px] font-[400] text-white/85'>No unspent outputs (UTXOs)</p>
				<p className='text-[13px] text-white/45 mt-1'>Unspent coins will appear here once funds arrive.</p>
			</div>
		)
	}

	return (
		<div className='flex flex-col gap-2'>
			{/* Clean hairline toolbar directly on the workspace canvas */}
			<div className='pb-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 min-h-[40px]'>
				<div className='text-[12px] text-white/55'>
					{selectedUtxos.length > 0 ? (
						<>
							<span className='text-white font-[500]'>{selectedUtxos.length} selected</span>
							<span className='text-white/25 mx-1.5'>·</span>
							<span>Total </span>
							<span className='font-mono tabular-nums text-[#FF9F2D]'>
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

			{/* UTXO rows directly on the card canvas */}
			<div className='divide-y divide-white/[0.06] -mx-2'>
				{utxos.map((utxo) => {
					const key = outpointKey(utxo)
					const checked = !utxo.locked && selectedKeys.has(key)

					return (
						<div
							key={key}
							className={`px-2.5 py-3 rounded-lg flex items-center justify-between gap-3 transition-colors ${
								utxo.locked ? 'opacity-50' : 'hover:bg-white/[0.03]'
							}`}
						>
							<div className='flex items-center gap-3 min-w-0'>
								<Checkbox
									checked={checked}
									disabled={utxo.locked}
									onCheckedChange={() => onToggleSelect(utxo)}
									aria-label={`Select UTXO ${utxo.txid}:${utxo.vout}`}
									className='border-white/25 dark:bg-[#1A1616] data-[state=checked]:bg-[#F7931A] dark:data-[state=checked]:bg-[#F7931A] data-[state=checked]:border-[#F7931A] data-[state=checked]:text-[#171717]'
								/>
								<div className='min-w-0'>
									<div className='flex items-center gap-2 flex-wrap'>
										<span className='font-mono tabular-nums text-[13px] font-[500] text-white'>
											{formatDisplayAmount(utxo.amountBtc, unit, {hide: privacyBlur})}
										</span>
										{utxo.label && (
											<span className='rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-white/75'>
												{utxo.label}
											</span>
										)}
										{utxo.locked && (
											<span className='rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/70'>Frozen</span>
										)}
										{utxo.reused && (
											<span
												className='inline-flex items-center gap-1 rounded-full bg-[#F7931A]/12 text-[#FF9F2D] px-2 py-0.5 text-[10px]'
												title='Multiple UTXOs share this address. Spending them separately can link ownership.'
											>
												<AlertTriangle className='size-3' />
												Reused address
											</span>
										)}
									</div>
									<div className='text-[11px] text-white/45 font-mono tabular-nums mt-0.5 truncate'>
										{utxo.address ? truncateMiddle(utxo.address, 10, 6) : truncateMiddle(utxo.txid, 10, 6)}:{utxo.vout}{' '}
										· {utxo.confirmations > 0 ? `${utxo.confirmations.toLocaleString()} confs` : 'Unconfirmed'}
									</div>
								</div>
							</div>

							<Button
								type='button'
								disabled={setUtxoLock.isPending}
								onClick={() => handleToggleLock(utxo)}
								aria-label={utxo.locked ? 'Unfreeze UTXO' : 'Freeze UTXO'}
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
