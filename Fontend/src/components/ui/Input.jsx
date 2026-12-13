import React from 'react'
import { cn } from '../../lib/utils'
import { Icon } from './Icon'

export function Input({
  className,
  type = 'text',
  icon,
  rightElement,
  error,
  ...props
}) {
  return (
    <div className="relative w-full flex items-center">
      {icon && (
        <span className="absolute left-3.5 text-outline pointer-events-none flex items-center justify-center">
          {typeof icon === 'string' ? <Icon name={icon} size={18} /> : icon}
        </span>
      )}
      <input
        type={type}
        className={cn(
          'w-full h-11 px-3.5 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md placeholder:text-outline focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 transition-all border border-transparent focus:border-primary/30',
          icon && 'pl-11',
          rightElement && 'pr-11',
          error && 'border-error ring-1 ring-error',
          className
        )}
        {...props}
      />
      {rightElement && (
        <div className="absolute right-3 flex items-center">
          {rightElement}
        </div>
      )}
    </div>
  )
}

export default Input
