import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'

import {api} from '@/lib/api'

import type {ElectrumStatus} from '#types'

// Polls built-in Electrum index readiness and disk usage only while the Connect dialog is open.
export function useElectrumStatus(enabled = true) {
	return useQuery({
		queryKey: ['electrum', 'status'],
		queryFn: () => api<ElectrumStatus>('/electrum/status'),
		enabled,
		staleTime: 3_000,
		refetchInterval: (query) => {
			if (!enabled) return false
			const status = query.state.data
			if (!status?.enabled) return false
			return status.synced ? 30_000 : 5_000
		},
	})
}

export function usePurgeElectrumIndexes() {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: () => api<{deletedBytes: number}>('/electrum/indexes', {method: 'DELETE'}),
		onSuccess: () => {
			void qc.invalidateQueries({queryKey: ['electrum', 'status']})
		},
	})
}
