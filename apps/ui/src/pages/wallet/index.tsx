import {useEffect, useMemo, useState} from 'react'
import {Eye, EyeOff, Layers, LogOut, Plus, QrCode, RefreshCw, ShieldCheck} from 'lucide-react'
import {toast} from 'sonner'

import {Card, CardContent} from '@/components/ui/card'
import {Tabs, TabsContent, TabsList, TabsTrigger} from '@/components/ui/tabs'
import {Button} from '@/components/ui/button'
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from '@/components/ui/select'
import {Dialog, DialogContent, DialogHeader, DialogTitle} from '@/components/ui/dialog'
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
import {GradientBorderTopBottom} from '@/components/shared/GradientBorders'
import HorizontalFadeScroll from '@/components/shared/HorizontalFadeScroll'

import {useRescanWallet, useUnloadWallet, useWalletList, useWalletPreferences} from '@/hooks/useWallet'
import {formatBtc, formatDisplayAmount, formatSats} from '@/lib/wallet-import'
import {WalletOnboarding} from './WalletOnboarding'
import {WalletActivity} from './WalletActivity'
import {WalletReceive} from './WalletReceive'
import {WalletUtxos, outpointKey} from './WalletUtxos'
import {WalletPsbtBuilder} from './WalletPsbtBuilder'
import {WalletTools} from './WalletTools'

import type {WalletUtxo} from '#types'

type WalletTab = 'activity' | 'receive' | 'utxos' | 'psbt' | 'tools'

const SCRIPT_LABELS: Record<string, string> = {
	taproot: 'Taproot (bc1p)',
	segwit: 'Native SegWit (bc1q)',
	'nested-segwit': 'Nested SegWit',
	multisig: 'Multisig',
	descriptor: 'Descriptor',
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

	// Clear UTXO selection whenever user switches to another watch-only wallet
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
			<div className='flex flex-col gap-5'>
				<div className='h-44 rounded-3xl bg-white/5 animate-pulse' />
				<div className='h-80 rounded-3xl bg-white/5 animate-pulse' />
			</div>
		)
	}

	if (isError) {
		return (
			<Card className='bg-card-gradient backdrop-blur-2xl border-none rounded-3xl'>
				<GradientBorderTopBottom depth='7%' />
				<CardContent className='p-6 text-center'>
					<p className='text-[15px] text-white font-medium'>Bitcoin Roots node is not ready yet</p>
					<p className='text-[13px] text-white/55 mt-1'>
						{error instanceof Error ? error.message : 'Waiting for bitcoind RPC connection.'}
					</p>
				</CardContent>
			</Card>
		)
	}

	// No watch-only wallets loaded yet -> show onboarding (with optional toggle to wallet-free BIP322/PSBT Tools)
	if (!currentWallet) {
		if (showStandaloneTools) {
			return (
				<Card className='bg-card-gradient backdrop-blur-2xl border-none rounded-3xl'>
					<GradientBorderTopBottom depth='7%' />
					<CardContent className='p-5 md:p-6 flex flex-col gap-4'>
						<div className='flex items-center justify-between gap-3'>
							<div>
								<h2 className='font-outfit text-[20px] font-[500] text-white'>Bitcoin Roots Tools</h2>
								<p className='text-[12px] text-white/55'>
									Verify BIP322 proofs and inspect/broadcast transactions without loading a wallet.
								</p>
							</div>
							<Button
								type='button'
								size='sm'
								onClick={() => setShowStandaloneTools(false)}
								className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl text-[12px]'
							>
								<Plus className='w-3.5 h-3.5 mr-1' />
								Add Wallet
							</Button>
						</div>
						<WalletTools />
					</CardContent>
				</Card>
			)
		}

		return (
			<WalletOnboarding
				pruned={data?.pruned ?? false}
				pruneHeight={data?.pruneHeight ?? 0}
				tipHeight={data?.tipHeight ?? 0}
				unloadedWallets={data?.unloadedWallets ?? []}
				onOpenTools={() => setShowStandaloneTools(true)}
			/>
		)
	}

	const scanProgress = currentWallet.scanning !== false ? Math.round(currentWallet.scanning.progress * 1000) / 10 : null

	return (
		<div className='flex flex-col gap-5'>
			{/* Hero Watch-Only Balance Card */}
			<Card className='bg-card-gradient backdrop-blur-2xl border-none rounded-3xl'>
				<GradientBorderTopBottom depth='7%' />
				<CardContent className='p-5 md:p-6 flex flex-col gap-4'>
					{/* Top bar: wallet selector + watch-only badge + quick icons */}
					<div className='flex flex-wrap items-center justify-between gap-2.5'>
						<div className='flex flex-wrap items-center gap-2'>
							<Select value={currentWallet.name} onValueChange={setSelectedWallet}>
								<SelectTrigger className='w-auto min-w-[170px] h-9 rounded-full bg-[#191616] border-white/10 text-white text-[13px] px-3.5'>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{wallets.map((w) => (
										<SelectItem key={w.name} value={w.name}>
											{w.name} · {SCRIPT_LABELS[w.scriptType] ?? 'Descriptor'}
										</SelectItem>
									))}
								</SelectContent>
							</Select>

							<span className='inline-flex items-center gap-1.5 rounded-full bg-[#3DD68C]/10 border border-[#3DD68C]/25 px-2.5 py-1 text-[11px] font-medium text-[#3DD68C]'>
								<ShieldCheck className='w-3.5 h-3.5' />
								Watch-Only · No Keys on Node
							</span>
						</div>

						<div className='flex items-center gap-1.5'>
							<Button
								type='button'
								size='sm'
								variant='outline'
								onClick={() => setImportModalOpen(true)}
								className='h-8 rounded-full border-white/15 bg-white/5 hover:bg-white/10 text-white text-[12px] px-3'
							>
								<Plus className='w-3.5 h-3.5 mr-1' />
								Import
							</Button>

							<Button
								type='button'
								size='sm'
								variant='ghost'
								onClick={togglePrivacy}
								title={privacyBlur ? 'Show balances' : 'Hide balances (Privacy Blur)'}
								className='h-8 w-8 p-0 rounded-full text-white/60 hover:text-white hover:bg-white/10'
							>
								{privacyBlur ? <EyeOff className='w-4 h-4 text-[#FF9F2D]' /> : <Eye className='w-4 h-4' />}
							</Button>

							<Button
								type='button'
								size='sm'
								variant='ghost'
								disabled={rescanWallet.isPending || scanProgress !== null}
								onClick={() =>
									rescanWallet.mutate(data?.pruned ? data.pruneHeight : 0, {
										onSuccess: (r) =>
											toast.info(`Rescanning from block ${r.startHeight.toLocaleString()}`, {
												description: 'Progress will update live on the wallet card.',
											}),
										onError: (err) => toast.error(err instanceof Error ? err.message : 'Rescan failed'),
									})
								}
								title='Rescan blockchain for this watch-only wallet'
								className='h-8 w-8 p-0 rounded-full text-white/60 hover:text-white hover:bg-white/10'
							>
								<RefreshCw className={`w-3.5 h-3.5 ${scanProgress !== null ? 'animate-spin text-[#FF9F2D]' : ''}`} />
							</Button>

							<AlertDialog>
								<AlertDialogTrigger asChild>
									<Button
										type='button'
										size='sm'
										variant='ghost'
										title='Unload watch-only wallet'
										className='h-8 w-8 p-0 rounded-full text-white/55 hover:text-[#E15364] hover:bg-white/10'
									>
										<LogOut className='w-3.5 h-3.5' />
									</Button>
								</AlertDialogTrigger>
								<AlertDialogContent className='bg-[#201c1c] border-white/10 text-white rounded-3xl'>
									<AlertDialogHeader>
										<AlertDialogTitle className='font-outfit'>
											Unload &quot;{currentWallet.name}&quot;?
										</AlertDialogTitle>
										<AlertDialogDescription className='text-white/60 text-[13px]'>
											Unloading closes the wallet in bitcoind without deleting its files on disk. You can load it again
											anytime from the Wallet onboarding card.
										</AlertDialogDescription>
									</AlertDialogHeader>
									<AlertDialogFooter>
										<AlertDialogCancel className='bg-white/5 border-white/10 text-white hover:bg-white/10'>
											Cancel
										</AlertDialogCancel>
										<AlertDialogAction
											onClick={() =>
												unloadWallet.mutate(currentWallet.name, {
													onSuccess: () => toast.success(`Unloaded "${currentWallet.name}"`),
													onError: (err) => toast.error(err instanceof Error ? err.message : 'Unload failed'),
												})
											}
											className='bg-[#E15364] hover:bg-[#E15364]/90 text-white'
										>
											Unload Wallet
										</AlertDialogAction>
									</AlertDialogFooter>
								</AlertDialogContent>
							</AlertDialog>
						</div>
					</div>

					{/* Main Balance + Receive / Build PSBT CTAs */}
					<div className='flex flex-col sm:flex-row sm:items-end justify-between gap-4'>
						<button
							type='button'
							onClick={toggleUnit}
							title='Click to toggle BTC / sats'
							className='text-left group cursor-pointer'
						>
							<div className='font-outfit text-[32px] md:text-[38px] font-[500] leading-none bg-text-gradient bg-clip-text text-transparent'>
								{formatDisplayAmount(currentWallet.balanceBtc, unit, {hide: privacyBlur})}
							</div>
							<div className='text-[13px] text-white/55 mt-2 flex flex-wrap items-center gap-2'>
								<span className='font-mono'>
									{unit === 'btc'
										? formatSats(currentWallet.balanceBtc, {hide: privacyBlur})
										: formatBtc(currentWallet.balanceBtc, {hide: privacyBlur})}
								</span>
								<span>·</span>
								<span>{currentWallet.utxoCount} UTXOs</span>
								{currentWallet.unconfirmedBalanceBtc !== 0 && (
									<>
										<span>·</span>
										<span className='text-[#FF9F2D]'>
											Pending{' '}
											{formatDisplayAmount(currentWallet.unconfirmedBalanceBtc, unit, {
												signed: true,
												hide: privacyBlur,
											})}
										</span>
									</>
								)}
							</div>
						</button>

						<div className='flex items-center gap-2.5'>
							<Button
								type='button'
								variant='outline'
								onClick={() => setActiveTab('receive')}
								className='rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white h-10 px-4'
							>
								<QrCode className='w-4 h-4 mr-2' />
								Receive
							</Button>
							<Button
								type='button'
								onClick={() => setActiveTab('psbt')}
								className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl h-10 px-4'
							>
								<Layers className='w-4 h-4 mr-2' />
								Build PSBT
							</Button>
						</div>
					</div>

					{/* Live Rescan Progress Bar */}
					{scanProgress !== null && (
						<div className='rounded-xl bg-[#191616] border border-white/10 p-3 flex flex-col gap-1.5'>
							<div className='flex items-center justify-between text-[12px]'>
								<span className='text-[#FF9F2D] font-medium'>Rescanning blockchain · {scanProgress.toFixed(1)}%</span>
								<span className='text-white/45'>Balances &amp; UTXOs update automatically</span>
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

			{/* Unified Glass Workspace Card with Horizontal Sub-Tabs */}
			<Card className='bg-card-gradient backdrop-blur-2xl border-none rounded-3xl'>
				<GradientBorderTopBottom depth='7%' />
				<CardContent className='p-5 md:p-6'>
					<Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as WalletTab)}>
						<HorizontalFadeScroll>
							<TabsList className='bg-transparent border-b border-white/10 rounded-none w-full justify-start gap-2 h-auto p-0 pb-2 mb-5'>
								{[
									{id: 'activity' as const, label: 'Activity'},
									{id: 'receive' as const, label: 'Receive'},
									{id: 'utxos' as const, label: `UTXOs (${currentWallet.utxoCount})`},
									{id: 'psbt' as const, label: 'PSBT Builder'},
									{id: 'tools' as const, label: 'Tools'},
								].map((t) => (
									<TabsTrigger
										key={t.id}
										value={t.id}
										className='cursor-pointer rounded-full px-3.5 py-1.5 text-[13px] text-white/60 data-[state=active]:bg-[#F7931A]/15 data-[state=active]:text-[#FF9F2D] data-[state=active]:ring-1 data-[state=active]:ring-[#F7931A]/35 transition-colors'
									>
										{t.label}
									</TabsTrigger>
								))}
							</TabsList>
						</HorizontalFadeScroll>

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

			{/* Import Additional Watch-Only Wallet Modal */}
			<Dialog open={importModalOpen} onOpenChange={setImportModalOpen}>
				<DialogContent className='bg-[#201c1c] border-white/10 text-white rounded-3xl max-w-2xl max-h-[88vh] overflow-y-auto'>
					<DialogHeader className='sr-only'>
						<DialogTitle>Import Watch-Only Wallet</DialogTitle>
					</DialogHeader>
					<WalletOnboarding
						isModal
						pruned={data?.pruned ?? false}
						pruneHeight={data?.pruneHeight ?? 0}
						tipHeight={data?.tipHeight ?? 0}
						unloadedWallets={data?.unloadedWallets ?? []}
						onCancel={() => setImportModalOpen(false)}
					/>
				</DialogContent>
			</Dialog>
		</div>
	)
}
