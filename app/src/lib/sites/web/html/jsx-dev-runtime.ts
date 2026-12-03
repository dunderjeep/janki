/** What `next dev` compiles JSX to; the same as jsx-runtime.ts. */
import { jsx, type Child } from './jsx-runtime'

export { Fragment, type JSX } from './jsx-runtime'

export function jsxDEV(type: Parameters<typeof jsx>[0], props: Parameters<typeof jsx>[1]): ReturnType<typeof jsx> {
  return jsx(type, props)
}

export type { Child }
