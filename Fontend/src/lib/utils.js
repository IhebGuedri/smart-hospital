/**
 * Utility function to merge class names conditionally.
 */
export function cn(...inputs) {
  const classes = []
  for (const input of inputs) {
    if (!input) continue
    if (typeof input === 'string') {
      classes.push(input)
    } else if (Array.isArray(input)) {
      const inner = cn(...input)
      if (inner) classes.push(inner)
    } else if (typeof input === 'object') {
      for (const [key, value] of Object.entries(input)) {
        if (value) classes.push(key)
      }
    }
  }
  return classes.join(' ')
}

/**
 * Lightweight class-variance-authority implementation without external dependencies
 */
export function cva(base, config) {
  return (props = {}) => {
    if (!config) return base
    const { variants = {}, defaultVariants = {} } = config
    const mergedProps = { ...defaultVariants, ...props }
    const classList = [base]

    for (const [variantKey, variantOptions] of Object.entries(variants)) {
      const selectedValue = mergedProps[variantKey]
      if (selectedValue && variantOptions[selectedValue]) {
        classList.push(variantOptions[selectedValue])
      }
    }

    if (config.compoundVariants) {
      for (const compound of config.compoundVariants) {
        const { className, ...conditions } = compound
        const matches = Object.entries(conditions).every(
          ([key, value]) => mergedProps[key] === value
        )
        if (matches && className) {
          classList.push(className)
        }
      }
    }

    if (mergedProps.className) {
      classList.push(mergedProps.className)
    }

    return cn(...classList)
  }
}
