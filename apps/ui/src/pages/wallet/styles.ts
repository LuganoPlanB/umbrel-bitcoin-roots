// Shared Bitcoin Roots Wallet surface, input, button, and tab class tokens.
// Explicitly overrides Shadcn `dark:*` utility classes so every control matches
// Home, Insights, Settings, and Connect pixel-for-pixel.

export const WALLET_CARD = 'relative bg-card-gradient backdrop-blur-2xl border-none rounded-3xl py-0 gap-0 shadow-none'

export const WALLET_SURFACE = 'rounded-xl bg-gradient-to-b from-[#241F1F] to-[#1A1616] border border-white/[0.06]'

export const WALLET_FIELD_BOX = 'rounded-lg bg-[#1A1616] border border-white/[0.07]'

export const WALLET_LABEL = 'text-[12px] font-[400] text-white/65'

export const WALLET_INPUT =
	'h-9 rounded-lg border border-white/[0.08] bg-[#2B2525] dark:bg-[#2B2525] shadow-[inset_0_-1px_1px_0_rgba(255,255,255,0.12),inset_0_1px_1px_0_rgba(0,0,0,0.36)] text-white placeholder:text-white/40 focus-visible:border-[#F7931A]/45 focus-visible:ring-0 focus-visible:ring-offset-0 [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none [&[type=number]]:[-moz-appearance:textfield]'

export const WALLET_TEXTAREA =
	'rounded-lg border border-white/[0.08] bg-[#2B2525] dark:bg-[#2B2525] shadow-[inset_0_-1px_1px_0_rgba(255,255,255,0.12),inset_0_1px_1px_0_rgba(0,0,0,0.36)] text-white placeholder:text-white/40 focus-visible:border-[#F7931A]/45 focus-visible:ring-0 focus-visible:ring-offset-0 resize-none [field-sizing:normal]'

export const WALLET_SELECT_TRIGGER =
	'h-9 rounded-lg border border-white/[0.09] bg-[#2B2525] dark:bg-[#2B2525] hover:bg-[#332C2C] dark:hover:bg-[#332C2C] shadow-[inset_0_-1px_1px_0_rgba(255,255,255,0.10),inset_0_1px_1px_0_rgba(0,0,0,0.35)] text-white focus-visible:ring-0 focus-visible:border-[#F7931A]/45'

export const WALLET_SELECT_CONTENT =
	'rounded-xl border border-white/10 bg-[#241F1F] text-white shadow-2xl backdrop-blur-2xl'

export const WALLET_BTN_PRIMARY =
	'cursor-pointer rounded-full h-9 px-4 bg-[#F7931A] hover:bg-[#FF9F2D] text-[#171717] font-[600] text-[13px] shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(247,147,26,0.22)] border border-[#FF9F2D]/40 transition-all duration-150 disabled:opacity-100 disabled:bg-white/[0.07] disabled:text-white/35 disabled:shadow-none disabled:border-white/[0.06]'

export const WALLET_BTN_SECONDARY =
	'cursor-pointer rounded-full h-9 px-4 bg-button-gradient dark:bg-button-gradient border border-white/10 dark:border-white/10 hover:border-white/20 hover:bg-none hover:bg-[#332C2C] dark:hover:bg-none dark:hover:bg-[#332C2C] text-white/90 hover:text-white font-[500] text-[13px] shadow-none transition-colors disabled:opacity-45'

export const WALLET_BTN_ICON =
	'cursor-pointer rounded-full h-8 w-8 p-0 has-[>svg]:px-0 shrink-0 aspect-square bg-[#2B2525] dark:bg-[#2B2525] border border-white/10 dark:border-white/10 hover:border-white/20 hover:bg-[#352E2E] dark:hover:bg-[#352E2E] text-white/65 hover:text-white shadow-none transition-colors'

export const WALLET_TAB_TRIGGER =
	'relative cursor-pointer flex-none h-auto gap-1 sm:gap-1.5 px-0.5 sm:px-1.5 pt-1 pb-3 sm:pb-3.5 text-[12px] font-[500] bg-transparent data-[state=active]:bg-transparent dark:data-[state=active]:bg-transparent border-none dark:data-[state=active]:border-transparent shadow-none data-[state=active]:shadow-none dark:data-[state=active]:shadow-none rounded-none text-white/60 dark:text-white/60 hover:text-white/90 dark:hover:text-white/90 data-[state=active]:text-[#FF9F2D] dark:data-[state=active]:text-[#FF9F2D] focus-visible:outline-none focus-visible:ring-0 focus-visible:border-transparent transition-colors after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[1.5px] after:bg-transparent data-[state=active]:after:bg-[#F7931A]'

export const WALLET_DIALOG =
	'flex flex-col bg-card-gradient backdrop-blur-2xl border-[0.5px] border-white/10 text-white rounded-2xl shadow-2xl'

export const WALLET_DIALOG_CLOSE =
	'absolute top-4 right-4 w-6 h-6 shrink-0 aspect-square rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer z-10'

export const WALLET_SEGMENT_WRAP =
	'inline-flex items-center rounded-lg bg-[#1A1616] border border-white/[0.07] p-0.5 gap-0.5'

export const WALLET_SEGMENT_ACTIVE = 'bg-[#2E2727] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'

export const WALLET_SEGMENT_IDLE = 'text-white/55 hover:text-white/85'
