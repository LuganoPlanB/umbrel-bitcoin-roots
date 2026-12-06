import {useState, useEffect, useRef, useMemo} from 'react'
import {useThree} from '@react-three/fiber'

import {useSyncStatus} from '@/hooks/useSyncStatus'
import {isSyncingStage, syncStage} from '@/lib/sync-progress'
import {useBlocks} from '@/hooks/useBlocks'

import {AnimatedCube} from './AnimatedCube'
import {useGlobalMouse} from './useGlobalMouse'
import {useSyncProgress} from './useSyncProgress'
import {DISPLAY_CONFIG} from './display.config'
import {ANIMATION_CONFIG} from './animation.config'

import type {Block} from '#types'
import type {CubeData} from './types'

const LOADING_SLOT_KEYS = Array.from({length: DISPLAY_CONFIG.MAX_CUBES}, (_, i) => `loading-${i}`)

function buildInitialCubes(blocks: Block[]): CubeData[] {
	return Array.from({length: Math.min(DISPLAY_CONFIG.MAX_CUBES, blocks.length)}, (_, i) => ({
		key: `initial-${i}`,
		block: blocks[i],
		animationState: {phase: 'idle', startTime: 0},
	}))
}

export function Scene({onReady}: {onReady?: () => void}) {
	const {clock} = useThree()
	const globalMouse = useGlobalMouse()
	const syncProgress = useSyncProgress()

	// Sync status and blocks
	const {data: syncStatus} = useSyncStatus()
	const stage = syncStage(syncStatus)
	const {data: rawBlocks = []} = useBlocks({limit: 5, stage})
	// REST returns oldest-first (for charts). Reverse to newest-first for the cube layout
	// where the newest block enters from the left and old blocks slide right.
	// Memoized to keep a stable reference — without this, the useEffects below that depend
	// on `blocks` would re-fire on every render (new array from .reverse()).
	const blocks = useMemo(() => [...rawBlocks].reverse(), [rawBlocks])

	const isSyncing = isSyncingStage(stage)
	const hasBlocks = blocks.length > 0

	// Preserve IBD sync cubes while transitioning IBD -> synced until the first blocks arrive
	const wasSyncingRef = useRef(false)
	if (isSyncing) wasSyncingRef.current = true
	if (hasBlocks) wasSyncingRef.current = false

	const showSyncCubes = isSyncing || (wasSyncingRef.current && !hasBlocks)
	const isWaitingInitialData = !showSyncCubes && !hasBlocks

	const [cubes, setCubes] = useState<CubeData[]>(() => (hasBlocks ? buildInitialCubes(blocks) : []))
	const prevBlocksRef = useRef<Block[]>(hasBlocks ? [...blocks] : [])
	const hasNotifiedReadyRef = useRef(false)

	// Notify parent after WebGL has rendered at least one ready frame so the canvas fades in cleanly
	useEffect(() => {
		if (isWaitingInitialData || hasNotifiedReadyRef.current) return
		let innerRaf = 0
		const outerRaf = requestAnimationFrame(() => {
			innerRaf = requestAnimationFrame(() => {
				hasNotifiedReadyRef.current = true
				onReady?.()
			})
		})
		return () => {
			cancelAnimationFrame(outerRaf)
			if (innerRaf) cancelAnimationFrame(innerRaf)
		}
	}, [isWaitingInitialData, onReady])

	// Initialize cubes once real blocks arrive (never initialize empty block: undefined cubes)
	useEffect(() => {
		if (cubes.length === 0 && hasBlocks) {
			setCubes(buildInitialCubes(blocks))
		}
	}, [cubes.length, hasBlocks, blocks])

	// Handle new blocks
	useEffect(() => {
		if (showSyncCubes || !hasBlocks) return

		// Check for new block
		const hasNewBlock = prevBlocksRef.current.length > 0 && blocks[0]?.height !== prevBlocksRef.current[0]?.height

		let cleanupTimer: ReturnType<typeof setTimeout> | undefined

		if (hasNewBlock) {
			const currentTime = clock.elapsedTime

			setCubes((prevCubes) => {
				const newCubes: CubeData[] = []

				// Add new entering block
				newCubes.push({
					key: `block-${blocks[0].height}-${currentTime}`,
					block: blocks[0],
					animationState: {phase: 'entering' as const, startTime: currentTime},
				})

				// Update existing cubes to slide
				prevCubes.forEach((cube, i) => {
					if (i < DISPLAY_CONFIG.MAX_CUBES - 1) {
						// Slide to next position
						const fromX = (i - 2) * (DISPLAY_CONFIG.CUBE_SIZE + DISPLAY_CONFIG.GAP)
						const toX = (i + 1 - 2) * (DISPLAY_CONFIG.CUBE_SIZE + DISPLAY_CONFIG.GAP)

						newCubes.push({
							...cube,
							animationState: {
								phase: 'sliding' as const,
								startTime: currentTime,
								slideFrom: fromX,
								slideTo: toX,
							},
						})
					} else if (i === DISPLAY_CONFIG.MAX_CUBES - 1) {
						// Last cube exits
						const fromX = (i - 2) * (DISPLAY_CONFIG.CUBE_SIZE + DISPLAY_CONFIG.GAP)
						const toX = (i + 1 - 2) * (DISPLAY_CONFIG.CUBE_SIZE + DISPLAY_CONFIG.GAP)

						newCubes.push({
							...cube,
							animationState: {
								phase: 'exiting' as const,
								startTime: currentTime,
								slideFrom: fromX,
								slideTo: toX,
							},
						})
					}
				})

				return newCubes
			})

			// Clean up after animations complete
			cleanupTimer = setTimeout(() => {
				setCubes((prevCubes) => {
					// Remove exiting cubes and reset animations
					return prevCubes
						.filter((cube) => cube.animationState.phase !== 'exiting')
						.slice(0, DISPLAY_CONFIG.MAX_CUBES)
						.map((cube, i) => ({
							...cube,
							block: blocks[i],
							animationState: {phase: 'idle', startTime: 0},
						}))
				})
			}, ANIMATION_CONFIG.NEW_BLOCK_DURATION * 1000)
		}

		prevBlocksRef.current = [...blocks]

		return () => clearTimeout(cleanupTimer)
	}, [blocks, hasBlocks, showSyncCubes, clock])

	// Update blocks data for non-animating cubes
	useEffect(() => {
		if (!showSyncCubes && hasBlocks) {
			setCubes((prevCubes) =>
				prevCubes.map((cube, i) => {
					// Only update block data if not animating
					if (cube.animationState.phase === 'idle' && blocks[i]) {
						return {...cube, block: blocks[i]}
					}
					return cube
				}),
			)
		}
	}, [blocks, hasBlocks, showSyncCubes])

	let renderedCubes = cubes
	if (renderedCubes.length === 0 && hasBlocks) {
		renderedCubes = buildInitialCubes(blocks)
	}

	// Render cubes
	return (
		<>
			<ambientLight intensity={0.8} />
			<directionalLight position={[5, 8, 3]} intensity={1.5} />

			{showSyncCubes &&
				LOADING_SLOT_KEYS.map((slotKey, index) => {
					const baseX = (index - 2) * (DISPLAY_CONFIG.CUBE_SIZE + DISPLAY_CONFIG.GAP)
					return (
						<AnimatedCube
							key={slotKey}
							index={index}
							baseX={baseX}
							isLoading
							animationState={{phase: 'idle', startTime: 0}}
							globalMouse={globalMouse}
							syncProgress={syncProgress}
						/>
					)
				})}

			{!showSyncCubes &&
				renderedCubes.map((cube, index) => {
					const baseX = (index - 2) * (DISPLAY_CONFIG.CUBE_SIZE + DISPLAY_CONFIG.GAP)
					return (
						<AnimatedCube
							key={cube.key}
							index={index}
							baseX={baseX}
							block={cube.block}
							isLoading={false}
							animationState={cube.animationState}
							globalMouse={globalMouse}
							syncProgress={syncProgress}
						/>
					)
				})}
		</>
	)
}
