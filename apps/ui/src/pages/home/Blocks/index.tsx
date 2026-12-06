// Main Blocks component with 3D scene
import {useCallback, useState} from 'react'
import {Canvas} from '@react-three/fiber'
import {Scene} from './Scene.js'

export default function Blocks() {
	const [isReady, setIsReady] = useState(false)
	const handleReady = useCallback(() => setIsReady(true), [])

	return (
		<div
			className={`w-[768px] h-[180px] overflow-hidden transition-opacity duration-300 ease-out ${
				isReady ? 'opacity-100' : 'opacity-0'
			}`}
		>
			<Canvas orthographic camera={{position: [0, 0, 8], zoom: 50}}>
				<Scene onReady={handleReady} />
			</Canvas>
		</div>
	)
}
