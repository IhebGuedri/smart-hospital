import React from 'react'
import { cn } from '../../lib/utils'

/**
 * Material Symbols Icon wrapper component
 * Supports Google Material Symbols Outlined font
 */
export function Icon({ name, className = '', size = 20, fill = false, style = {}, ...props }) {
  return (
    <span
      className={cn('material-symbols-outlined select-none inline-flex items-center justify-center', className)}
      style={{
        fontSize: typeof size === 'number' ? `${size}px` : size,
        fontVariationSettings: fill ? "'FILL' 1" : "'FILL' 0",
        lineHeight: 1,
        ...style,
      }}
      aria-hidden="true"
      {...props}
    >
      {name}
    </span>
  )
}

export default Icon
