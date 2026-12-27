import {useCallback, useSyncExternalStore} from 'react'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'

import {api} from '@/lib/api'

import type {
	WalletAddressEntry,
	WalletBip322VerifyResponse,
	WalletFeeEstimates,
	WalletListResponse,
	WalletPsbtBroadcastResponse,
	WalletPsbtBuildRequest,
	WalletPsbtBuildResponse,
	WalletPsbtInspectResponse,
	WalletRawTxPreviewResponse,
	WalletReceiveAddress,
	WalletSummary,
	WalletTransaction,
	WalletUtxo,
} from '#types'

// Shared UI preferences persisted in localStorage so Privacy Blur & BTC/sats unit
// stay consistent across the Wallet page and live Wallet toast notifications.
type WalletPrefs = {
	privacyBlur: boolean
	unit: 'btc' | 'sats'
	selectedWallet: string | null
}

const PREFS_STORAGE_KEY = 'bitcoin-roots-wallet-prefs'

function readPrefs(): WalletPrefs {
	try {
		const raw = localStorage.getItem(PREFS_STORAGE_KEY)
		if (raw) {
			const parsed = JSON.parse(raw) as Partial<WalletPrefs>
			return {
				privacyBlur: Boolean(parsed.privacyBlur),
				unit: parsed.unit === 'sats' ? 'sats' : 'btc',
				selectedWallet: typeof parsed.selectedWallet === 'string' ? parsed.selectedWallet : null,
			}
		}
	} catch {
		// ignore storage restrictions
	}
	return {privacyBlur: false, unit: 'btc', selectedWallet: null}
}

let cachedPrefs: WalletPrefs = readPrefs()
const prefListeners = new Set<() => void>()

export function getWalletPrefsSnapshot(): WalletPrefs {
	return cachedPrefs
}

export function updateWalletPrefs(patch: Partial<WalletPrefs>) {
	cachedPrefs = {...cachedPrefs, ...patch}
	try {
		localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(cachedPrefs))
	} catch {
		// ignore storage errors
	}
	prefListeners.forEach((fn) => fn())
}

function subscribePrefs(listener: () => void) {
	prefListeners.add(listener)
	return () => {
		prefListeners.delete(listener)
	}
}

export function useWalletPreferences() {
	const prefs = useSyncExternalStore(subscribePrefs, getWalletPrefsSnapshot, getWalletPrefsSnapshot)
	const togglePrivacy = useCallback(() => updateWalletPrefs({privacyBlur: !cachedPrefs.privacyBlur}), [])
	const toggleUnit = useCallback(() => updateWalletPrefs({unit: cachedPrefs.unit === 'btc' ? 'sats' : 'btc'}), [])
	const setSelectedWallet = useCallback((name: string | null) => updateWalletPrefs({selectedWallet: name}), [])
	return {...prefs, togglePrivacy, toggleUnit, setSelectedWallet}
}

export function useWalletList() {
	return useQuery<WalletListResponse>({
		queryKey: ['wallet', 'list'],
		queryFn: () => api<WalletListResponse>('/wallet/list'),
		// Poll quickly while any watch-only wallet is actively rescanning, otherwise rely on ws/wallet + 30s refresh
		refetchInterval: (query) => (query.state.data?.wallets.some((w) => w.scanning !== false) ? 2_500 : 30_000),
	})
}

export function useWalletTransactions(walletName: string | null) {
	return useQuery<WalletTransaction[]>({
		queryKey: ['wallet', 'transactions', walletName],
		queryFn: () => api<WalletTransaction[]>(`/wallet/${encodeURIComponent(walletName!)}/transactions?count=50`),
		enabled: Boolean(walletName),
		refetchInterval: 30_000,
	})
}

export function useWalletUtxos(walletName: string | null) {
	return useQuery<WalletUtxo[]>({
		queryKey: ['wallet', 'utxos', walletName],
		queryFn: () => api<WalletUtxo[]>(`/wallet/${encodeURIComponent(walletName!)}/utxos`),
		enabled: Boolean(walletName),
		refetchInterval: 30_000,
	})
}

export function useWalletReceive(walletName: string | null) {
	return useQuery<WalletReceiveAddress>({
		queryKey: ['wallet', 'receive', walletName],
		queryFn: () => api<WalletReceiveAddress>(`/wallet/${encodeURIComponent(walletName!)}/receive`),
		enabled: Boolean(walletName),
	})
}

export function useWalletAddresses(walletName: string | null) {
	return useQuery<WalletAddressEntry[]>({
		queryKey: ['wallet', 'addresses', walletName],
		queryFn: () => api<WalletAddressEntry[]>(`/wallet/${encodeURIComponent(walletName!)}/addresses`),
		enabled: Boolean(walletName),
	})
}

export function useWalletFees() {
	return useQuery<WalletFeeEstimates>({
		queryKey: ['wallet', 'fees'],
		queryFn: () => api<WalletFeeEstimates>('/wallet/fees'),
		refetchInterval: 30_000,
	})
}

export function useCreateWatchOnlyWallet() {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (body: {
			name: string
			descriptor: string
			rescanMode: 'now' | 'genesis' | 'height'
			rescanHeight?: number
		}) => api<WalletSummary>('/wallet/create', {method: 'POST', body}),
		onSuccess: (wallet) => {
			updateWalletPrefs({selectedWallet: wallet.name})
			void qc.invalidateQueries({queryKey: ['wallet']})
		},
	})
}

export function useLoadWallet() {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (name: string) => api<WalletSummary>(`/wallet/${encodeURIComponent(name)}/load`, {method: 'POST'}),
		onSuccess: (wallet) => {
			updateWalletPrefs({selectedWallet: wallet.name})
			void qc.invalidateQueries({queryKey: ['wallet']})
		},
	})
}

export function useUnloadWallet() {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (name: string) =>
			api<{unloaded: string}>(`/wallet/${encodeURIComponent(name)}/unload`, {method: 'POST'}),
		onSuccess: () => {
			updateWalletPrefs({selectedWallet: null})
			void qc.invalidateQueries({queryKey: ['wallet']})
		},
	})
}

export function useRescanWallet(walletName: string | null) {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (startHeight: number) =>
			api<{started: boolean; startHeight: number}>(`/wallet/${encodeURIComponent(walletName!)}/rescan`, {
				method: 'POST',
				body: {startHeight},
			}),
		onSuccess: () => {
			void qc.invalidateQueries({queryKey: ['wallet']})
		},
	})
}

export function useGenerateNewReceiveAddress(walletName: string | null) {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: () =>
			api<WalletReceiveAddress>(`/wallet/${encodeURIComponent(walletName!)}/receive/new`, {method: 'POST'}),
		onSuccess: (addr) => {
			qc.setQueryData(['wallet', 'receive', walletName], addr)
			void qc.invalidateQueries({queryKey: ['wallet', 'addresses', walletName]})
		},
	})
}

export function useSetUtxoLock(walletName: string | null) {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (body: {txid: string; vout: number; locked: boolean}) =>
			api<{txid: string; vout: number; locked: boolean}>(`/wallet/${encodeURIComponent(walletName!)}/utxos/lock`, {
				method: 'POST',
				body,
			}),
		onSuccess: () => {
			void qc.invalidateQueries({queryKey: ['wallet', 'utxos', walletName]})
			void qc.invalidateQueries({queryKey: ['wallet', 'list']})
		},
	})
}

export function useSetAddressLabel(walletName: string | null) {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (body: {address: string; label: string}) =>
			api<{address: string; label: string}>(`/wallet/${encodeURIComponent(walletName!)}/label`, {
				method: 'POST',
				body,
			}),
		onSuccess: () => {
			void qc.invalidateQueries({queryKey: ['wallet', 'utxos', walletName]})
			void qc.invalidateQueries({queryKey: ['wallet', 'addresses', walletName]})
			void qc.invalidateQueries({queryKey: ['wallet', 'transactions', walletName]})
			void qc.invalidateQueries({queryKey: ['wallet', 'receive', walletName]})
		},
	})
}

export function useBuildPsbt(walletName: string | null) {
	return useMutation({
		mutationFn: (body: WalletPsbtBuildRequest) =>
			api<WalletPsbtBuildResponse>(`/wallet/${encodeURIComponent(walletName!)}/psbt/build`, {
				method: 'POST',
				body,
			}),
	})
}

export function useInspectPsbt() {
	return useMutation({
		mutationFn: (psbt: string) =>
			api<WalletPsbtInspectResponse>('/wallet/psbt/inspect', {method: 'POST', body: {psbt}}),
	})
}

export function useCombinePsbts() {
	return useMutation({
		mutationFn: (psbts: string[]) =>
			api<{psbt: string; inspection: WalletPsbtInspectResponse}>('/wallet/psbt/combine', {
				method: 'POST',
				body: {psbts},
			}),
	})
}

export function useBroadcastPsbt() {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (psbt: string) =>
			api<WalletPsbtBroadcastResponse>('/wallet/psbt/broadcast', {method: 'POST', body: {psbt}}),
		onSuccess: () => {
			void qc.invalidateQueries({queryKey: ['wallet']})
		},
	})
}

export function useVerifyBip322() {
	return useMutation({
		mutationFn: (body: {address: string; message: string; signature: string}) =>
			api<WalletBip322VerifyResponse>('/wallet/tools/verify-bip322', {method: 'POST', body}),
	})
}

export function usePreviewRawTx() {
	return useMutation({
		mutationFn: (hex: string) =>
			api<WalletRawTxPreviewResponse>('/wallet/tools/rawtx/preview', {method: 'POST', body: {hex}}),
	})
}

export function useBroadcastRawTx() {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (hex: string) =>
			api<WalletPsbtBroadcastResponse>('/wallet/tools/rawtx/broadcast', {method: 'POST', body: {hex}}),
		onSuccess: () => {
			void qc.invalidateQueries({queryKey: ['wallet']})
		},
	})
}
