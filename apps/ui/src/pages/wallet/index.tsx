import {useEffect, useMemo, useState} from 'react'
import {Clock, Eye, EyeOff, Layers, LogOut, Plus, QrCode, RefreshCw, X as XIcon} from 'lucide-react'
import {toast} from 'sonner'

import {Card, CardContent} from '@/components/ui/card'
import {Tabs, TabsContent, TabsList, TabsTrigger} from '@/components/ui/tabs'
import {Button} from '@/components/ui/button'
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from '@/components/ui/select'
import {Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle} from '@/components/ui/dialog'
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import {GradientBorderFromTop, GradientBorderTopBottom} from '@/components/shared/GradientBorders'
import HorizontalFadeScroll from '@/components/shared/HorizontalFadeScroll'

import {useRescanWallet, useUnloadWallet, useWalletList, useWalletPreferences} from '@/hooks/useWallet'
import {formatBtc, formatSats} from '@/lib/wallet-import'
import {
	WALLET_BTN_ICON,
	WALLET_BTN_PRIMARY,
	WALLET_BTN_SECONDARY,
	WALLET_CARD,
	WALLET_DIALOG,
	WALLET_DIALOG_CLOSE,
	WALLET_SELECT_CONTENT,
	WALLET_SELECT_TRIGGER,
	WALLET_TAB_TRIGGER,
} from './styles'
import {WalletOnboarding} from './WalletOnboarding'
import {WalletActivity} from './WalletActivity'
import {WalletReceive} from './WalletReceive'
import {WalletUtxos, outpointKey} from './WalletUtxos'
import {WalletPsbtBuilder} from './WalletPsbtBuilder'
import {WalletTools} from './WalletTools'

import type {WalletUtxo} from '#types'

type WalletTab = 'activity' | 'receive' | 'utxos' | 'psbt' | 'tools'

const SCRIPT_LABELS: Record<string, string> = {
	taproot: 'Taproot',
	segwit: 'Native SegWit',
	'nested-segwit': 'Nested SegWit',
	multisig: 'Multisig',
	descriptor: 'Descriptor',
}

function splitBalance(btc: number, unit: 'btc' | 'sats', hide: boolean): {num: string; suffix: string} {
	if (hide) return {num: '••••••••', suffix: unit === 'sats' ? 'sats' : 'BTC'}
	if (unit === 'sats') {
		return {num: Math.round(btc * 100_000_000).toLocaleString(), suffix: 'sats'}
	}
	return {num: btc.toFixed(8), suffix: 'BTC'}
}

export default function WalletPage() {
	const {data, isLoading, isError, error} = useWalletList()
	const {privacyBlur, unit, selectedWallet, togglePrivacy, toggleUnit, setSelectedWallet} = useWalletPreferences()

	const [activeTab, setActiveTab] = useState<WalletTab>('activity')
	const [showStandaloneTools, setShowStandaloneTools] = useState(false)
	const [importModalOpen, setImportModalOpen] = useState(false)
	const [selectedUtxoKeys, setSelectedUtxoKeys] = useState<Set<string>>(() => new Set())

	const currentWallet = useMemo(() => {
		const list = data?.wallets ?? []
		if (list.length === 0) return null
		return list.find((w) => w.name === selectedWallet) ?? list[0]
	}, [data?.wallets, selectedWallet])
	const wallets = data?.wallets ?? []

	useEffect(() => {
		setSelectedUtxoKeys(new Set())
	}, [currentWallet?.name])

	const unloadWallet = useUnloadWallet()
	const rescanWallet = useRescanWallet(currentWallet?.name ?? null)

	const handleToggleUtxo = (utxo: WalletUtxo) => {
		const key = outpointKey(utxo)
		setSelectedUtxoKeys((prev) => {
			const next = new Set(prev)
			if (next.has(key)) next.delete(key)
			else next.add(key)
			return next
		})
	}

	if (isLoading) {
		return (
			<div className='flex flex-col gap-5 pb-24'>
				<div className='h-40 rounded-3xl bg-[#241F1F]/80 animate-pulse' />
				<div className='h-72 rounded-3xl bg-[#241F1F]/80 animate-pulse' />
			</div>
		)
	}

	if (isError) {
		return (
			<Card className={WALLET_CARD}>
				<GradientBorderTopBottom depth='7%' />
				<CardContent className='p-6 text-center'>
					<p className='font-outfit text-[17px] font-[500] text-white'>Bitcoin Roots node is starting</p>
					<p className='text-[13px] text-white/55 mt-1'>
						{error instanceof Error ? error.message : 'Waiting for bitcoind RPC connection.'}
					</p>
				</CardContent>
			</Card>
		)
	}

	if (!currentWallet) {
		if (showStandaloneTools) {
			return (
				<div className='pb-24'>
					<Card className={WALLET_CARD}>
						<GradientBorderTopBottom depth='7%' />
						<CardContent className='p-5 sm:p-6 flex flex-col gap-5'>
							<div className='flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]'>
								<div>
									<h2 className='font-outfit text-[20px] font-[400] text-white'>Bitcoin Roots Tools</h2>
									<p className='text-[13px] text-white/55 mt-0.5'>
										Verify BIP322 signatures and inspect or broadcast transactions without loading a wallet.
									</p>
								</div>
								<Button type='button' onClick={() => setShowStandaloneTools(false)} className={WALLET_BTN_PRIMARY}>
									<Plus className='size-4' />
									Add Wallet
								</Button>
							</div>
							<WalletTools />
						</CardContent>
					</Card>
				</div>
			)
		}

		return (
			<div className='pb-24'>
				<WalletOnboarding
					pruned={data?.pruned ?? false}
					pruneHeight={data?.pruneHeight ?? 0}
					tipHeight={data?.tipHeight ?? 0}
					unloadedWallets={data?.unloadedWallets ?? []}
					onOpenTools={() => setShowStandaloneTools(true)}
				/>
			</div>
		)
	}

	const scanProgress = currentWallet.scanning !== false ? Math.round(currentWallet.scanning.progress * 1000) / 10 : null
	const {num: balanceNum, suffix: balanceSuffix} = splitBalance(currentWallet.balanceBtc, unit, privacyBlur)
	const secondaryBalance =
		unit === 'btc'
			? formatSats(currentWallet.balanceBtc, {hide: privacyBlur})
			: formatBtc(currentWallet.balanceBtc, {hide: privacyBlur})

	return (
		<div className='flex flex-col gap-5 pb-24'>
			<Card className={WALLET_CARD}>
				<GradientBorderFromTop />
				<CardContent className='relative px-4 py-4 sm:px-6 sm:pt-5 sm:pb-6 flex flex-col gap-3 sm:gap-5'>
					<div className='flex flex-wrap items-center justify-between gap-3 pb-3 sm:pb-4 border-b border-white/[0.07]'>
						<div className='flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 max-w-full'>
							{wallets.length > 1 ? (
								<Select value={currentWallet.name} onValueChange={setSelectedWallet}>
									<SelectTrigger
										className={`${WALLET_SELECT_TRIGGER} h-8 data-[size=default]:h-8 rounded-full min-w-[152px] max-w-full px-3.5 text-[13px] font-[500]`}
									>
										<SelectValue />
									</SelectTrigger>
									<SelectContent className={WALLET_SELECT_CONTENT}>
										{wallets.map((w) => (
											<SelectItem
												key={w.name}
												value={w.name}
												className='rounded-lg focus:bg-white/8 focus:text-white cursor-pointer'
											>
												{w.name}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							) : (
								<h1 className='font-outfit text-[20px] font-[400] text-white truncate'>{currentWallet.name}</h1>
							)}

							<div className='inline-flex items-center gap-2 text-xs sm:text-[13px] text-white/60'>
								<span>Watch-only</span>
								<span aria-hidden>·</span>
								<span>{SCRIPT_LABELS[currentWallet.scriptType] ?? 'Descriptor'}</span>
							</div>
						</div>

						<div className='flex w-full sm:w-auto items-center gap-2 [&_button]:h-[34px] sm:[&_button]:h-8 [&_button[aria-label]]:w-[34px] sm:[&_button[aria-label]]:w-8'>
							<Button
								type='button'
								onClick={() => setImportModalOpen(true)}
								className={`${WALLET_BTN_SECONDARY} mr-auto sm:mr-0 px-3 text-xs`}
							>
								<Plus className='size-3.5' />
								Import
							</Button>

							<Button
								type='button'
								onClick={togglePrivacy}
								aria-label={privacyBlur ? 'Show balances' : 'Hide balances'}
								title={privacyBlur ? 'Show balances' : 'Hide balances (Privacy mode)'}
								className={WALLET_BTN_ICON}
							>
								{privacyBlur ? <EyeOff className='size-3.5 text-[#FF9F2D]' /> : <Eye className='size-3.5' />}
							</Button>

							<Button
								type='button'
								disabled={rescanWallet.isPending || scanProgress !== null}
								onClick={() =>
									rescanWallet.mutate(data?.pruned ? data.pruneHeight : 0, {
										onSuccess: (r) =>
											toast.info(`Rescanning from block ${r.startHeight.toLocaleString()}`, {
												description: 'Progress updates live on this card.',
											}),
										onError: (err) => toast.error(err instanceof Error ? err.message : 'Rescan failed'),
									})
								}
								aria-label='Rescan blockchain history'
								title='Rescan blockchain history'
								className={WALLET_BTN_ICON}
							>
								<RefreshCw className={`size-3.5 ${scanProgress !== null ? 'animate-spin text-[#FF9F2D]' : ''}`} />
							</Button>

							<AlertDialog>
								<AlertDialogTrigger asChild>
									<Button
										type='button'
										aria-label='Unload watch-only wallet'
										title='Unload watch-only wallet'
										className={`${WALLET_BTN_ICON} hover:text-[#E15364]`}
									>
										<LogOut className='size-3.5' />
									</Button>
								</AlertDialogTrigger>
								<AlertDialogContent className={WALLET_DIALOG}>
									<GradientBorderFromTop />
									<AlertDialogHeader>
										<AlertDialogTitle className='font-outfit text-[20px] font-[400] text-white text-left'>
											Unload &quot;{currentWallet.name}&quot;?
										</AlertDialogTitle>
										<AlertDialogDescription className='text-white/60 text-[13px] text-left leading-relaxed'>
											Closes this watch-only wallet in Bitcoin Roots without deleting its files on disk. You can reload
											it anytime from the Wallet onboarding screen.
										</AlertDialogDescription>
									</AlertDialogHeader>
									<AlertDialogFooter className='gap-2'>
										<AlertDialogCancel className={WALLET_BTN_SECONDARY}>Cancel</AlertDialogCancel>
										<AlertDialogAction
											onClick={() =>
												unloadWallet.mutate(currentWallet.name, {
													onSuccess: () => toast.success(`Unloaded "${currentWallet.name}"`),
													onError: (err) => toast.error(err instanceof Error ? err.message : 'Unload failed'),
												})
											}
											className='cursor-pointer rounded-full h-9 px-4 bg-[#E15364] hover:bg-[#E15364]/90 text-white font-[500] text-[13px] border-none'
										>
											Unload Wallet
										</AlertDialogAction>
									</AlertDialogFooter>
								</AlertDialogContent>
							</AlertDialog>
						</div>
					</div>

					<div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
						<button
							type='button'
							onClick={toggleUnit}
							title='Click to switch between BTC and sats'
							className='min-w-0 cursor-pointer text-left tabular-nums'
						>
							<div className='font-outfit text-[14px] font-[400] text-white/60 mb-1.5'>Confirmed balance</div>
							<div className='flex flex-wrap items-baseline gap-x-2 leading-none'>
								<span className='font-outfit text-[28px] sm:text-[32px] font-[500] bg-text-gradient bg-clip-text text-transparent [overflow-wrap:anywhere]'>
									{balanceNum}
								</span>
								<span className='font-outfit text-[14px] font-[300] text-white/60'>{balanceSuffix}</span>
							</div>
							<div className='mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/60'>
								<span>{secondaryBalance}</span>
								<span aria-hidden className='text-white/30'>
									·
								</span>
								<span>
									{currentWallet.utxoCount} {currentWallet.utxoCount === 1 ? 'UTXO' : 'UTXOs'}
								</span>
								<span aria-hidden className='text-white/30'>
									·
								</span>
								<span>
									{currentWallet.txCount} {currentWallet.txCount === 1 ? 'tx' : 'txs'}
								</span>
							</div>
							{currentWallet.unconfirmedBalanceBtc !== 0 && (
								<span className='mt-1.5 flex items-center gap-1.5 text-xs text-white/75'>
									<Clock aria-hidden className='size-[13px] shrink-0 text-[#FF9F2D]' />
									Pending {splitBalance(currentWallet.unconfirmedBalanceBtc, unit, privacyBlur).num} {balanceSuffix}
								</span>
							)}
						</button>

						<div className='flex items-center gap-2 sm:gap-2.5'>
							<Button
								type='button'
								onClick={() => setActiveTab('receive')}
								className={`${WALLET_BTN_SECONDARY} flex-1 sm:flex-none h-10 sm:h-9 has-[>svg]:px-2 sm:has-[>svg]:px-4`}
							>
								<QrCode className='size-4' />
								Receive
							</Button>
							<Button
								type='button'
								onClick={() => setActiveTab('psbt')}
								className={`${WALLET_BTN_PRIMARY} flex-1 sm:flex-none h-10 sm:h-9 has-[>svg]:px-2 sm:has-[>svg]:px-4 shadow-none`}
							>
								<Layers className='size-4' />
								Build PSBT
							</Button>
						</div>
					</div>

					{/* Live Rescan Progress */}
					{scanProgress !== null && (
						<div className='pt-3.5 border-t border-white/[0.06] flex flex-col gap-2'>
							<div className='flex items-center justify-between text-[12px]'>
								<span className='text-[#FF9F2D] font-[500] tabular-nums'>
									Rescanning blockchain · {scanProgress.toFixed(1)}%
								</span>
								<span className='text-white/45'>Balances update automatically</span>
							</div>
							<div className='h-1.5 w-full rounded-full bg-white/10 overflow-hidden'>
								<div
									className='h-full rounded-full bg-[#F7931A] transition-all duration-500'
									style={{width: `${Math.min(100, Math.max(2, scanProgress))}%`}}
								/>
							</div>
						</div>
					)}
				</CardContent>
			</Card>

			<Card className={WALLET_CARD}>
				<GradientBorderFromTop />
				<CardContent
					className={activeTab === 'activity' ? 'px-3.5 pt-3 pb-1.5 sm:px-6 sm:pt-4 sm:pb-2' : 'px-3.5 py-5 sm:p-6'}
				>
					<Tabs
						value={activeTab}
						onValueChange={(v) => setActiveTab(v as WalletTab)}
						className={activeTab === 'activity' ? 'gap-1' : 'gap-5'}
					>
						<div className='relative w-full after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[1.5px] after:bg-white/15'>
							<HorizontalFadeScroll>
								<TabsList className='relative flex bg-transparent dark:bg-transparent rounded-none h-auto p-0 gap-1 sm:gap-4 z-10 w-max min-w-full justify-between sm:justify-start'>
									<TabsTrigger value='activity' className={WALLET_TAB_TRIGGER}>
										Activity
									</TabsTrigger>
									<TabsTrigger value='receive' className={WALLET_TAB_TRIGGER}>
										Receive
									</TabsTrigger>
									<TabsTrigger value='utxos' className={WALLET_TAB_TRIGGER}>
										UTXOs{' '}
										<span className='rounded-md px-1 text-[10px] sm:text-[11px] bg-white/5'>
											{currentWallet.utxoCount}
										</span>
									</TabsTrigger>
									<TabsTrigger value='psbt' className={WALLET_TAB_TRIGGER}>
										PSBT<span className='hidden sm:inline'>Builder</span>
									</TabsTrigger>
									<TabsTrigger value='tools' className={WALLET_TAB_TRIGGER}>
										Tools
									</TabsTrigger>
								</TabsList>
							</HorizontalFadeScroll>
						</div>

						<TabsContent value='activity' className='mt-0'>
							<WalletActivity walletName={currentWallet.name} unit={unit} privacyBlur={privacyBlur} />
						</TabsContent>

						<TabsContent value='receive' className='mt-0'>
							<WalletReceive walletName={currentWallet.name} unit={unit} privacyBlur={privacyBlur} />
						</TabsContent>

						<TabsContent value='utxos' className='mt-0'>
							<WalletUtxos
								walletName={currentWallet.name}
								unit={unit}
								privacyBlur={privacyBlur}
								selectedKeys={selectedUtxoKeys}
								onToggleSelect={handleToggleUtxo}
								onSpendSelected={() => setActiveTab('psbt')}
							/>
						</TabsContent>

						<TabsContent value='psbt' className='mt-0'>
							<WalletPsbtBuilder
								walletName={currentWallet.name}
								unit={unit}
								privacyBlur={privacyBlur}
								selectedKeys={selectedUtxoKeys}
								onClearSelection={() => setSelectedUtxoKeys(new Set())}
								onBroadcastSuccess={() => setActiveTab('activity')}
							/>
						</TabsContent>

						<TabsContent value='tools' className='mt-0'>
							<WalletTools />
						</TabsContent>
					</Tabs>
				</CardContent>
			</Card>

			{/* Import Additional Watch-Only Wallet Dialog */}
			<Dialog open={importModalOpen} onOpenChange={setImportModalOpen}>
				<DialogContent showCloseButton={false} className={`${WALLET_DIALOG} sm:max-w-2xl max-h-[88vh] p-6`}>
					<GradientBorderFromTop />
					<DialogClose asChild>
						<button type='button' aria-label='Close' className={WALLET_DIALOG_CLOSE}>
							<XIcon className='w-3 h-3 text-white/70' />
						</button>
					</DialogClose>
					<DialogHeader className='sr-only'>
						<DialogTitle>Import Watch-Only Wallet</DialogTitle>
					</DialogHeader>
					<div className='overflow-y-auto min-w-0 pr-0.5'>
						<WalletOnboarding
							isModal
							pruned={data?.pruned ?? false}
							pruneHeight={data?.pruneHeight ?? 0}
							tipHeight={data?.tipHeight ?? 0}
							unloadedWallets={data?.unloadedWallets ?? []}
							onCancel={() => setImportModalOpen(false)}
						/>
					</div>
				</DialogContent>
			</Dialog>
		</div>
	)
}
