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

type ImportMode = 'descriptor' | 'xpub' | 'file'
type RescanMode = 'now' | 'height' | 'genesis'

const SUPPORTED_SIGNERS = [
	'Blockstream Jade',
	'SeedSigner',
	'Coldcard Mk4 / Q',
	'Foundation Passport',
	'Keystone',
	'Krux',
	'Sparrow / Electrum',
]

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
			{/* Watch-only security badge */}
			<div className='flex flex-col items-center text-center gap-2'>
				<div className='inline-flex items-center gap-1.5 rounded-full bg-[#3DD68C]/10 border border-[#3DD68C]/25 px-3 py-1 text-[12px] font-medium text-[#3DD68C]'>
					<ShieldCheck className='w-3.5 h-3.5' />
					<span>100% Watch-Only · Private Keys Never Touch Your Umbrel</span>
				</div>
				<h2 className='font-outfit text-[24px] md:text-[28px] font-[500] text-white leading-tight'>
					Add a Watch-Only Wallet
				</h2>
				<p className='text-[13px] text-white/60 max-w-lg'>
					Track balances, inspect UTXOs, build offline PSBTs for your hardware signer, and receive live on-chain
					notifications directly from your Bitcoin Roots node.
				</p>
			</div>

			{/* Previously created unloaded wallets on disk */}
			{!isModal && unloadedWallets.length > 0 && (
				<div className='rounded-2xl bg-[#191616]/80 border border-white/10 p-3.5 flex flex-wrap items-center justify-between gap-2'>
					<div className='text-[13px] text-white/70'>
						<span className='font-medium text-white'>Existing wallets on disk:</span> load a watch-only wallet
					</div>
					<div className='flex flex-wrap gap-2'>
						{unloadedWallets.map((w) => (
							<Button
								key={w}
								type='button'
								size='sm'
								variant='outline'
								disabled={loadWallet.isPending}
								onClick={() =>
									loadWallet.mutate(w, {
										onSuccess: () => toast.success(`Loaded "${w}"`),
										onError: (err) => toast.error(err instanceof Error ? err.message : 'Could not load wallet'),
									})
								}
								className='h-8 rounded-lg border-white/15 bg-white/5 hover:bg-white/10 text-white text-[12px]'
							>
								<Eye className='w-3.5 h-3.5 mr-1.5 text-[#3DD68C]' />
								Load {w}
							</Button>
						))}
					</div>
				</div>
			)}

			{/* 3 import method cards */}
			<div className='grid grid-cols-1 sm:grid-cols-3 gap-3'>
				{[
					{
						id: 'descriptor' as const,
						icon: Code2,
						title: 'Output Descriptor',
						desc: 'wpkh(), tr(), wsh() (recommended)',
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
							className={`text-left rounded-2xl p-3.5 border transition-colors cursor-pointer ${
								active ? 'bg-[#F7931A]/10 border-[#F7931A]/50' : 'bg-[#191616]/70 border-white/10 hover:border-white/20'
							}`}
						>
							<Icon className={`w-4 h-4 mb-2 ${active ? 'text-[#FF9F2D]' : 'text-white/60'}`} />
							<div className='text-[14px] font-medium text-white'>{item.title}</div>
							<div className='text-[12px] text-white/50 mt-0.5'>{item.desc}</div>
						</button>
					)
				})}
			</div>

			{/* Wallet name */}
			<div className='flex flex-col gap-1.5'>
				<label htmlFor='wallet-name' className='text-[12px] font-medium text-white/70'>
					Wallet Name
				</label>
				<Input
					id='wallet-name'
					value={name}
					onChange={(e) => setName(e.target.value)}
					placeholder='Cold Vault'
					required
					maxLength={64}
					className='bg-[#191616] border-white/10 text-white placeholder:text-white/30'
				/>
			</div>

			{/* Mode-specific inputs */}
			{mode === 'descriptor' && (
				<div className='flex flex-col gap-1.5'>
					<label htmlFor='wallet-descriptor' className='text-[12px] font-medium text-white/70'>
						Output Descriptor (Public Only)
					</label>
					<Textarea
						id='wallet-descriptor'
						value={descriptor}
						onChange={(e) => setDescriptor(e.target.value)}
						rows={3}
						placeholder='tr([73c5da0a/86h/0h/0h]xpub.../<0;1>/*)#checksum'
						className='bg-[#191616] border-white/10 font-mono text-[12px] text-white placeholder:text-white/30'
					/>
					{hasPrivateKey && (
						<p className='text-[12px] text-[#E15364]'>
							Private key material detected (xprv/zprv/WIF). Remove it and paste a public descriptor only.
						</p>
					)}
					{!hasPrivateKey && descriptor.trim().length > 10 && (
						<p className='inline-flex items-center gap-1.5 text-[12px] text-[#3DD68C]'>
							<CheckCircle2 className='w-3.5 h-3.5' />
							<span>Public descriptor ready · checksum verified by bitcoind on create</span>
						</p>
					)}
					{!hasPrivateKey && descriptor.trim().length <= 10 && (
						<p className='text-[12px] text-white/45'>
							Supports single-sig, multisig (wsh/sortedmulti), multipath &lt;0;1&gt;/*, or separate receive/change
							lines.
						</p>
					)}
				</div>
			)}

			{mode === 'xpub' && (
				<div className='flex flex-col gap-3'>
					<div className='flex flex-col gap-1.5'>
						<label htmlFor='wallet-xpub' className='text-[12px] font-medium text-white/70'>
							Extended Public Key (xpub / zpub / ypub / tpub)
						</label>
						<Textarea
							id='wallet-xpub'
							value={xpub}
							onChange={(e) => setXpub(e.target.value)}
							rows={2}
							placeholder='zpub6r... or xpub6C...'
							className='bg-[#191616] border-white/10 font-mono text-[12px] text-white placeholder:text-white/30'
						/>
						{hasPrivateKey && (
							<p className='text-[12px] text-[#E15364]'>
								Private extended keys (xprv/zprv) are rejected. Export the public xpub/zpub instead.
							</p>
						)}
					</div>
					<div className='grid grid-cols-1 sm:grid-cols-3 gap-3'>
						<div className='flex flex-col gap-1.5'>
							<span className='text-[12px] font-medium text-white/70'>Script Type</span>
							<Select value={scriptType} onValueChange={(v) => handleScriptTypeChange(v as 'wpkh' | 'tr' | 'sh-wpkh')}>
								<SelectTrigger className='bg-[#191616] border-white/10 text-white'>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value='tr'>Taproot (bc1p · BIP86)</SelectItem>
									<SelectItem value='wpkh'>Native SegWit (bc1q · BIP84)</SelectItem>
									<SelectItem value='sh-wpkh'>Nested SegWit (3... · BIP49)</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className='flex flex-col gap-1.5'>
							<label htmlFor='wallet-mfp' className='text-[12px] font-medium text-white/70'>
								Master Fingerprint (optional)
							</label>
							<Input
								id='wallet-mfp'
								value={fingerprint}
								onChange={(e) => setFingerprint(e.target.value)}
								placeholder='73c5da0a'
								maxLength={8}
								className='bg-[#191616] border-white/10 font-mono text-[12px] text-white placeholder:text-white/30'
							/>
						</div>
						<div className='flex flex-col gap-1.5'>
							<label htmlFor='wallet-path' className='text-[12px] font-medium text-white/70'>
								Derivation Path
							</label>
							<Input
								id='wallet-path'
								value={derivationPath}
								onChange={(e) => setDerivationPath(e.target.value)}
								placeholder="m/86'/0'/0'"
								className='bg-[#191616] border-white/10 font-mono text-[12px] text-white placeholder:text-white/30'
							/>
						</div>
					</div>
				</div>
			)}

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
						className='rounded-2xl border border-dashed border-white/20 bg-[#191616]/70 hover:border-[#F7931A]/50 p-6 flex flex-col items-center gap-2 transition-colors cursor-pointer'
					>
						<Upload className='w-5 h-5 text-[#FF9F2D]' />
						<span className='text-[13px] text-white font-medium'>
							Choose Sparrow, Coldcard, Jade, Passport, or Keystone JSON export
						</span>
						<span className='text-[11px] text-white/45'>Parsed locally in your browser · public descriptors only</span>
					</button>
					{fileSourceLabel && (
						<div className='rounded-xl bg-[#3DD68C]/10 border border-[#3DD68C]/25 px-3 py-2 text-[12px] text-[#3DD68C] flex items-center gap-2'>
							<CheckCircle2 className='w-4 h-4 shrink-0' />
							<span className='truncate'>{fileSourceLabel}</span>
						</div>
					)}
					{fileError && <p className='text-[12px] text-[#E15364]'>{fileError}</p>}
				</div>
			)}

			{/* Rescan range selector */}
			<div className='flex flex-col gap-2'>
				<span className='text-[12px] font-medium text-white/70'>Rescan Blockchain History</span>
				<div className='grid grid-cols-1 sm:grid-cols-3 gap-2'>
					{[
						{id: 'now' as const, label: 'New Wallet (Skip Rescan)'},
						{id: 'height' as const, label: 'From Block Height'},
						{id: 'genesis' as const, label: pruned ? `Prune Floor (${pruneHeight.toLocaleString()})` : 'Full Genesis'},
					].map((opt) => (
						<button
							key={opt.id}
							type='button'
							onClick={() => setRescanMode(opt.id)}
							className={`rounded-xl px-3 py-2 text-[12px] border transition-colors cursor-pointer ${
								rescanMode === opt.id
									? 'bg-[#F7931A]/15 border-[#F7931A]/50 text-[#FF9F2D]'
									: 'bg-[#191616]/70 border-white/10 text-white/70 hover:border-white/20'
							}`}
						>
							{opt.label}
						</button>
					))}
				</div>
				{rescanMode === 'height' && (
					<div className='flex items-center gap-3 mt-1'>
						<Input
							type='number'
							min={pruned ? pruneHeight : 0}
							max={tipHeight || undefined}
							value={rescanHeight}
							onChange={(e) => setRescanHeight(e.target.value)}
							className='w-44 bg-[#191616] border-white/10 font-mono text-[13px] text-white'
						/>
						<span className='text-[12px] text-white/45'>
							{pruned
								? `Pruned node minimum: block ${pruneHeight.toLocaleString()}`
								: `Current tip: block ${tipHeight.toLocaleString()}`}
						</span>
					</div>
				)}
			</div>

			{/* Compatible signers strip */}
			<div className='flex flex-wrap items-center gap-1.5 pt-1'>
				<span className='text-[11px] text-white/45 mr-1'>Works with:</span>
				{SUPPORTED_SIGNERS.map((s) => (
					<span
						key={s}
						className='rounded-full bg-white/5 border border-white/10 px-2.5 py-0.5 text-[11px] text-white/65'
					>
						{s}
					</span>
				))}
			</div>

			{/* Footer actions */}
			<div className='flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10'>
				{!isModal && onOpenTools ? (
					<button
						type='button'
						onClick={onOpenTools}
						className='inline-flex items-center gap-1.5 text-[12px] text-white/55 hover:text-[#FF9F2D] transition-colors cursor-pointer'
					>
						<Wrench className='w-3.5 h-3.5' />
						<span>Verify BIP322 or inspect a PSBT without a wallet</span>
					</button>
				) : (
					<div />
				)}
				<div className='flex items-center gap-2 ml-auto'>
					{onCancel && (
						<Button
							type='button'
							variant='ghost'
							onClick={onCancel}
							className='text-white/70 hover:text-white hover:bg-white/5'
						>
							Cancel
						</Button>
					)}
					<Button
						type='submit'
						disabled={createWallet.isPending || hasPrivateKey}
						className='bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-medium rounded-xl px-5'
					>
						{createWallet.isPending ? 'Creating...' : 'Create Watch-Only Wallet'}
					</Button>
				</div>
			</div>
		</form>
	)

	if (isModal) return content

	return (
		<Card className='bg-card-gradient backdrop-blur-2xl border-none rounded-3xl'>
			<GradientBorderTopBottom depth='7%' />
			<CardContent className='p-6 md:p-7'>{content}</CardContent>
		</Card>
	)
}
