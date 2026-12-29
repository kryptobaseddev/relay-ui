import type { CSSProperties, ReactNode } from 'react'

/** Everything Relay draws must sit inside one of these. Styles never reach outside it. */
export function RelayRoot({ children, theme = 'dark', className, style }: {
  children: ReactNode; theme?: 'dark' | 'light'; className?: string
  /** Override any token, for example `{'--relay-card': 'var(--my-surface)'}`. */
  style?: CSSProperties & Record<`--relay-${string}`, string>
}) {
  return <div className={'relay' + (className ? ' ' + className : '')} data-theme={theme} style={style}>{children}</div>
}
