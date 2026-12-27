export default function StatusDot() {
	return (
		<span className='relative inline-flex items-center' aria-hidden='true'>
			<span className='absolute inset-0 rounded-full bg-current blur-[2px] transition-colors duration-200' />
			<span className='relative inline-block h-2 w-2 rounded-full bg-current shadow transition-colors duration-200' />
		</span>
	)
}
