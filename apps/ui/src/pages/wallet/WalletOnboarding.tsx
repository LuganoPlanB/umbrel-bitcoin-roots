import {useRef, useState} from 'react'
import {CheckCircle2, Code2, Eye, KeyRound, ShieldCheck, Upload, Wrench} from 'lucide-react'
import {toast} from 'sonner'

import {Card, CardContent} from '@/components/ui/card'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from '@/components/ui/select'
import {GradientBorderTopBottom} from '@/components/shared/GradientBorders'

import {useCreateWatchOnlyWallet, useLoadWallet} from '@/hooks/useWallet'
import {buildDescriptorFromXpub, containsPrivateKeyMaterial, parseWatchOnlyExportText} from '@/lib/wallet-import'
import {
	WALLET_BTN_PRIMARY,
	WALLET_BTN_SECONDARY,
	WALLET_CARD,
	WALLET_INPUT,
	WALLET_PANEL,
	WALLET_SEGMENT_ACTIVE,
	WALLET_SEGMENT_IDLE,
	WALLET_SEGMENT_WRAP,
	WALLET_SELECT_CONTENT,
	WALLET_SELECT_TRIGGER,
	WALLET_TEXTAREA,
} from './styles'

type ImportMode = 'descriptor' | 'xpub' | 'file'
type RescanMode = 'now' | 'height' | 'genesis'

const SUPPORTED_SIGNERS = ['Blockstream Jade', 'SeedSigner', 'Coldcard', 'Passport', 'Keystone', 'Krux', 'Sparrow']

export function WalletOnboarding({
	pruned,
	pruneHeight,
	tipHeight,
	unloadedWallets,
	onOpenTools,
	onCancel,
	isModal = false,
}: {
	pruned: boolean
	pruneHeight: number
	tipHeight: number
	unloadedWallets: string[]
	onOpenTools?: () => void
	onCancel?: () => void
	isModal?: boolean
}) {
	const [mode, setMode] = useState<ImportMode>('descriptor')
	const [name, setName] = useState('Cold Vault')
	const [descriptor, setDescriptor] = useState('')
	const [xpub, setXpub] = useState('')
	const [scriptType, setScriptType] = useState<'wpkh' | 'tr' | 'sh-wpkh'>('tr')
	const [fingerprint, setFingerprint] = useState('')
	const [derivationPath, setDerivationPath] = useState("m/86'/0'/0'")
	const [rescanMode, setRescanMode] = useState<RescanMode>('now')
	const [rescanHeight, setRescanHeight] = useState(() => String(Math.max(pruneHeight, Math.max(0, tipHeight - 50_000))))
	const [fileSourceLabel, setFileSourceLabel] = useState<string | null>(null)
	const [fileError, setFileError] = useState<string | null>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)

	const createWallet = useCreateWatchOnlyWallet()
	const loadWallet = useLoadWallet()

	const hasPrivateKey =
		(mode === 'descriptor' && containsPrivateKeyMaterial(descriptor)) ||
		(mode === 'xpub' && containsPrivateKeyMaterial(xpub)) ||
		(mode === 'file' && containsPrivateKeyMaterial(descriptor))

	const handleScriptTypeChange = (next: 'wpkh' | 'tr' | 'sh-wpkh') => {
		setScriptType(next)
		if (next === 'tr') setDerivationPath("m/86'/0'/0'")
		else if (next === 'wpkh') setDerivationPath("m/84'/0'/0'")
		else setDerivationPath("m/49'/0'/0'")
	}

	const handleFileSelected = async (file: File | undefined) => {
		if (!file) return
		setFileError(null)
		try {
			const text = await file.text()
			const parsed = await parseWatchOnlyExportText(text, file.name)
			setDescriptor(parsed.descriptor)
			if (!name || name === 'Cold Vault') {
				setName(parsed.suggestedName)
			}
			setFileSourceLabel(`${parsed.sourceLabel} (${file.name})`)
			toast.success('Parsed watch-only export', {description: parsed.sourceLabel})
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Could not parse export file'
			setFileError(msg)
			toast.error(msg)
		}
	}

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
		if (hasPrivateKey) {
			toast.error('Private keys are not allowed. Use a public descriptor or xpub/zpub.')
			return
		}

		try {
			let finalDescriptor = descriptor.trim()
			if (mode === 'xpub') {
				finalDescriptor = await buildDescriptorFromXpub({
					key: xpub,
					scriptType,
					fingerprint,
					derivationPath,
				})
			}

			if (!finalDescriptor) {
				toast.error('Provide a public descriptor, extended public key, or hardware export file.')
				return
			}

			const parsedHeight = Number.parseInt(rescanHeight, 10)
			await createWallet.mutateAsync({
				name: name.trim(),
				descriptor: finalDescriptor,
				rescanMode,
				rescanHeight: rescanMode === 'height' && Number.isFinite(parsedHeight) ? parsedHeight : undefined,
			})

			toast.success(`Watch-only wallet "${name.trim()}" created`)
			onCancel?.()
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to create watch-only wallet')
		}
	}

	const content = (
		<form onSubmit={handleSubmit} className='flex flex-col gap-5'>
			{/* Header */}
			<div className='flex flex-col items-center text-center gap-2 pt-1'>
				<div className='inline-flex items-center gap-1.5 text-[12px] text-[#3DD68C] font-[500]'>
					<ShieldCheck className='size-4' />
					<span>100% Watch-Only · Private Keys Never Touch Your Umbrel</span>
				</div>
				<h2 className='font-outfit text-[24px] sm:text-[26px] font-[500] bg-text-gradient bg-clip-text text-transparent leading-tight'>
					Add a Watch-Only Wallet
				</h2>
				<p className='text-[13px] text-white/55 max-w-md leading-relaxed'>
					Monitor balances, control UTXOs, build offline PSBTs for your hardware signer, and get live transaction alerts
					directly from your node.
				</p>
			</div>

			{/* Reload existing unloaded wallets on disk */}
			{!isModal && unloadedWallets.length > 0 && (
				<div className={`${WALLET_PANEL} px-4 py-3.5 flex flex-wrap items-center justify-between gap-3`}>
					<div>
						<div className='text-[13px] font-[500] text-white'>Saved wallets on disk</div>
						<div className='text-[12px] text-white/50'>Reload a previously unloaded watch-only wallet.</div>
					</div>
					<div className='flex flex-wrap gap-2'>
						{unloadedWallets.map((w) => (
							<Button
								key={w}
								type='button'
								disabled={loadWallet.isPending}
								onClick={() =>
									loadWallet.mutate(w, {
										onSuccess: () => toast.success(`Loaded "${w}"`),
										onError: (err) => toast.error(err instanceof Error ? err.message : 'Could not load wallet'),
									})
								}
								className={`${WALLET_BTN_SECONDARY} h-8 px-3 text-[12px]`}
							>
								<Eye className='size-3.5 text-[#3DD68C]' />
								Load {w}
							</Button>
						))}
					</div>
				</div>
			)}

			{/* 3 Import Method Selector Cards */}
			<div className='grid grid-cols-1 sm:grid-cols-3 gap-2.5'>
				{[
					{
						id: 'descriptor' as const,
						icon: Code2,
						title: 'Output Descriptor',
						desc: 'wpkh(), tr(), wsh() · recommended',
					},
					{
						id: 'xpub' as const,
						icon: KeyRound,
						title: 'xpub / zpub',
						desc: 'Single-sig extended public key',
					},
					{
						id: 'file' as const,
						icon: Upload,
						title: 'Hardware Export',
						desc: 'Sparrow, Coldcard, Jade, Passport JSON',
					},
				].map((item) => {
					const Icon = item.icon
					const active = mode === item.id
					return (
						<button
							key={item.id}
							type='button'
							onClick={() => setMode(item.id)}
							className={`text-left rounded-2xl p-3.5 border transition-all cursor-pointer ${
								active
									? 'bg-[#292220] border-[#F7931A]/55 shadow-[inset_0_1px_0_rgba(247,147,26,0.18)]'
									: 'bg-gradient-to-b from-[#241F1F] to-[#1A1616] border-white/[0.07] hover:border-white/20'
							}`}
						>
							<Icon className={`size-4 mb-2 ${active ? 'text-[#FF9F2D]' : 'text-white/55'}`} />
							<div className='text-[13px] font-[500] text-white'>{item.title}</div>
							<div className='text-[11px] text-white/50 mt-0.5 leading-snug'>{item.desc}</div>
						</button>
					)
				})}
			</div>

			{/* Main Form Surface */}
			<div className={`${WALLET_PANEL} p-4 sm:p-5 flex flex-col gap-4`}>
				{/* Wallet Name */}
				<div className='flex flex-col gap-1.5'>
					<label htmlFor='wallet-name' className='text-[12px] font-[500] text-white/75'>
						Wallet Name
					</label>
					<Input
						id='wallet-name'
						value={name}
						onChange={(e) => setName(e.target.value)}
						placeholder='Cold Vault'
						required
						maxLength={64}
						className={WALLET_INPUT}
					/>
				</div>

				{/* Descriptor mode */}
				{mode === 'descriptor' && (
					<div className='flex flex-col gap-1.5'>
						<label htmlFor='wallet-descriptor' className='text-[12px] font-[500] text-white/75'>
							Output Descriptor (Public Only)
						</label>
						<Textarea
							id='wallet-descriptor'
							value={descriptor}
							onChange={(e) => setDescriptor(e.target.value)}
							rows={3}
							placeholder='tr([73c5da0a/86h/0h/0h]xpub.../<0;1>/*)#checksum'
							className={`${WALLET_TEXTAREA} font-mono text-[12px] min-h-[84px]`}
						/>
						{hasPrivateKey && (
							<p className='text-[12px] text-[#E15364]'>
								Private key material detected (xprv/zprv/WIF). Paste a public descriptor only.
							</p>
						)}
						{!hasPrivateKey && descriptor.trim().length > 10 && (
							<p className='inline-flex items-center gap-1.5 text-[12px] text-[#3DD68C]'>
								<CheckCircle2 className='size-3.5' />
								<span>Public descriptor ready · checksum verified by bitcoind on create</span>
							</p>
						)}
						{!hasPrivateKey && descriptor.trim().length <= 10 && (
							<p className='text-[12px] text-white/45'>
								Supports single-sig, multisig (wsh/sortedmulti), multipath &lt;0;1&gt;/*, or receive/change lines.
							</p>
						)}
					</div>
				)}

				{/* xpub / zpub mode */}
				{mode === 'xpub' && (
					<div className='flex flex-col gap-3.5'>
						<div className='flex flex-col gap-1.5'>
							<label htmlFor='wallet-xpub' className='text-[12px] font-[500] text-white/75'>
								Extended Public Key (xpub / zpub / ypub / tpub)
							</label>
							<Textarea
								id='wallet-xpub'
								value={xpub}
								onChange={(e) => setXpub(e.target.value)}
								rows={2}
								placeholder='zpub6r... or xpub6C...'
								className={`${WALLET_TEXTAREA} font-mono text-[12px] min-h-[68px]`}
							/>
							{hasPrivateKey && (
								<p className='text-[12px] text-[#E15364]'>
									Private extended keys (xprv/zprv) are rejected. Export the public xpub/zpub instead.
								</p>
							)}
						</div>
						<div className='grid grid-cols-1 sm:grid-cols-3 gap-3'>
							<div className='flex flex-col gap-1.5'>
								<span className='text-[12px] font-[500] text-white/75'>Script Type</span>
								<Select
									value={scriptType}
									onValueChange={(v) => handleScriptTypeChange(v as 'wpkh' | 'tr' | 'sh-wpkh')}
								>
									<SelectTrigger className={`${WALLET_SELECT_TRIGGER} w-full rounded-xl h-10 text-[12px]`}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent className={WALLET_SELECT_CONTENT}>
										<SelectItem value='tr' className='rounded-xl focus:bg-white/8 focus:text-white'>
											Taproot (bc1p · BIP86)
										</SelectItem>
										<SelectItem value='wpkh' className='rounded-xl focus:bg-white/8 focus:text-white'>
											Native SegWit (bc1q · BIP84)
										</SelectItem>
										<SelectItem value='sh-wpkh' className='rounded-xl focus:bg-white/8 focus:text-white'>
											Nested SegWit (3... · BIP49)
										</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div className='flex flex-col gap-1.5'>
								<label htmlFor='wallet-mfp' className='text-[12px] font-[500] text-white/75'>
									Fingerprint (optional)
								</label>
								<Input
									id='wallet-mfp'
									value={fingerprint}
									onChange={(e) => setFingerprint(e.target.value)}
									placeholder='73c5da0a'
									maxLength={8}
									className={`${WALLET_INPUT} font-mono text-[12px]`}
								/>
							</div>
							<div className='flex flex-col gap-1.5'>
								<label htmlFor='wallet-path' className='text-[12px] font-[500] text-white/75'>
									Derivation Path
								</label>
								<Input
									id='wallet-path'
									value={derivationPath}
									onChange={(e) => setDerivationPath(e.target.value)}
									placeholder="m/86'/0'/0'"
									className={`${WALLET_INPUT} font-mono text-[12px]`}
								/>
							</div>
						</div>
					</div>
				)}

				{/* Hardware JSON file mode */}
				{mode === 'file' && (
					<div className='flex flex-col gap-2.5'>
						<input
							ref={fileInputRef}
							type='file'
							accept='.json,.txt,.bsms'
							className='hidden'
							onChange={(e) => void handleFileSelected(e.target.files?.[0])}
						/>
						<button
							type='button'
							onClick={() => fileInputRef.current?.click()}
							className='rounded-xl border border-dashed border-white/15 bg-[#191616] hover:border-[#F7931A]/45 p-6 flex flex-col items-center gap-1.5 transition-colors cursor-pointer'
						>
							<Upload className='size-5 text-[#FF9F2D] mb-0.5' />
							<span className='text-[13px] text-white font-[500]'>
								Select Sparrow, Coldcard, Jade, Passport, or Keystone export
							</span>
							<span className='text-[11px] text-white/45'>Parsed locally in your browser · public keys only</span>
						</button>
						{fileSourceLabel && (
							<div className='rounded-xl bg-[#3DD68C]/10 border border-[#3DD68C]/25 px-3 py-2 text-[12px] text-[#3DD68C] flex items-center gap-2'>
								<CheckCircle2 className='size-4 shrink-0' />
								<span className='truncate'>{fileSourceLabel}</span>
							</div>
						)}
						{fileError && <p className='text-[12px] text-[#E15364]'>{fileError}</p>}
					</div>
				)}

				{/* Rescan Range */}
				<div className='flex flex-col gap-2 pt-1'>
					<span className='text-[12px] font-[500] text-white/75'>Blockchain Rescan</span>
					<div className={`${WALLET_SEGMENT_WRAP} w-full grid grid-cols-1 sm:grid-cols-3`}>
						{[
							{id: 'now' as const, label: 'New Wallet (Skip)'},
							{id: 'height' as const, label: 'From Block Height'},
							{
								id: 'genesis' as const,
								label: pruned ? `Prune Floor (${pruneHeight.toLocaleString()})` : 'Full Genesis',
							},
						].map((opt) => (
							<button
								key={opt.id}
								type='button'
								onClick={() => setRescanMode(opt.id)}
								className={`rounded-lg px-3 py-1.5 text-[12px] font-[500] transition-colors cursor-pointer ${
									rescanMode === opt.id ? WALLET_SEGMENT_ACTIVE : WALLET_SEGMENT_IDLE
								}`}
							>
								{opt.label}
							</button>
						))}
					</div>
					{rescanMode === 'height' && (
						<div className='flex flex-wrap items-center gap-3 mt-1'>
							<Input
								type='number'
								min={pruned ? pruneHeight : 0}
								max={tipHeight || undefined}
								value={rescanHeight}
								onChange={(e) => setRescanHeight(e.target.value)}
								className={`${WALLET_INPUT} w-44 h-9 font-mono text-[13px]`}
							/>
							<span className='text-[12px] text-white/45'>
								{pruned
									? `Pruned minimum: block ${pruneHeight.toLocaleString()}`
									: `Current tip: block ${tipHeight.toLocaleString()}`}
							</span>
						</div>
					)}
				</div>
			</div>

			{/* Compatible signers footer strip */}
			<div className='flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-white/45'>
				<span>Compatible with</span>
				{SUPPORTED_SIGNERS.map((s) => (
					<span key={s} className='rounded-full bg-[#241F1F] border border-white/[0.07] px-2.5 py-0.5 text-white/65'>
						{s}
					</span>
				))}
			</div>

			{/* Actions */}
			<div className='flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]'>
				{!isModal && onOpenTools ? (
					<button
						type='button'
						onClick={onOpenTools}
						className='inline-flex items-center gap-1.5 text-[12px] text-white/55 hover:text-[#FF9F2D] transition-colors cursor-pointer'
					>
						<Wrench className='size-3.5' />
						<span>Open BIP322 &amp; PSBT Tools without a wallet</span>
					</button>
				) : (
					<div />
				)}
				<div className='flex items-center gap-2 ml-auto'>
					{onCancel && (
						<Button type='button' onClick={onCancel} className={WALLET_BTN_SECONDARY}>
							Cancel
						</Button>
					)}
					<Button type='submit' disabled={createWallet.isPending || hasPrivateKey} className={WALLET_BTN_PRIMARY}>
						{createWallet.isPending ? 'Creating...' : 'Create Watch-Only Wallet'}
					</Button>
				</div>
			</div>
		</form>
	)

	if (isModal) return content

	return (
		<Card className={WALLET_CARD}>
			<GradientBorderTopBottom depth='7%' />
			<CardContent className='p-5 sm:p-7'>{content}</CardContent>
		</Card>
	)
}
