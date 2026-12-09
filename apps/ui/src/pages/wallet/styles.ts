// Shared Bitcoin Roots Wallet surface, input, button, and tab class tokens.
// Explicitly overrides Shadcn `dark:*` utility classes so every control matches
// Home, Insights, Settings, and Connect pixel-for-pixel.

export const WALLET_CARD = 'relative bg-card-gradient backdrop-blur-2xl border-none rounded-3xl py-0 gap-0 shadow-none'

export const WALLET_PANEL = 'rounded-2xl bg-gradient-to-b from-[#241F1F] to-[#1A1616] border border-white/[0.07]'

export const WALLET_INSET = 'rounded-xl bg-[#191616] border border-white/[0.07]'

export const WALLET_INPUT =
	'h-10 rounded-xl border border-white/[0.08] bg-[#2B2525] dark:bg-[#2B2525] shadow-[inset_0_-1px_1px_0_rgba(255,255,255,0.10),inset_0_1px_1px_0_rgba(0,0,0,0.40)] text-white placeholder:text-white/40 focus-visible:border-[#F7931A]/45 focus-visible:ring-0 focus-visible:ring-offset-0'

export const WALLET_TEXTAREA =
	'rounded-xl border border-white/[0.08] bg-[#2B2525] dark:bg-[#2B2525] shadow-[inset_0_-1px_1px_0_rgba(255,255,255,0.10),inset_0_1px_1px_0_rgba(0,0,0,0.40)] text-white placeholder:text-white/40 focus-visible:border-[#F7931A]/45 focus-visible:ring-0 focus-visible:ring-offset-0 resize-none [field-sizing:normal]'

export const WALLET_SELECT_TRIGGER =
	'h-9 rounded-full border border-white/10 bg-[#2B2525] dark:bg-[#2B2525] hover:bg-[#332C2C] dark:hover:bg-[#332C2C] shadow-[inset_0_-1px_1px_0_rgba(255,255,255,0.10),inset_0_1px_1px_0_rgba(0,0,0,0.35)] text-white focus-visible:ring-0 focus-visible:border-[#F7931A]/45'

export const WALLET_SELECT_CONTENT =
	'rounded-2xl border border-white/10 bg-[#241F1F] text-white shadow-2xl backdrop-blur-2xl'

export const WALLET_BTN_PRIMARY =
	'cursor-pointer rounded-full h-9 px-4 bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-[600] text-[13px] shadow-none border-none transition-colors'

export const WALLET_BTN_SECONDARY =
	'cursor-pointer rounded-full h-9 px-4 bg-button-gradient dark:bg-button-gradient border border-white/10 dark:border-white/10 hover:border-white/20 hover:bg-[#332C2C] dark:hover:bg-[#332C2C] text-white/90 hover:text-white font-[500] text-[13px] shadow-none transition-colors'

export const WALLET_BTN_ICON =
	'cursor-pointer rounded-full h-8 w-8 p-0 bg-[#2B2525] dark:bg-[#2B2525] border border-white/[0.08] hover:border-white/20 hover:bg-[#352E2E] dark:hover:bg-[#352E2E] text-white/65 hover:text-white shadow-none transition-colors'

export const WALLET_TAB_TRIGGER =
	'relative flex-none cursor-pointer text-[13px] font-[500] bg-transparent dark:bg-transparent border-none shadow-none data-[state=active]:shadow-none data-[state=active]:text-[#FF9F2D] dark:data-[state=active]:text-[#FF9F2D] data-[state=active]:bg-transparent dark:data-[state=active]:bg-transparent dark:data-[state=active]:border-transparent data-[state=inactive]:text-white/55 dark:data-[state=inactive]:text-white/55 focus-visible:outline-none focus-visible:ring-0 rounded-none hover:text-white/85 px-1 pb-3 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[1.5px] after:bg-transparent data-[state=active]:after:bg-[#F7931A] transition-colors'

export const WALLET_DIALOG = 'bg-[#1B1717] backdrop-blur-2xl border border-white/10 text-white rounded-3xl shadow-2xl'

export const WALLET_SEGMENT_WRAP =
	'inline-flex items-center rounded-xl bg-[#191616] border border-white/[0.08] p-1 gap-1'

export const WALLET_SEGMENT_ACTIVE = 'bg-[#2E2727] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'

export const WALLET_SEGMENT_IDLE = 'text-white/55 hover:text-white/85'
