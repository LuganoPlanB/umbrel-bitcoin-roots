import {useState} from 'react'
import {useNavigate} from 'react-router-dom'
import QrSvg from '@wojtekmaj/react-qr-svg'
import copy from 'copy-to-clipboard'
import {Check, Copy, TriangleAlert, LockKeyhole, Settings as SettingsIcon, Trash2, X as XIcon} from 'lucide-react'
import {motion, AnimatePresence} from 'framer-motion'
import {toast} from 'sonner'

import UmbrelLogo from '@/assets/umbrel-logo.svg?react'

import {Alert, AlertDescription} from '@/components/ui/alert'
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from '@/components/ui/dialog'
import {Tabs, TabsList, TabsTrigger, TabsContent} from '@/components/ui/tabs'
import {Button} from '@/components/ui/button'
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover'

import WalletIcon from '@/assets/wallet.svg?react'
import {GradientBorderFromTop} from '@/components/shared/GradientBorders'
import FadeScrollArea from '@/components/shared/FadeScrollArea'

import type {ConnectionDetails as ConnectionDetailsType, ElectrumStatus} from '#types'
import {useConnectionDetails} from '@/hooks/useConnectionDetails'
import {useElectrumStatus, usePurgeElectrumIndexes} from '@/hooks/useElectrumStatus'

function formatBytes(bytes: number): string {
	if (bytes <= 0) return '0 B'
	const units = ['B', 'KB', 'MB', 'GB', 'TB']
	const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
	const value = bytes / 1024 ** idx
	return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`
}

function formatEta(seconds: number | null | undefined): string {
	if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return 'Estimating…'
	if (seconds < 60) return '< 1m left'
	let totalMinutes = Math.ceil(seconds / 60)
	// Round into stable buckets so the estimate stays steady instead of jittering every poll
	if (totalMinutes >= 120) {
		totalMinutes = Math.round(totalMinutes / 15) * 15
	} else if (totalMinutes >= 30) {
		totalMinutes = Math.round(totalMinutes / 5) * 5
	}
	if (totalMinutes < 60) return `~${totalMinutes}m left`
	const hours = Math.floor(totalMinutes / 60)
	const minutes = totalMinutes % 60
	return minutes > 0 ? `~${hours}h ${minutes}m left` : `~${hours}h left`
}

export default function ConnectionDetails() {
	const navigate = useNavigate()
	const [dialogOpen, setDialogOpen] = useState(false)
	const {data} = useConnectionDetails()
	const {data: electrumStatus} = useElectrumStatus(dialogOpen)

	const [tab, setTab] = useState<'p2p' | 'rpc' | 'electrum'>('electrum')
	const [net, setNet] = useState<'tor' | 'local'>('local')

	// get specific details based on the tab and network
	// gracefully handle no data
	const details = data?.[tab]?.[net] ?? {}
	const conn = details as Partial<ConnectionDetailsType['rpc']['tor']>
	const electrumConn = data?.electrum?.[net]
	const removableIndexBytes = electrumStatus?.removableIndexSizeBytes ?? 0

	const openElectrumSettings = () => {
		setDialogOpen(false)
		navigate('/settings?tab=rpc-rest&clearSearch=true')
	}

	return (
		<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
			<DialogTrigger asChild>
				<Button className='cursor-pointer rounded-full h-9 pl-3.5 pr-4 gap-2 bg-button-gradient backdrop-blur-xl'>
					<GradientBorderFromTop />
					<WalletIcon className='size-4 shrink-0 text-[#969696]' />
					<span className='text-[13px] leading-none text-white/80 font-[500]'>Connect</span>
				</Button>
			</DialogTrigger>
			<DialogContent
				className='bg-card-gradient backdrop-blur-2xl border-white/10 border-[0.5px] rounded-2xl max-h-[90vh] flex flex-col sm:max-w-[768px]'
				showCloseButton={false}
			>
				<GradientBorderFromTop />
				<DialogClose asChild>
					<button className='absolute top-4 right-4 w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors'>
						<XIcon className='w-3 h-3 text-white/70' />
					</button>
				</DialogClose>
				<DialogHeader>
					<DialogTitle className='font-outfit text-white text-[20px] font-[400] text-left'>
						<div className='flex items-center gap-2'>
							<WalletIcon className='w-5 h-5 text-white' />
							Connect to Bitcoin Node
						</div>
					</DialogTitle>
					<DialogDescription className='text-white/60 text-left text-[13px]'>
						Choose how your wallet talks to your own node—for full privacy and trustless verification without relying on
						third-party servers.
					</DialogDescription>
				</DialogHeader>

				<Tabs value={tab} onValueChange={(v: string) => setTab(v as 'p2p' | 'rpc' | 'electrum')}>
					<div className='relative w-full after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[1.5px] after:bg-white/20'>
						<TabsList className='relative flex bg-transparent rounded-none h-auto p-0 gap-1 z-10 w-max'>
							<TabsTrigger
								value='electrum'
								className='relative text-[12px] bg-transparent border-none data-[state=active]:text-white data-[state=active]:bg-transparent data-[state=inactive]:text-white/60 focus-visible:outline-none focus:outline-none focus:ring-0 rounded-none hover:text-white/80 transition-none pb-3 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[1.5px] after:bg-transparent data-[state=active]:after:bg-white'
							>
								Electrum
							</TabsTrigger>
							<TabsTrigger
								value='rpc'
								className='relative text-[12px] bg-transparent border-none data-[state=active]:text-white data-[state=active]:bg-transparent data-[state=inactive]:text-white/60 focus-visible:outline-none focus:outline-none focus:ring-0 rounded-none hover:text-white/80 transition-none pb-3 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[1.5px] after:bg-transparent data-[state=active]:after:bg-white'
							>
								RPC Details
							</TabsTrigger>
							<TabsTrigger
								value='p2p'
								className='relative text-[12px] bg-transparent border-none data-[state=active]:text-white data-[state=active]:bg-transparent data-[state=inactive]:text-white/60 focus-visible:outline-none focus:outline-none focus:ring-0 rounded-none hover:text-white/80 transition-none pb-3 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[1.5px] after:bg-transparent data-[state=active]:after:bg-white'
							>
								P2P Details
							</TabsTrigger>
						</TabsList>
					</div>

					<FadeScrollArea className='h-[min(480px,calc(90vh-200px))]'>
						<div className='space-y-4 mt-4 flex'>
							{/* Electrum tab: built-in Roots Electrum server status + Fulcrum-style connection card */}
							<TabsContent value='electrum' className='space-y-4 mt-0 min-h-[360px] w-full'>
								{electrumStatus?.enabled ? (
									<div className='space-y-4'>
										<ElectrumSyncBanner status={electrumStatus} />
										<div className='flex flex-col sm:flex-row gap-4'>
											<ConnectionTypeAndQrCard net={net} setNet={setNet} uri={electrumConn?.uri} />
											<div className='divide-y divide-white/6 overflow-hidden rounded-xl w-full h-fit bg-gradient-to-b from-[#241F1F] to-[#1A1616]'>
												<Field label='Address' value={electrumConn?.host} />
												<Field label='Port' value={electrumConn?.port?.toString()} />
												<Field label='SSL' value={electrumConn?.ssl ? 'Enabled' : 'Disabled'} copyable={false} />
											</div>
										</div>
									</div>
								) : (
									<div className='space-y-4'>
										<p className='text-white/60 text-[13px] font-[400]'>
											Bitcoin Roots includes a built-in Electrum server so you can connect wallets like Sparrow,
											BlueWallet, Electrum, Nunchuk, and BitBoxApp directly without installing Electrs or Fulcrum.
										</p>

										<div className='overflow-hidden rounded-xl bg-gradient-to-b from-[#241F1F] to-[#1A1616] border border-white/6 px-5 py-5 space-y-4'>
											<div>
												<h5 className='text-white/90 text-[14px] font-[500] mb-1.5'>Enable Built-in Electrum Server</h5>
												<p className='text-white/65 text-[13px] font-[400] leading-relaxed'>
													Turn on <strong className='text-white/85 font-[500]'>Built-in Electrum Server</strong> under{' '}
													<span className='text-white/85'>Settings → Interfaces</span>. Requires an unpruned node;
													Bitcoin Roots automatically enables and builds the required indexes (
													<code className='text-white/80'>txindex</code>,{' '}
													<code className='text-white/80'>txoscriptindex</code>,{' '}
													<code className='text-white/80'>txospenderindex</code>).
												</p>
											</div>
											<div className='flex flex-wrap items-center gap-3'>
												<Button
													type='button'
													onClick={openElectrumSettings}
													className='cursor-pointer rounded-full h-9 pl-3.5 pr-4 gap-2 bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] text-[13px] leading-none font-[600]'
												>
													<SettingsIcon className='size-4 shrink-0 text-[#171717]' />
													<span>Open Interface Settings</span>
												</Button>
												<span className='text-white/45 text-[12px]'>
													Or install a separate Electrum app (Electrs / Fulcrum) from the App Store.
												</span>
											</div>
										</div>

										{removableIndexBytes > 0 && <ElectrumCleanupCard bytes={removableIndexBytes} />}
									</div>
								)}
							</TabsContent>

							{/* RPC tab */}
							<TabsContent value='rpc' className='mt-0 min-h-[360px] w-full'>
								<div className='flex flex-col sm:flex-row gap-4'>
									<ConnectionTypeAndQrCard net={net} setNet={setNet} uri={conn.uri} />
									{net === 'local' && (
										<div className='sm:hidden'>
											<LocalRPCAlert net={net} />
										</div>
									)}
									<div className='divide-y divide-white/6 overflow-hidden rounded-xl w-full h-fit bg-gradient-to-b from-[#1C1C1C] to-[#0D0D0D]'>
										<Field label='Username' value={conn.username} />
										<Field label='Password' value={conn.password} />
										<Field label='Host' value={conn.host} />
										<Field label='Port' value={conn.port?.toString()} />
									</div>
								</div>
								{net === 'local' && (
									<div className='hidden sm:block mt-4'>
										<LocalRPCAlert net={net} />
									</div>
								)}
							</TabsContent>

							{/* P2P tab */}
							<TabsContent value='p2p' className='mt-0 min-h-[360px] w-full'>
								<div className='flex flex-col sm:flex-row gap-4'>
									<ConnectionTypeAndQrCard net={net} setNet={setNet} uri={conn.uri} />
									<div className='divide-y divide-white/6 overflow-hidden rounded-xl w-full h-fit bg-gradient-to-b from-[#1C1C1C] to-[#0D0D0D]'>
										<Field label='Host' value={conn.host} />
										<Field label='Port' value={conn.port?.toString()} />
									</div>
								</div>
							</TabsContent>
						</div>
					</FadeScrollArea>
				</Tabs>
			</DialogContent>
		</Dialog>
	)
}

function Field({label, value, copyable = true}: {label: string; value?: string; copyable?: boolean}) {
	const blank = !value // true when no data
	const [open, setOpen] = useState(false)

	const handleCopy = () => {
		// return early if we have nothing to copy
		if (blank) return

		copy(value!)
		setOpen(true)
		setTimeout(() => setOpen(false), 600)
	}

	return (
		<div className='h-[42px] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 text-sm'>
			<span className='shrink-0 text-white'>{label}</span>

			<div className='flex min-w-0 items-center justify-end gap-2'>
				{/* show an em-dash when no data */}
				<span
					className='min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-normal text-white/60'
					title={value}
				>
					{value}
				</span>

				{copyable && (
					<Popover open={open} onOpenChange={setOpen}>
						<PopoverTrigger asChild>
							<Button
								type='button'
								variant='ghost'
								size='sm'
								onClick={handleCopy}
								disabled={blank} // disabled when no data
								className='h-4 w-4 shrink-0 p-0 hover:bg-transparent'
							>
								<Copy className='scale-75 text-white/70' />
							</Button>
						</PopoverTrigger>
						<PopoverContent
							side='top'
							align='center'
							className='w-auto rounded-md border border-white/20 bg-black/90 px-2 py-1 text-[12px] text-white'
						>
							Copied!
						</PopoverContent>
					</Popover>
				)}
			</div>
		</div>
	)
}

// @wojtekmaj/react-qr-svg component
// We could use the more popularreact-qr-code instead, but we can't do borders on the individual qr cells with that library
// Note: If you are tweaking this, make sure that the code is readable afterwards. Cell borders and the logo overlay both reduce readability.
// Increasing the `level` (error correction) can help.
function QR({value}: {value?: string}) {
	if (!value) {
		return <div className='flex h-[196px] w-[196px] m-auto mb-4 items-center rounded-md bg-white/5' />
	}

	return (
		<div className='relative flex justify-center'>
			<div className='p-2 rounded-md'>
				<QrSvg
					value={value}
					width={200}
					height={200}
					level='Q' // Q = 25% error correction
					fgColor='#9C4C00' // solid orange fill
					bgColor='transparent' // transparent background
					cellClassPrefix='qrPx' // produces .qrPx & .qrPx-filled that we can target with CSS
					style={{display: 'block', shapeRendering: 'crispEdges'}}
				/>
			</div>

			{/* Umbrel logo overlay */}
			<div className='absolute inset-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 p-2 shadow-md pointer-events-none select-none bg-[#1C1C1C]'>
				<div className='w-full h-full flex items-center justify-center bg-white/10 rounded-md p-1.5'>
					<UmbrelLogo className='w-full h-full text-white' />
				</div>
			</div>

			{/* Correct selector: path.qrPx-filled */}
			<style>{`
        /* add a lighter-orange outline to each "filled" cell */
        .qrPx-filled {
          stroke: #FF7E05 !important;
          stroke-width: 0.5px !important;
          stroke-linejoin: miter;
          vector-effect: non-scaling-stroke;
        }
      `}</style>
		</div>
	)
}

function ElectrumCleanupCard({bytes}: {bytes: number}) {
	const [confirming, setConfirming] = useState(false)
	const purge = usePurgeElectrumIndexes()

	const handleDelete = () => {
		purge.mutate(undefined, {
			onSuccess: ({deletedBytes}) => {
				setConfirming(false)
				toast.success(`Deleted unused Electrum index files (${formatBytes(deletedBytes)} freed)`)
			},
			onError: (err) => {
				setConfirming(false)
				toast.error(err instanceof Error ? err.message : 'Failed to delete Electrum index files')
			},
		})
	}

	return (
		<div className='flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-b from-[#241F1F] to-[#1A1616] border border-white/6 px-5 py-3.5'>
			<div className='space-y-0.5'>
				<p className='text-white/85 text-[13px] font-[500]'>
					Unused Electrum index data on disk: <span className='text-[#FF9F2D]'>{formatBytes(bytes)}</span>
				</p>
				<p className='text-white/45 text-[12px]'>
					Deletes <code className='text-white/65'>txoscriptindex</code> and{' '}
					<code className='text-white/65'>txospenderindex</code> only (keeps{' '}
					<code className='text-white/65'>txindex</code>).
				</p>
			</div>

			{confirming ? (
				<div className='flex items-center gap-2'>
					<Button
						type='button'
						size='sm'
						variant='ghost'
						disabled={purge.isPending}
						onClick={() => setConfirming(false)}
						className='cursor-pointer rounded-full text-white/70 hover:text-white hover:bg-white/10 text-[12px]'
					>
						Cancel
					</Button>
					<Button
						type='button'
						size='sm'
						variant='destructive'
						disabled={purge.isPending}
						onClick={handleDelete}
						className='cursor-pointer rounded-full text-[12px] font-[500]'
					>
						{purge.isPending ? 'Deleting…' : 'Confirm Delete'}
					</Button>
				</div>
			) : (
				<Button
					type='button'
					size='sm'
					variant='outline'
					onClick={() => setConfirming(true)}
					className='cursor-pointer rounded-full border-white/15 bg-white/5 hover:bg-red-500/15 hover:text-red-300 hover:border-red-400/30 text-white/80 text-[12px]'
				>
					<Trash2 className='size-3.5' />
					<span>Delete Index Data</span>
				</Button>
			)}
		</div>
	)
}

function ElectrumSyncBanner({status}: {status: ElectrumStatus}) {
	const pct = Math.min(100, Math.max(0, status.progress * 100))
	const pctLabel = status.synced ? '100%' : `${pct.toFixed(1)}%`
	const indexRows = [
		{key: 'txindex', label: 'txindex', data: status.indexes.txindex},
		{key: 'txoscriptindex', label: 'txoscriptindex', data: status.indexes.txoscriptindex},
		{key: 'txospenderindex', label: 'txospenderindex', data: status.indexes.txospenderindex},
	]

	return (
		<div className='rounded-xl bg-gradient-to-b from-[#241F1F] to-[#1A1616] border border-white/6 px-4 py-3.5 space-y-2.5'>
			<div className='flex flex-wrap items-center justify-between gap-2 text-[12px]'>
				<div className='flex flex-wrap items-center gap-2'>
					<span
						className={`inline-block h-2 w-2 rounded-full ${status.synced ? 'bg-emerald-400' : 'bg-[#F7931A] animate-pulse'}`}
					/>
					<span className='text-white font-[500]'>
						{status.synced ? '100% Synchronized' : `Building Electrum Indexes · ${pctLabel}`}
					</span>
					{!status.synced && <span className='text-[#FF9F2D] font-[500]'>· {formatEta(status.etaSeconds)}</span>}
				</div>
				{status.indexSizeBytes > 0 && (
					<span className='text-white/60'>Index DB: {formatBytes(status.indexSizeBytes)}</span>
				)}
			</div>

			<div className='h-2 w-full overflow-hidden rounded-full bg-white/10'>
				<div
					className={`h-full rounded-full transition-all duration-500 ${
						status.synced ? 'bg-emerald-400' : 'bg-gradient-to-r from-[#F7931A] to-[#FF9F2D]'
					}`}
					style={{width: `${status.synced ? 100 : Math.max(2, pct)}%`}}
				/>
			</div>

			{!status.synced && (
				<div className='space-y-1.5'>
					<div className='flex flex-wrap items-center gap-2 text-[11px]'>
						{indexRows.map(({key, label, data}) => {
							const done = Boolean(data?.synced)
							const idxPct = data ? `${Math.min(99.9, Math.max(0, data.progress * 100)).toFixed(1)}%` : 'Starting…'
							const tooltip =
								data && status.tipHeight > 0
									? `Block ${data.bestBlockHeight.toLocaleString()} / ${status.tipHeight.toLocaleString()}`
									: undefined
							return (
								<span
									key={key}
									title={tooltip}
									className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 border ${
										done
											? 'bg-emerald-500/10 border-emerald-400/20 text-emerald-300'
											: 'bg-white/5 border-white/10 text-white/70'
									}`}
								>
									{done ? (
										<Check className='size-3 text-emerald-400' />
									) : (
										<span className='inline-block h-1.5 w-1.5 rounded-full bg-[#F7931A]' />
									)}
									<span>{label}</span>
									<span className={done ? 'text-emerald-300/80' : 'text-white/50'}>{done ? '100%' : idxPct}</span>
								</span>
							)
						})}
					</div>
					<p className='text-[11px] text-white/50'>
						All 3 indexes build in parallel. Wallets can connect once all 3 reach 100% (estimate weighted by transaction
						volume).
					</p>
				</div>
			)}
		</div>
	)
}

function ConnectionTypeAndQrCard({
	net,
	setNet,
	uri,
}: {
	net: string
	setNet: (v: 'tor' | 'local') => void
	uri?: string
}) {
	return (
		<div className='bg-gradient-to-b from-[#1C1C1C] to-[#0D0D0D] p-5 rounded-xl'>
			<h3 className='text-white/60 text-[12px] font-[400] mb-2 text-center'>Connection Type</h3>
			<Tabs value={net} onValueChange={(v: string) => setNet(v as 'tor' | 'local')} className='w-[200px] mx-auto mb-3'>
				<TabsList className='relative flex w-full rounded-md bg-[#121212] backdrop-blur-xl p-1 ring-white/10'>
					<GradientBorderFromTop />

					<TabsTrigger
						value='local'
						className='relative cursor-pointer rounded-md py-2 px-4 text-[12px] font-[400] text-white/60 data-[state=active]:text-white transition-colors data-[state=active]:bg-transparent'
					>
						{net === 'local' && (
							<motion.span
								layoutId='connection-pill'
								className='absolute inset-0 -z-10 rounded-sm bg-[#252525]'
								transition={{type: 'tween', ease: 'easeInOut', duration: 0.2}}
							>
								<GradientBorderFromTop />
							</motion.span>
						)}
						Local
					</TabsTrigger>

					<TabsTrigger
						value='tor'
						className='relative cursor-pointer rounded-md py-2 px-4 text-[12px] font-[400] text-white/60 data-[state=active]:text-white transition-colors data-[state=active]:bg-transparent'
					>
						{net === 'tor' && (
							<motion.span
								layoutId='connection-pill'
								className='absolute inset-0 -z-10 rounded-sm bg-[#252525]'
								transition={{type: 'tween', ease: 'easeInOut', duration: 0.2}}
							>
								<GradientBorderFromTop />
							</motion.span>
						)}
						Tor
					</TabsTrigger>
				</TabsList>
			</Tabs>
			<QR value={uri} />
		</div>
	)
}

function LocalRPCAlert({net}: {net: string}) {
	return (
		<AnimatePresence>
			{net === 'local' && (
				<motion.div
					initial={{opacity: 0, y: 10}}
					animate={{opacity: 1, y: 0}}
					exit={{opacity: 0, y: -10}}
					transition={{duration: 0.25}}
					className='flex flex-col gap-3'
				>
					<Alert className='bg-[#EDCE0017] text-[#EDCE00] border-none'>
						<TriangleAlert className='h-4 w-4' />
						<AlertDescription className='text-[#EDCE00]'>
							Using the Local network option sends your RPC username & password unencrypted over the network (e.g., café
							Wi-Fi). To proceed, you must manually allow your wallet’s IP in the node’s RPC settings, and avoid
							untrusted networks.
						</AlertDescription>
					</Alert>

					<Alert className='bg-[#00BFA317] text-[#00BFA3] border-none'>
						<LockKeyhole className='h-4 w-4' />
						<AlertDescription className='text-[#00BFA3]'>
							Apps on the same Umbrel device are safe—traffic stays local and never leaves the machine.
						</AlertDescription>
					</Alert>
				</motion.div>
			)}
		</AnimatePresence>
	)
}
