import React, { useEffect } from 'react'
import { cn } from '../../lib/utils'
import { Icon } from './Icon'

export function Toast({
  visible,
  onClose,
  title = 'Notification',
  message,
  duration = 4000,
  type = 'success',
}) {
  useEffect(() => {
    if (!visible || !duration) return
    const timer = setTimeout(() => {
      onClose?.()
    }, duration)
    return () => clearTimeout(timer)
  }, [visible, duration, onClose])

  if (!visible) return null

  return (
    <div
      className={cn(
        'fixed bottom-6 right-6 z-50 flex items-center gap-space-sm px-space-md py-3 rounded-xl bg-surface-container-lowest shadow-modal border border-card-border/80 text-on-surface transition-all duration-300 animate-in slide-in-from-bottom-4 fade-in'
      )}
      role="status"
      aria-live="polite"
    >
      <div
        className={cn(
          'w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0',
          type === 'success' && 'bg-secondary-container/40 text-on-secondary-container',
          type === 'error' && 'bg-error-container text-error',
          type === 'info' && 'bg-primary-fixed text-primary'
        )}
      >
        <Icon
          name={type === 'success' ? 'check_circle' : type === 'error' ? 'error' : 'info'}
          size={18}
        />
      </div>
      <div className="flex flex-col pr-2">
        <span className="font-body-md-medium text-body-md-medium text-on-surface">{title}</span>
        {message && (
          <span className="font-label-sm text-label-sm text-on-surface-variant max-w-xs">{message}</span>
        )}
      </div>
      {onClose && (
        <button
          type="button"
          className="ml-2 text-outline hover:text-on-surface p-1 rounded-md transition-colors"
          onClick={onClose}
          aria-label="Fermer la notification"
        >
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  )
}

export default Toast
